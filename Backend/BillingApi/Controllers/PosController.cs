using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Controllers;

[ApiController]
[Route("api/pos")]
[Authorize]
public class PosController(AppDbContext db, OrderService orders, SettingsService settings, ActivityLogger log) : ControllerBase
{
    /// <summary>Everything the register needs in one call (also cached by the client for offline mode).</summary>
    [HttpGet("catalog")]
    public async Task<IActionResult> Catalog([FromQuery] Guid? branchId)
    {
        var branch = branchId ?? User.BranchId() ?? await db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync();
        var stock = await db.StockLevels.Where(s => s.BranchId == branch)
            .GroupBy(s => s.ProductId).Select(g => new { ProductId = g.Key, Qty = g.Sum(x => x.Quantity) })
            .ToDictionaryAsync(x => x.ProductId, x => x.Qty);
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && p.ProductType != "ingredient").OrderBy(p => p.Name).ToListAsync();
        return Ok(new
        {
            branchId = branch,
            products = products.Select(p => new { product = p, stock = stock.GetValueOrDefault(p.Id) }),
            categories = await db.Categories.AsNoTracking().Where(c => c.IsActive).OrderBy(c => c.SortOrder).ToListAsync(),
            variants = await db.ProductVariants.AsNoTracking().Where(v => v.IsActive).ToListAsync(),
            packs = await db.ProductPacks.AsNoTracking().ToListAsync(),
            modifierGroups = await db.ModifierGroups.AsNoTracking().ToListAsync(),
            modifiers = await db.Modifiers.AsNoTracking().Where(m => m.IsActive).ToListAsync(),
            productModifierGroups = await db.ProductModifierGroups.AsNoTracking().ToListAsync(),
            taxRates = await db.TaxRates.AsNoTracking().Where(t => t.IsActive).ToListAsync(),
            serviceCharges = await db.ServiceCharges.AsNoTracking().Where(t => t.IsActive).ToListAsync(),
            promotions = await db.Promotions.AsNoTracking().Where(p => p.IsActive).ToListAsync(),
        });
    }

    /// <summary>Barcode / SKU / PLU lookup including variable-weight (price or weight embedded) barcodes.</summary>
    [HttpGet("lookup")]
    public async Task<IActionResult> Lookup([FromQuery] string code)
    {
        code = code.Trim();
        var product = await db.Products.AsNoTracking().FirstOrDefaultAsync(p => p.IsActive && (p.Barcode == code || p.Sku == code || p.PluCode == code));
        if (product is not null) return Ok(new { product, quantity = product.IsWeighed ? (decimal?)null : 1m });

        var variant = await db.ProductVariants.AsNoTracking().FirstOrDefaultAsync(v => v.Barcode == code || v.Sku == code);
        if (variant is not null)
            return Ok(new { product = await db.Products.FindAsync(variant.ProductId), variant, quantity = 1m });

        var pack = await db.ProductPacks.AsNoTracking().FirstOrDefaultAsync(p => p.Barcode == code);
        if (pack is not null)
            return Ok(new { product = await db.Products.FindAsync(pack.ProductId), pack, quantity = 1m });

        // Variable-weight barcode: PP IIIII VVVVV C
        var cfg = await settings.GetAsync("scaleBarcode");
        var prefixes = cfg.TryGetProperty("prefixes", out var pre) ? pre.EnumerateArray().Select(x => x.GetString()!).ToList() : ["2"];
        var itemDigits = cfg.TryGetProperty("itemDigits", out var id) ? id.GetInt32() : 5;
        var valueDigits = cfg.TryGetProperty("valueDigits", out var vd) ? vd.GetInt32() : 5;
        var mode = cfg.TryGetProperty("mode", out var m) ? m.GetString() : "price";
        var divisor = cfg.TryGetProperty("valueDivisor", out var dv) ? dv.GetDecimal() : 100m;
        var prefix = prefixes.FirstOrDefault(p => code.StartsWith(p));
        if (code.Length == 13 && code.All(char.IsDigit) && prefix is not null)
        {
            var item = code.Substring(prefix.Length, itemDigits).TrimStart('0');
            var value = decimal.Parse(code.Substring(prefix.Length + itemDigits, valueDigits)) / divisor;
            var weighed = await db.Products.AsNoTracking().Where(p => p.IsActive && p.PluCode != null).ToListAsync();
            var match = weighed.FirstOrDefault(p => p.PluCode!.TrimStart('0') == item);
            if (match is not null)
            {
                var qty = mode == "weight" ? value : (match.Price > 0 ? Math.Round(value / match.Price, 3) : 1);
                return Ok(new { product = match, quantity = qty, embeddedPrice = mode == "price" ? value : (decimal?)null, variableWeight = true });
            }
        }
        return NotFound(new { error = $"No product for code {code}" });
    }

    /// <summary>Live price preview for the register: promotions, discounts, tax and service charge. Nothing is saved.</summary>
    [HttpPost("quote")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Quote(OrderRequest req)
    {
        orders.QuoteMode = true;
        req.ClientRef = null;
        var order = await orders.SaveAsync(req);
        var items = orders.LastItems
            .Select(i => new { i.Id, i.Name, i.Quantity, i.UnitPrice, i.LineTotal, i.Discount, i.TaxAmount, i.TaxRate, i.PromotionId }).ToList();
        var result = new
        {
            order.Subtotal, order.DiscountTotal, order.TaxTotal, order.ServiceCharge, order.Tip, order.Total, order.PaidTotal, order.BalanceDue, items,
        };
        db.ChangeTracker.Clear();
        return Ok(result);
    }

    /// <summary>Save (create/update) an open, held or pending order without taking payment.</summary>
    [HttpPost("orders")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> SaveOrder(OrderRequest req)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        req.Status ??= req.OrderType == "dine_in" ? "open" : "held";
        var order = await orders.SaveAsync(req);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(await orders.GetDetailAsync(order.Id));
    }

    /// <summary>One-shot checkout: save + pay. Used by counter/retail sales and offline sync.</summary>
    [HttpPost("checkout")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Checkout(OrderRequest req)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        if (req.ClientRef is not null && req.Id is null)
        {
            var dup = await db.Orders.FirstOrDefaultAsync(o => o.ClientRef == req.ClientRef);
            if (dup is not null) return Ok(await orders.GetDetailAsync(dup.Id));
        }
        await RequireShiftAsync(req);
        req.Status ??= "open";
        var order = await orders.SaveAsync(req);
        await orders.PayAsync(order, req.Payments ?? []);
        if (order.Status != "completed" && order.OrderType != "dine_in") order.Status = "open";
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(await orders.GetDetailAsync(order.Id));
    }

    public record PayRequest(List<PaymentRequest> Payments, decimal? Tip);

    [HttpPost("orders/{id:guid}/pay")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Pay(Guid id, PayRequest req)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var order = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        if (req.Tip is { } tip && tip != order.Tip)
        {
            order.Total += tip - order.Tip;
            order.Tip = tip;
        }
        await orders.PayAsync(order, req.Payments);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(await orders.GetDetailAsync(order.Id));
    }

    /// <summary>Upload sales captured while offline. Each carries a clientRef so retries are safe.</summary>
    [HttpPost("sync")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Sync(List<OrderRequest> pending)
    {
        var results = new List<object>();
        foreach (var req in pending)
        {
            try
            {
                await using var tx = await db.Database.BeginTransactionAsync();
                var dup = req.ClientRef is null ? null : await db.Orders.FirstOrDefaultAsync(o => o.ClientRef == req.ClientRef);
                if (dup is null)
                {
                    req.AgeVerified = true; // verified at the till while offline
                    var order = await orders.SaveAsync(req);
                    order.Notes = string.Join(" ", new[] { order.Notes, "[offline sale]" }.Where(s => !string.IsNullOrWhiteSpace(s)));
                    await orders.PayAsync(order, req.Payments ?? []);
                    await db.SaveChangesAsync();
                    dup = order;
                }
                await tx.CommitAsync();
                results.Add(new { req.ClientRef, ok = true, orderNumber = dup.OrderNumber, id = dup.Id });
            }
            catch (Exception ex)
            {
                db.ChangeTracker.Clear();
                results.Add(new { req.ClientRef, ok = false, error = ex.Message });
            }
        }
        return Ok(results);
    }

    [HttpGet("orders/{id:guid}")]
    public async Task<IActionResult> Detail(Guid id) => Ok(await orders.GetDetailAsync(id));

    [HttpGet("orders/active")]
    public async Task<IActionResult> Active([FromQuery] string? status)
    {
        var statuses = (status ?? "held,open,pending").Split(',');
        var list = await db.Orders.AsNoTracking().Where(o => statuses.Contains(o.Status)).OrderByDescending(o => o.CreatedAt).Take(200).ToListAsync();
        return Ok(list);
    }

    /// <summary>Receipt lookup for returns and reprints (order number, client ref, or last digits).</summary>
    [HttpGet("receipt/{number}")]
    public async Task<IActionResult> Receipt(string number)
    {
        var order = await db.Orders.AsNoTracking().FirstOrDefaultAsync(o => o.OrderNumber == number || o.ClientRef == number)
                    ?? await db.Orders.AsNoTracking().Where(o => o.OrderNumber.EndsWith(number)).OrderByDescending(o => o.CreatedAt).FirstOrDefaultAsync();
        if (order is null) return NotFound(new { error = "Receipt not found" });
        return Ok(await orders.GetDetailAsync(order.Id));
    }

    public record ReasonRequest(string Reason);

    [HttpPost("orders/{id:guid}/void")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Void(Guid id, ReasonRequest req)
    {
        var order = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        await orders.VoidAsync(order, req.Reason);
        await db.SaveChangesAsync();
        return Ok(order);
    }

    public record SplitRequest(List<SplitLine> Lines);
    public record SplitLine(Guid ItemId, decimal Quantity);

    /// <summary>Move selected items (or part quantities) to a new check.</summary>
    [HttpPost("orders/{id:guid}/split")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Split(Guid id, SplitRequest req)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var source = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        if (source.PaidTotal > 0) throw new ApiException(409, "Cannot split an order that already has payments");
        var target = new Order
        {
            OrderNumber = Numbering.Next("ORD"), BranchId = source.BranchId, RegisterId = source.RegisterId, ShiftId = source.ShiftId,
            UserId = User.UserId(), CustomerId = source.CustomerId, TableId = source.TableId, OrderType = source.OrderType,
            Channel = source.Channel, Status = source.Status, ParentOrderId = source.Id, Guests = 1,
        };
        db.Orders.Add(target);
        var items = await db.OrderItems.Where(i => i.OrderId == id).ToListAsync();
        foreach (var line in req.Lines)
        {
            var item = items.FirstOrDefault(i => i.Id == line.ItemId) ?? throw new ApiException(404, "Item not found");
            if (line.Quantity >= item.Quantity) { item.OrderId = target.Id; continue; }
            var ratio = line.Quantity / item.Quantity;
            var moved = new OrderItem
            {
                OrderId = target.Id, ProductId = item.ProductId, VariantId = item.VariantId, Name = item.Name, Sku = item.Sku,
                Quantity = line.Quantity, UnitPrice = item.UnitPrice, Cost = item.Cost,
                Discount = Numbering.Money(item.Discount * ratio), TaxRate = item.TaxRate, TaxAmount = Numbering.Money(item.TaxAmount * ratio),
                LineTotal = Numbering.Money(item.LineTotal * ratio), Modifiers = item.Modifiers, Notes = item.Notes, Course = item.Course,
                Seat = item.Seat, KitchenStationId = item.KitchenStationId, KitchenStatus = item.KitchenStatus, FiredAt = item.FiredAt,
            };
            item.Quantity -= line.Quantity;
            item.Discount -= moved.Discount; item.TaxAmount -= moved.TaxAmount; item.LineTotal -= moved.LineTotal;
            db.OrderItems.Add(moved);
        }
        await db.SaveChangesAsync();
        await orders.RepriceAsync(source);
        await orders.RepriceAsync(target);
        log.Log("order.split", "order", source.Id, new { from = source.OrderNumber, to = target.OrderNumber });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { source = await orders.GetDetailAsync(source.Id), target = await orders.GetDetailAsync(target.Id) });
    }

    public record MergeRequest(Guid TargetId, List<Guid> SourceIds);

    [HttpPost("orders/merge")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Merge(MergeRequest req)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var target = await db.Orders.FindAsync(req.TargetId) ?? throw new ApiException(404, "Target order not found");
        foreach (var sid in req.SourceIds.Where(s => s != req.TargetId))
        {
            var source = await db.Orders.FindAsync(sid) ?? throw new ApiException(404, "Order not found");
            if (source.PaidTotal > 0) throw new ApiException(409, $"{source.OrderNumber} has payments and cannot be merged");
            await db.OrderItems.Where(i => i.OrderId == sid).ForEachAsync(i => i.OrderId = target.Id);
            source.Status = "voided";
            source.VoidReason = $"Merged into {target.OrderNumber}";
            target.Guests += source.Guests;
            if (source.TableId is { } tid && tid != target.TableId)
            {
                var table = await db.DiningTables.FindAsync(tid);
                if (table is not null) { table.CurrentOrderId = null; table.Status = "available"; }
            }
        }
        await db.SaveChangesAsync();
        await orders.RepriceAsync(target);
        log.Log("order.merge", "order", target.Id, new { target.OrderNumber, req.SourceIds });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(await orders.GetDetailAsync(target.Id));
    }

    public record TransferRequest(Guid? TableId, Guid? UserId);

    [HttpPost("orders/{id:guid}/transfer")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Transfer(Guid id, TransferRequest req)
    {
        var order = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        if (req.TableId is { } newTable && newTable != order.TableId)
        {
            var target = await db.DiningTables.FindAsync(newTable) ?? throw new ApiException(404, "Table not found");
            if (target.CurrentOrderId is not null) throw new ApiException(409, $"Table {target.Name} is occupied – merge the checks instead");
            if (order.TableId is { } old)
            {
                var t = await db.DiningTables.FindAsync(old);
                if (t is not null) { t.CurrentOrderId = null; t.Status = "available"; }
            }
            target.CurrentOrderId = order.Id;
            target.Status = "occupied";
            order.TableId = newTable;
        }
        if (req.UserId is { } uid) order.UserId = uid;
        log.Log("order.transfer", "order", order.Id, req);
        await db.SaveChangesAsync();
        return Ok(order);
    }

    [HttpPost("orders/{id:guid}/send-kitchen")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> SendKitchen(Guid id)
    {
        var items = await db.OrderItems.Where(i => i.OrderId == id).ToListAsync();
        OrderService.FireNewItems(items);
        await db.SaveChangesAsync();
        return Ok(items);
    }

    [HttpPost("orders/{id:guid}/fire-course/{course:int}")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> FireCourse(Guid id, int course)
    {
        var items = await db.OrderItems.Where(i => i.OrderId == id && i.Course == course && (i.KitchenStatus == "held" || i.KitchenStatus == "new")).ToListAsync();
        foreach (var i in items) { i.KitchenStatus = "fired"; i.FiredAt = DateTime.UtcNow; }
        await db.SaveChangesAsync();
        return Ok(items);
    }

    [HttpPost("orders/{id:guid}/reopen")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Reopen(Guid id, [FromServices] ApprovalService approvals)
    {
        var order = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        if (order.Status != "completed") throw new ApiException(409, "Only completed orders can be reopened");
        await approvals.RequireAsync(Permissions.PosRefund, "reopen_order", order.OrderNumber);
        // Reopening keeps payments; additional items create a balance due.
        order.Status = "open";
        order.CompletedAt = null;
        log.Log("order.reopen", "order", order.Id, new { order.OrderNumber });
        await db.SaveChangesAsync();
        return Ok(order);
    }

    public record StatusRequest(string FulfillmentStatus, bool Notify = false);

    /// <summary>Online / pickup / delivery fulfilment status; optionally notifies the customer.</summary>
    [HttpPost("orders/{id:guid}/fulfillment")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Fulfillment(Guid id, StatusRequest req, [FromServices] NotificationService notify)
    {
        var order = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        order.FulfillmentStatus = req.FulfillmentStatus;
        if (req.FulfillmentStatus == "accepted" && order.Status == "pending")
        {
            order.Status = "open";
            OrderService.FireNewItems(await db.OrderItems.Where(i => i.OrderId == id).ToListAsync());
        }
        if (req.FulfillmentStatus is "collected" or "delivered" && order.BalanceDue <= 0 && order.Status != "completed")
        {
            order.Status = "completed";
            order.CompletedAt = DateTime.UtcNow;
        }
        if (req.Notify) await notify.OrderStatusAsync(order);
        log.Log("order.fulfillment", "order", order.Id, req);
        await db.SaveChangesAsync();
        return Ok(order);
    }

    public record PickRequest(decimal PickedQty, Guid? SubstituteProductId);

    [HttpPost("items/{itemId:guid}/pick")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Pick(Guid itemId, PickRequest req)
    {
        var item = await db.OrderItems.FindAsync(itemId) ?? throw new ApiException(404, "Item not found");
        item.PickedQty = req.PickedQty;
        item.SubstituteProductId = req.SubstituteProductId;
        if (req.SubstituteProductId is { } sub)
        {
            var p = await db.Products.FindAsync(sub);
            if (p is not null) item.Notes = $"Substituted with {p.Name}";
        }
        await db.SaveChangesAsync();
        return Ok(item);
    }

    [HttpPost("drawer/open")]
    [RequirePermission(Permissions.PosOpenDrawer)]
    public async Task<IActionResult> OpenDrawer()
    {
        log.Log("drawer.open_no_sale");
        await db.SaveChangesAsync();
        return Ok(new { ok = true });
    }

    private async Task RequireShiftAsync(OrderRequest req)
    {
        if (req.Channel != "pos") return;
        if (!await settings.GetBoolAsync("pos", "requireOpenShift", true)) return;
        var uid = User.UserId();
        var open = req.ShiftId is not null || await db.Shifts.AnyAsync(s => s.UserId == uid && s.Status == "open");
        if (!open) throw new ApiException(409, "Open a cashier shift before taking payments", "shift_required");
    }
}
