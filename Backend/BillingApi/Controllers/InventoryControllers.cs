using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Controllers;

[ApiController]
[Route("api/inventory")]
[Authorize]
[RequirePermission(Permissions.InventoryView)]
public class InventoryController(AppDbContext db, StockService stock, ActivityLogger log) : ControllerBase
{
    private async Task<Guid> Branch(Guid? branchId) =>
        branchId ?? User.BranchId() ?? await db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync();

    /// <summary>Stock on hand with value, reorder status and batch/expiry summary.</summary>
    [HttpGet("stock")]
    public async Task<IActionResult> Stock([FromQuery] Guid? branchId, [FromQuery] string? search, [FromQuery] bool lowOnly = false, [FromQuery] Guid? categoryId = null)
    {
        var branch = await Branch(branchId);
        var levels = await db.StockLevels.AsNoTracking().Where(s => s.BranchId == branch)
            .GroupBy(s => s.ProductId).Select(g => new { ProductId = g.Key, Qty = g.Sum(x => x.Quantity) }).ToDictionaryAsync(x => x.ProductId, x => x.Qty);
        var q = db.Products.AsNoTracking().Where(p => p.IsActive && (p.ProductType == "stocked" || p.ProductType == "ingredient" || p.ProductType == "prepared"));
        if (!string.IsNullOrWhiteSpace(search)) q = q.Where(p => EF.Functions.ILike(p.Name, $"%{search}%") || p.Sku == search || p.Barcode == search);
        if (categoryId is not null) q = q.Where(p => p.CategoryId == categoryId);
        var products = await q.OrderBy(p => p.Name).ToListAsync();
        var nextExpiry = await db.StockBatches.AsNoTracking().Where(b => b.BranchId == branch && b.Quantity > 0 && b.ExpiryDate != null)
            .GroupBy(b => b.ProductId).Select(g => new { ProductId = g.Key, Next = g.Min(x => x.ExpiryDate) }).ToDictionaryAsync(x => x.ProductId, x => x.Next);
        var rows = products.Select(p =>
        {
            var qty = levels.GetValueOrDefault(p.Id);
            return new
            {
                p.Id, p.Name, p.Sku, p.Barcode, p.CategoryId, p.ProductType, p.UnitId, p.Cost, p.Price, p.ReorderLevel, p.ReorderQty,
                p.PreferredSupplierId, quantity = qty, value = Math.Round(qty * p.Cost, 2), low = qty <= p.ReorderLevel,
                nextExpiry = nextExpiry.GetValueOrDefault(p.Id),
            };
        }).Where(r => !lowOnly || r.low).ToList();
        return Ok(new { items = rows, totalValue = rows.Sum(r => r.value), lowCount = rows.Count(r => r.low) });
    }

    [HttpGet("expiring")]
    public async Task<IActionResult> Expiring([FromQuery] int days = 7, [FromQuery] Guid? branchId = null)
    {
        var branch = await Branch(branchId);
        var limit = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(days));
        var batches = await (from b in db.StockBatches.AsNoTracking()
                             join p in db.Products on b.ProductId equals p.Id
                             where b.BranchId == branch && b.Quantity > 0 && b.ExpiryDate != null && b.ExpiryDate <= limit
                             orderby b.ExpiryDate
                             select new { b.Id, b.BatchNo, b.LotNo, b.ExpiryDate, b.Quantity, b.Cost, productId = p.Id, productName = p.Name, p.Price }).ToListAsync();
        return Ok(batches);
    }

    public record AdjustRequest(Guid ProductId, Guid? BranchId, decimal? Delta, decimal? NewQuantity, string Reason, string? Type, string? BatchNo, DateOnly? ExpiryDate, decimal? UnitCost);

    /// <summary>Manual adjustment: received, damaged, found, correction… Positive or negative.</summary>
    [HttpPost("adjust")]
    [RequirePermission(Permissions.InventoryManage)]
    public async Task<IActionResult> Adjust(AdjustRequest req)
    {
        var branch = await Branch(req.BranchId);
        var product = await db.Products.FindAsync(req.ProductId) ?? throw new ApiException(404, "Product not found");
        var level = await stock.GetLevelAsync(product.Id, branch);
        var delta = req.Delta ?? (req.NewQuantity is { } nq ? nq - level.Quantity : 0);
        if (delta == 0) throw new ApiException(400, "No change");
        await stock.ChangeAsync(product, branch, delta, req.Type ?? "adjustment", null, User.UserId(), req.Reason, req.UnitCost, req.BatchNo, req.ExpiryDate);
        log.Log("stock.adjust", "product", product.Id, new { delta, req.Reason });
        await db.SaveChangesAsync();
        return Ok(new { productId = product.Id, quantity = level.Quantity });
    }

    public record TransferLine(Guid ProductId, decimal Quantity);
    public record TransferRequest(Guid FromBranchId, Guid ToBranchId, List<TransferLine> Items, string? Notes, bool Complete = true);

    [HttpPost("transfers")]
    [RequirePermission(Permissions.InventoryManage)]
    public async Task<IActionResult> CreateTransfer(TransferRequest req)
    {
        if (req.FromBranchId == req.ToBranchId) throw new ApiException(400, "Choose two different locations");
        var t = new StockTransfer { TransferNo = Numbering.Next("TRF"), FromBranchId = req.FromBranchId, ToBranchId = req.ToBranchId, Notes = req.Notes, UserId = User.UserId(), Status = "in_transit" };
        db.StockTransfers.Add(t);
        foreach (var line in req.Items)
        {
            db.StockTransferItems.Add(new StockTransferItem { TransferId = t.Id, ProductId = line.ProductId, Quantity = line.Quantity });
            var product = await db.Products.FindAsync(line.ProductId) ?? throw new ApiException(404, "Product not found");
            await stock.ChangeAsync(product, req.FromBranchId, -line.Quantity, "transfer_out", t.TransferNo, User.UserId());
        }
        await db.SaveChangesAsync();
        if (req.Complete) return await CompleteTransfer(t.Id);
        return Ok(t);
    }

    [HttpPost("transfers/{id:guid}/complete")]
    [RequirePermission(Permissions.InventoryManage)]
    public async Task<IActionResult> CompleteTransfer(Guid id)
    {
        var t = await db.StockTransfers.FindAsync(id) ?? throw new ApiException(404, "Transfer not found");
        if (t.Status != "in_transit") throw new ApiException(409, "Transfer is not in transit");
        foreach (var line in await db.StockTransferItems.Where(i => i.TransferId == id).ToListAsync())
        {
            var product = await db.Products.FindAsync(line.ProductId);
            if (product is not null) await stock.ChangeAsync(product, t.ToBranchId, line.Quantity, "transfer_in", t.TransferNo, User.UserId());
        }
        t.Status = "completed";
        t.CompletedAt = DateTime.UtcNow;
        log.Log("stock.transfer", "stock_transfer", t.Id, new { t.TransferNo });
        await db.SaveChangesAsync();
        return Ok(t);
    }

    public record CountRequest(Guid? BranchId, string CountType, Guid? CategoryId, List<Guid>? ProductIds, string? Notes);

    /// <summary>Start a cycle count (category / selected products) or a full stocktake; snapshots expected quantities.</summary>
    [HttpPost("counts")]
    [RequirePermission(Permissions.InventoryManage)]
    public async Task<IActionResult> StartCount(CountRequest req)
    {
        var branch = await Branch(req.BranchId);
        var count = new StockCount { CountNo = Numbering.Next("CNT"), BranchId = branch, CountType = req.CountType, Notes = req.Notes, UserId = User.UserId() };
        db.StockCounts.Add(count);
        var q = db.Products.Where(p => p.IsActive && (p.ProductType == "stocked" || p.ProductType == "ingredient" || p.ProductType == "prepared"));
        if (req.CategoryId is not null) q = q.Where(p => p.CategoryId == req.CategoryId);
        if (req.ProductIds is { Count: > 0 }) q = q.Where(p => req.ProductIds.Contains(p.Id));
        var products = await q.ToListAsync();
        var levels = await db.StockLevels.Where(s => s.BranchId == branch).GroupBy(s => s.ProductId)
            .Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) }).ToDictionaryAsync(x => x.Key, x => x.Qty);
        foreach (var p in products)
            db.StockCountItems.Add(new StockCountItem { CountId = count.Id, ProductId = p.Id, ExpectedQty = levels.GetValueOrDefault(p.Id) });
        await db.SaveChangesAsync();
        return Ok(count);
    }

    public record CountLine(Guid ItemId, decimal? CountedQty);

    [HttpPut("counts/{id:guid}/items")]
    [RequirePermission(Permissions.InventoryManage)]
    public async Task<IActionResult> RecordCounts(Guid id, List<CountLine> lines)
    {
        var items = await db.StockCountItems.Where(i => i.CountId == id).ToListAsync();
        foreach (var line in lines)
            if (items.FirstOrDefault(i => i.Id == line.ItemId) is { } item) item.CountedQty = line.CountedQty;
        await db.SaveChangesAsync();
        return Ok(items);
    }

    /// <summary>Post variances as 'count' movements (shrinkage when negative).</summary>
    [HttpPost("counts/{id:guid}/complete")]
    [RequirePermission(Permissions.InventoryManage)]
    public async Task<IActionResult> CompleteCount(Guid id)
    {
        var count = await db.StockCounts.FindAsync(id) ?? throw new ApiException(404, "Count not found");
        if (count.Status != "in_progress") throw new ApiException(409, "Count already closed");
        var items = await db.StockCountItems.Where(i => i.CountId == id && i.CountedQty != null).ToListAsync();
        decimal shrinkValue = 0;
        foreach (var item in items)
        {
            var product = await db.Products.FindAsync(item.ProductId);
            if (product is null) continue;
            var level = await stock.GetLevelAsync(product.Id, count.BranchId);
            // Movement since the snapshot is preserved: variance = counted - expected
            var variance = item.CountedQty!.Value - item.ExpectedQty;
            if (variance == 0) continue;
            await stock.ChangeAsync(product, count.BranchId, variance, "count", count.CountNo, User.UserId(), variance < 0 ? "shrinkage" : "count gain");
            shrinkValue += variance * product.Cost;
        }
        count.Status = "completed";
        count.CompletedAt = DateTime.UtcNow;
        log.Log("stock.count_complete", "stock_count", count.Id, new { count.CountNo, shrinkValue });
        await db.SaveChangesAsync();
        return Ok(new { count, varianceValue = Math.Round(shrinkValue, 2) });
    }

    [HttpGet("valuation")]
    [RequirePermission(Permissions.ReportsView)]
    public async Task<IActionResult> Valuation([FromQuery] Guid? branchId)
    {
        var branch = await Branch(branchId);
        var rows = await (from s in db.StockLevels
                          join p in db.Products on s.ProductId equals p.Id
                          join c in db.Categories on p.CategoryId equals c.Id into cj
                          from c in cj.DefaultIfEmpty()
                          where s.BranchId == branch
                          group new { s, p } by c != null ? c.Name : "Uncategorised" into g
                          select new { category = g.Key, quantity = g.Sum(x => x.s.Quantity), costValue = g.Sum(x => x.s.Quantity * x.p.Cost), retailValue = g.Sum(x => x.s.Quantity * x.p.Price) })
            .ToListAsync();
        return Ok(new { rows, totalCost = rows.Sum(r => r.costValue), totalRetail = rows.Sum(r => r.retailValue) });
    }
}

// =====================================================================
// Purchasing
// =====================================================================
[ApiController]
[Route("api/purchasing")]
[Authorize]
[RequirePermission(Permissions.PurchasingManage)]
public class PurchasingController(AppDbContext db, StockService stock, ActivityLogger log) : ControllerBase
{
    public record PoLine(Guid ProductId, decimal Quantity, decimal UnitCost, decimal TaxRate);
    public record PoRequest(Guid SupplierId, Guid? BranchId, DateOnly? ExpectedDate, string? Notes, List<PoLine> Items, string Status = "draft");

    [HttpPost("orders")]
    public async Task<IActionResult> Create(PoRequest req)
    {
        var po = new PurchaseOrder
        {
            PoNumber = Numbering.Next("PO"), SupplierId = req.SupplierId, Status = req.Status, ExpectedDate = req.ExpectedDate, Notes = req.Notes, UserId = User.UserId(),
            BranchId = req.BranchId ?? User.BranchId() ?? await db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync(),
        };
        db.PurchaseOrders.Add(po);
        SetLines(po, req.Items);
        log.Log("po.create", "purchase_order", po.Id, new { po.PoNumber, po.Total });
        await db.SaveChangesAsync();
        return Ok(po);
    }

    [HttpPut("orders/{id:guid}")]
    public async Task<IActionResult> Update(Guid id, PoRequest req)
    {
        var po = await db.PurchaseOrders.FindAsync(id) ?? throw new ApiException(404, "PO not found");
        if (po.Status is "received" or "partial" or "cancelled") throw new ApiException(409, "PO can no longer be edited");
        po.SupplierId = req.SupplierId; po.ExpectedDate = req.ExpectedDate; po.Notes = req.Notes; po.Status = req.Status;
        db.PurchaseOrderItems.RemoveRange(db.PurchaseOrderItems.Where(i => i.PurchaseOrderId == id));
        SetLines(po, req.Items);
        await db.SaveChangesAsync();
        return Ok(po);
    }

    private void SetLines(PurchaseOrder po, List<PoLine> lines)
    {
        po.Subtotal = 0; po.TaxTotal = 0;
        foreach (var l in lines)
        {
            db.PurchaseOrderItems.Add(new PurchaseOrderItem { PurchaseOrderId = po.Id, ProductId = l.ProductId, Quantity = l.Quantity, UnitCost = l.UnitCost, TaxRate = l.TaxRate });
            po.Subtotal += l.Quantity * l.UnitCost;
            po.TaxTotal += l.Quantity * l.UnitCost * l.TaxRate;
        }
        po.Subtotal = Numbering.Money(po.Subtotal);
        po.TaxTotal = Numbering.Money(po.TaxTotal);
        po.Total = po.Subtotal + po.TaxTotal;
    }

    [HttpPost("orders/{id:guid}/status/{status}")]
    public async Task<IActionResult> SetStatus(Guid id, string status)
    {
        var po = await db.PurchaseOrders.FindAsync(id) ?? throw new ApiException(404, "PO not found");
        po.Status = status;
        await db.SaveChangesAsync();
        return Ok(po);
    }

    public record ReceiveLine(Guid ItemId, decimal Quantity, decimal? UnitCost, string? BatchNo, string? LotNo, DateOnly? ExpiryDate);
    public record ReceiveRequest(List<ReceiveLine> Items, string? Notes, string? InvoiceNo, DateOnly? InvoiceDueDate);

    /// <summary>Receive a delivery against a PO: stock in, batches/expiry, weighted-average cost, supplier invoice.</summary>
    [HttpPost("orders/{id:guid}/receive")]
    public async Task<IActionResult> Receive(Guid id, ReceiveRequest req)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var po = await db.PurchaseOrders.FindAsync(id) ?? throw new ApiException(404, "PO not found");
        var items = await db.PurchaseOrderItems.Where(i => i.PurchaseOrderId == id).ToListAsync();
        var grn = new GoodsReceipt { ReceiptNo = Numbering.Next("GRN"), PurchaseOrderId = id, SupplierId = po.SupplierId, BranchId = po.BranchId, Notes = req.Notes, UserId = User.UserId() };
        db.GoodsReceipts.Add(grn);
        foreach (var line in req.Items.Where(l => l.Quantity > 0))
        {
            var item = items.FirstOrDefault(i => i.Id == line.ItemId) ?? throw new ApiException(404, "PO line not found");
            var product = await db.Products.FindAsync(item.ProductId) ?? throw new ApiException(404, "Product not found");
            var cost = line.UnitCost ?? item.UnitCost;
            var level = await stock.GetLevelAsync(product.Id, po.BranchId);
            var onHand = Math.Max(0, level.Quantity);
            if (onHand + line.Quantity > 0) product.Cost = Math.Round((onHand * product.Cost + line.Quantity * cost) / (onHand + line.Quantity), 4);
            await stock.ChangeAsync(product, po.BranchId, line.Quantity, "purchase", grn.ReceiptNo, User.UserId(), null, cost, line.BatchNo, line.ExpiryDate);
            item.ReceivedQty += line.Quantity;
            grn.Total += Numbering.Money(line.Quantity * cost * (1 + item.TaxRate));
        }
        po.Status = items.All(i => i.ReceivedQty >= i.Quantity) ? "received" : "partial";
        var supplier = await db.Suppliers.FindAsync(po.SupplierId);
        if (supplier is not null) supplier.Balance += grn.Total;
        if (!string.IsNullOrWhiteSpace(req.InvoiceNo))
            db.SupplierInvoices.Add(new SupplierInvoice { InvoiceNo = req.InvoiceNo, SupplierId = po.SupplierId, PurchaseOrderId = po.Id, Amount = grn.Total, DueDate = req.InvoiceDueDate });
        log.Log("po.receive", "purchase_order", po.Id, new { po.PoNumber, grn.ReceiptNo, grn.Total });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { po, grn });
    }

    public record InvoicePayment(decimal Amount);

    [HttpPost("invoices/{id:guid}/pay")]
    public async Task<IActionResult> PayInvoice(Guid id, InvoicePayment req)
    {
        var inv = await db.SupplierInvoices.FindAsync(id) ?? throw new ApiException(404, "Invoice not found");
        inv.PaidAmount += req.Amount;
        inv.Status = inv.PaidAmount >= inv.Amount ? "paid" : "partial";
        var supplier = await db.Suppliers.FindAsync(inv.SupplierId);
        if (supplier is not null) supplier.Balance -= req.Amount;
        log.Log("supplier_invoice.pay", "supplier_invoice", id, req);
        await db.SaveChangesAsync();
        return Ok(inv);
    }

    public record ReturnLine(Guid ProductId, decimal Quantity, decimal UnitCost);
    public record PurchaseReturnRequest(Guid SupplierId, Guid? BranchId, string? Reason, List<ReturnLine> Items);

    [HttpPost("returns")]
    public async Task<IActionResult> Return(PurchaseReturnRequest req)
    {
        var branch = req.BranchId ?? User.BranchId() ?? await db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync();
        var r = new PurchaseReturn { ReturnNo = Numbering.Next("PRT"), SupplierId = req.SupplierId, BranchId = branch, Reason = req.Reason, UserId = User.UserId() };
        db.PurchaseReturns.Add(r);
        foreach (var l in req.Items)
        {
            var product = await db.Products.FindAsync(l.ProductId) ?? throw new ApiException(404, "Product not found");
            db.PurchaseReturnItems.Add(new PurchaseReturnItem { PurchaseReturnId = r.Id, ProductId = l.ProductId, Quantity = l.Quantity, UnitCost = l.UnitCost });
            await stock.ChangeAsync(product, branch, -l.Quantity, "purchase_return", r.ReturnNo, User.UserId(), req.Reason, l.UnitCost);
            r.Total += Numbering.Money(l.Quantity * l.UnitCost);
        }
        var supplier = await db.Suppliers.FindAsync(req.SupplierId);
        if (supplier is not null) supplier.Balance -= r.Total;
        log.Log("purchase.return", "purchase_return", r.Id, new { r.ReturnNo, r.Total });
        await db.SaveChangesAsync();
        return Ok(r);
    }

    /// <summary>Low-stock reorder suggestions grouped by preferred supplier.</summary>
    [HttpGet("suggestions")]
    public async Task<IActionResult> Suggestions([FromQuery] Guid? branchId)
    {
        var branch = branchId ?? User.BranchId() ?? await db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync();
        var levels = await db.StockLevels.Where(s => s.BranchId == branch).GroupBy(s => s.ProductId)
            .Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) }).ToDictionaryAsync(x => x.Key, x => x.Qty);
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && p.ReorderLevel > 0 && (p.ProductType == "stocked" || p.ProductType == "ingredient")).ToListAsync();
        var suppliers = await db.Suppliers.AsNoTracking().ToDictionaryAsync(s => s.Id, s => s.Name);
        var rows = products.Where(p => levels.GetValueOrDefault(p.Id) <= p.ReorderLevel)
            .Select(p => new
            {
                productId = p.Id, p.Name, onHand = levels.GetValueOrDefault(p.Id), p.ReorderLevel,
                suggestedQty = Math.Max(p.ReorderQty, p.ReorderLevel - levels.GetValueOrDefault(p.Id)), unitCost = p.Cost,
                supplierId = p.PreferredSupplierId, supplierName = p.PreferredSupplierId is { } s && suppliers.TryGetValue(s, out var n) ? n : "No preferred supplier",
            }).OrderBy(r => r.supplierName).ToList();
        return Ok(rows);
    }
}
