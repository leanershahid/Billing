using System.Text;
using BillingApi.Data;
using BillingApi.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Controllers;

/// <summary>
/// All reports accept ?from=&amp;to=&amp;branchId=. Every report returns { columns, rows, summary? } style JSON
/// (or a dashboard object) so the client can render a table, chart and CSV export generically.
/// </summary>
[ApiController]
[Route("api/reports")]
[Authorize]
[RequirePermission(Permissions.ReportsView)]
public class ReportsController(AppDbContext db) : ControllerBase
{
    private static readonly string[] SoldStatuses = ["completed", "partially_refunded", "refunded"];

    private (DateTime From, DateTime To) Range(DateTime? from, DateTime? to)
    {
        var f = from.HasValue ? DateTime.SpecifyKind(from.Value, DateTimeKind.Utc) : DateTime.UtcNow.Date.AddDays(-29);
        var t = to.HasValue ? DateTime.SpecifyKind(to.Value, DateTimeKind.Utc) : DateTime.UtcNow.Date.AddDays(1);
        if (t <= f) t = f.AddDays(1);
        return (f, t);
    }

    private IQueryable<Models.Order> Sales(DateTime f, DateTime t, Guid? branchId) =>
        db.Orders.AsNoTracking().Where(o => SoldStatuses.Contains(o.Status) && o.CreatedAt >= f && o.CreatedAt < t && (branchId == null || o.BranchId == branchId));

    private async Task<List<SaleLine>> Lines(DateTime f, DateTime t, Guid? branchId) =>
        await (from i in db.OrderItems.AsNoTracking()
               join o in db.Orders on i.OrderId equals o.Id
               join p in db.Products on i.ProductId equals p.Id into pj
               from p in pj.DefaultIfEmpty()
               join c in db.Categories on p.CategoryId equals c.Id into cj
               from c in cj.DefaultIfEmpty()
               where SoldStatuses.Contains(o.Status) && o.CreatedAt >= f && o.CreatedAt < t && !i.IsVoid && (branchId == null || o.BranchId == branchId)
               select new SaleLine(i.OrderId, i.ProductId, i.Name, c != null ? c.Name : "Uncategorised", i.Quantity - i.ReturnedQty, i.LineTotal - i.Discount,
                   i.Cost, i.PromotionId, i.KitchenStationId, i.FiredAt, i.ReadyAt, o.CreatedAt, o.UserId, o.RegisterId, o.TableId)).ToListAsync();

    public record SaleLine(Guid OrderId, Guid? ProductId, string Name, string Category, decimal Qty, decimal Net, decimal Cost, Guid? PromotionId,
        Guid? StationId, DateTime? FiredAt, DateTime? ReadyAt, DateTime CreatedAt, Guid? UserId, Guid? RegisterId, Guid? TableId);

    [HttpGet("dashboard")]
    public async Task<IActionResult> Dashboard([FromQuery] Guid? branchId)
    {
        var today = DateTime.UtcNow.Date;
        var todayOrders = await Sales(today, today.AddDays(1), branchId).ToListAsync();
        var last7 = await Sales(today.AddDays(-6), today.AddDays(1), branchId).Select(o => new { o.CreatedAt, o.Total }).ToListAsync();
        var lines = await Lines(today, today.AddDays(1), branchId);
        var lowStock = await (from p in db.Products
                              let qty = db.StockLevels.Where(s => s.ProductId == p.Id).Sum(s => (decimal?)s.Quantity) ?? 0
                              where p.IsActive && p.ReorderLevel > 0 && qty <= p.ReorderLevel
                              select new { p.Id, p.Name, qty, p.ReorderLevel }).Take(10).ToListAsync();
        var soon = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(3));
        var expiring = await db.StockBatches.CountAsync(b => b.Quantity > 0 && b.ExpiryDate != null && b.ExpiryDate <= soon);
        var preorders = await db.AdvanceOrders.AsNoTracking().Where(a => a.DueAt >= today && a.DueAt < today.AddDays(2) && a.Status != "cancelled" && a.Status != "completed").OrderBy(a => a.DueAt).Take(10).ToListAsync();
        var openOrders = await db.Orders.CountAsync(o => o.Status == "open" || o.Status == "pending");
        var kitchenQueue = await db.OrderItems.CountAsync(i => (i.KitchenStatus == "fired" || i.KitchenStatus == "preparing") && !i.IsVoid);
        return Ok(new
        {
            salesToday = todayOrders.Sum(o => o.Total),
            ordersToday = todayOrders.Count,
            avgBasket = todayOrders.Count == 0 ? 0 : Math.Round(todayOrders.Average(o => o.Total), 2),
            grossProfitToday = Math.Round(lines.Sum(l => l.Net - l.Cost * l.Qty), 2),
            last7Days = Enumerable.Range(0, 7).Select(d => today.AddDays(-6 + d)).Select(d => new { date = d.ToString("yyyy-MM-dd"), total = last7.Where(o => o.CreatedAt.Date == d).Sum(o => o.Total) }),
            byHour = todayOrders.GroupBy(o => o.CreatedAt.ToLocalTime().Hour).OrderBy(g => g.Key).Select(g => new { hour = g.Key, total = g.Sum(o => o.Total), orders = g.Count() }),
            topProducts = lines.GroupBy(l => l.Name).Select(g => new { name = g.Key, qty = g.Sum(x => x.Qty), sales = g.Sum(x => x.Net) }).OrderByDescending(x => x.sales).Take(8),
            byOrderType = todayOrders.GroupBy(o => o.OrderType).Select(g => new { type = g.Key, total = g.Sum(o => o.Total) }),
            lowStock, expiringBatches = expiring, preorders, openOrders, kitchenQueue,
        });
    }

    [HttpGet("{name}")]
    public async Task<IActionResult> Run(string name, [FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] Guid? branchId, [FromQuery] string? groupBy, [FromQuery] string? format)
    {
        var (f, t) = Range(from, to);
        object result = name switch
        {
            "sales" => await SalesReport(f, t, branchId, groupBy ?? "day"),
            "payments" => await Payments(f, t, branchId),
            "taxes" => await Taxes(f, t, branchId),
            "discounts" => await Discounts(f, t, branchId),
            "refunds-voids" => await RefundsVoids(f, t, branchId),
            "cash-variance" => await CashVariance(f, t, branchId),
            "margins" => await Margins(f, t, branchId),
            "stock-movement" => await StockMovement(f, t, branchId),
            "expiry" => await Expiry(branchId),
            "waste" => await Waste(f, t, branchId),
            "shrinkage" => await Shrinkage(f, t, branchId),
            "supplier-purchases" => await SupplierPurchases(f, t),
            "customer-balances" => await CustomerBalances(),
            "credit-sales" => await CreditSales(f, t),
            "production" => await Production(f, t),
            "preorders" => await Preorders(f, t),
            "tables" => await Tables(f, t, branchId),
            "kitchen-times" => await KitchenTimes(f, t, branchId),
            "menu-engineering" => await MenuEngineering(f, t, branchId),
            "food-cost" => await FoodCost(f, t, branchId),
            "basket" => await Basket(f, t, branchId),
            "product-movement" => await ProductMovement(f, t, branchId),
            "promotions" => await Promotions(f, t, branchId),
            "cashiers" => await Cashiers(f, t, branchId),
            "lanes" => await Lanes(f, t, branchId),
            "accounting-export" => await AccountingExport(f, t, branchId),
            _ => throw new ApiException(404, $"Unknown report '{name}'"),
        };
        if (format == "csv" && result is Table table) return File(Encoding.UTF8.GetBytes(table.ToCsv()), "text/csv", $"{name}-{f:yyyyMMdd}-{t:yyyyMMdd}.csv");
        return Ok(result);
    }

    public record Table(string Title, List<string> Columns, List<object?[]> Rows, Dictionary<string, object?>? Summary = null, string? Chart = null)
    {
        public string ToCsv()
        {
            var sb = new StringBuilder();
            sb.AppendLine(string.Join(',', Columns.Select(Esc)));
            foreach (var r in Rows) sb.AppendLine(string.Join(',', r.Select(v => Esc(v?.ToString() ?? ""))));
            return sb.ToString();
            static string Esc(string s) => s.Contains(',') || s.Contains('"') ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
        }
    }

    // ---------------- Sales ----------------
    private async Task<Table> SalesReport(DateTime f, DateTime t, Guid? branchId, string groupBy)
    {
        var orders = await Sales(f, t, branchId).ToListAsync();
        if (groupBy is "product" or "category")
        {
            var lines = await Lines(f, t, branchId);
            var rows = lines.GroupBy(l => groupBy == "product" ? l.Name : l.Category)
                .Select(g => new object?[] { g.Key, g.Sum(x => x.Qty), Math.Round(g.Sum(x => x.Net), 2), Math.Round(g.Sum(x => x.Net - x.Cost * x.Qty), 2) })
                .OrderByDescending(r => (decimal)r[2]!).ToList();
            return new Table($"Sales by {groupBy}", [groupBy == "product" ? "Product" : "Category", "Qty", "Net sales", "Gross profit"], rows,
                new() { ["Net sales"] = lines.Sum(l => l.Net) }, "bar");
        }
        var users = await db.AppUsers.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName);
        var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name);
        var registers = await db.Registers.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name);
        Func<Models.Order, string> key = groupBy switch
        {
            "hour" => o => o.CreatedAt.ToLocalTime().Hour.ToString("00") + ":00",
            "weekday" => o => o.CreatedAt.ToLocalTime().DayOfWeek.ToString(),
            "month" => o => o.CreatedAt.ToLocalTime().ToString("yyyy-MM"),
            "cashier" => o => o.UserId is { } u && users.TryGetValue(u, out var n) ? n : "Unknown",
            "branch" or "outlet" or "location" => o => branches.GetValueOrDefault(o.BranchId, "?"),
            "register" => o => o.RegisterId is { } r && registers.TryGetValue(r, out var rn) ? rn : "No register",
            "orderType" => o => o.OrderType,
            "channel" => o => o.Channel,
            _ => o => o.CreatedAt.ToLocalTime().ToString("yyyy-MM-dd"),
        };
        var grouped = orders.GroupBy(key).OrderBy(g => g.Key).Select(g => new object?[]
        {
            g.Key, g.Count(), Math.Round(g.Sum(o => o.Subtotal), 2), Math.Round(g.Sum(o => o.DiscountTotal), 2), Math.Round(g.Sum(o => o.TaxTotal), 2),
            Math.Round(g.Sum(o => o.ServiceCharge + o.Tip), 2), Math.Round(g.Sum(o => o.Total), 2), Math.Round(g.Average(o => o.Total), 2),
        }).ToList();
        return new Table($"Sales by {groupBy}", [groupBy, "Orders", "Gross", "Discounts", "Tax", "Service + tips", "Total", "Avg order"], grouped,
            new() { ["Orders"] = orders.Count, ["Total"] = orders.Sum(o => o.Total), ["Average"] = orders.Count > 0 ? Math.Round(orders.Average(o => o.Total), 2) : 0 }, "bar");
    }

    private async Task<Table> Payments(DateTime f, DateTime t, Guid? branchId)
    {
        var rows = await (from p in db.Payments.AsNoTracking() join o in db.Orders on p.OrderId equals o.Id
                          where p.CreatedAt >= f && p.CreatedAt < t && (branchId == null || o.BranchId == branchId)
                          group p by new { p.Method, p.Status } into g
                          select new { g.Key.Method, g.Key.Status, Count = g.Count(), Amount = g.Sum(x => x.Amount) }).ToListAsync();
        return new Table("Payments by method", ["Method", "Status", "Count", "Amount"], rows.Select(r => new object?[] { r.Method, r.Status, r.Count, r.Amount }).ToList(),
            new() { ["Net received"] = rows.Sum(r => r.Amount) }, "pie");
    }

    private async Task<Table> Taxes(DateTime f, DateTime t, Guid? branchId)
    {
        var rows = await (from i in db.OrderItems.AsNoTracking() join o in db.Orders on i.OrderId equals o.Id
                          where SoldStatuses.Contains(o.Status) && o.CreatedAt >= f && o.CreatedAt < t && !i.IsVoid && (branchId == null || o.BranchId == branchId)
                          group i by i.TaxRate into g
                          select new { Rate = g.Key, Taxable = g.Sum(x => x.LineTotal - x.Discount), Tax = g.Sum(x => x.TaxAmount) }).ToListAsync();
        return new Table("Tax summary", ["Rate %", "Taxable sales", "Tax"], rows.Select(r => new object?[] { r.Rate * 100, Math.Round(r.Taxable, 2), Math.Round(r.Tax, 2) }).ToList(),
            new() { ["Total tax"] = rows.Sum(r => r.Tax) });
    }

    private async Task<Table> Discounts(DateTime f, DateTime t, Guid? branchId)
    {
        var lines = await (from i in db.OrderItems.AsNoTracking() join o in db.Orders on i.OrderId equals o.Id
                           join pr in db.Promotions on i.PromotionId equals pr.Id into pj from pr in pj.DefaultIfEmpty()
                           where SoldStatuses.Contains(o.Status) && o.CreatedAt >= f && o.CreatedAt < t && i.Discount > 0 && (branchId == null || o.BranchId == branchId)
                           select new { Source = pr != null ? "Promotion: " + pr.Name : (o.CouponCode != null ? "Coupon: " + o.CouponCode : "Manual / group discount"), i.Discount, i.OrderId }).ToListAsync();
        var rows = lines.GroupBy(l => l.Source).Select(g => new object?[] { g.Key, g.Select(x => x.OrderId).Distinct().Count(), Math.Round(g.Sum(x => x.Discount), 2) })
            .OrderByDescending(r => (decimal)r[2]!).ToList();
        return new Table("Discounts", ["Source", "Orders", "Discount"], rows, new() { ["Total discounts"] = lines.Sum(l => l.Discount) }, "bar");
    }

    private async Task<Table> RefundsVoids(DateTime f, DateTime t, Guid? branchId)
    {
        var users = await db.AppUsers.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName);
        var returns = await db.SaleReturns.AsNoTracking().Where(r => r.CreatedAt >= f && r.CreatedAt < t && (branchId == null || r.BranchId == branchId)).ToListAsync();
        var voids = await db.Orders.AsNoTracking().Where(o => o.Status == "voided" && o.CreatedAt >= f && o.CreatedAt < t && (branchId == null || o.BranchId == branchId)).ToListAsync();
        var voidItems = await (from i in db.OrderItems.AsNoTracking() join o in db.Orders on i.OrderId equals o.Id
                               where i.IsVoid && o.Status != "voided" && o.CreatedAt >= f && o.CreatedAt < t select new { o.OrderNumber, o.UserId, i.Name, i.LineTotal, i.VoidReason, o.CreatedAt }).ToListAsync();
        var rows = returns.Select(r => new object?[] { r.CreatedAt.ToLocalTime(), "Refund", r.ReturnNo, r.UserId is { } u ? users.GetValueOrDefault(u) : null, r.Reason, r.RefundMethod, r.Total })
            .Concat(voids.Select(o => new object?[] { o.CreatedAt.ToLocalTime(), "Void order", o.OrderNumber, o.UserId is { } u ? users.GetValueOrDefault(u) : null, o.VoidReason, "", o.Total }))
            .Concat(voidItems.Select(v => new object?[] { v.CreatedAt.ToLocalTime(), "Void item", v.OrderNumber, v.UserId is { } u ? users.GetValueOrDefault(u) : null, $"{v.Name}: {v.VoidReason}", "", v.LineTotal }))
            .OrderByDescending(r => (DateTime)r[0]!).ToList();
        return new Table("Refunds & voids", ["Date", "Type", "Reference", "User", "Reason", "Method", "Amount"], rows,
            new() { ["Refunds"] = returns.Sum(r => r.Total), ["Voids"] = voids.Sum(v => v.Total) + voidItems.Sum(v => v.LineTotal) });
    }

    private async Task<Table> CashVariance(DateTime f, DateTime t, Guid? branchId)
    {
        var users = await db.AppUsers.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName);
        var registers = await db.Registers.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name);
        var shifts = await db.Shifts.AsNoTracking().Where(s => s.OpenedAt >= f && s.OpenedAt < t && (branchId == null || s.BranchId == branchId)).OrderByDescending(s => s.OpenedAt).ToListAsync();
        return new Table("Cash variance by shift", ["Opened", "Closed", "Cashier", "Register", "Opening", "Cash sales", "Expected", "Counted", "Variance", "Status"],
            shifts.Select(s => new object?[] { s.OpenedAt.ToLocalTime(), s.ClosedAt?.ToLocalTime(), users.GetValueOrDefault(s.UserId), s.RegisterId is { } r ? registers.GetValueOrDefault(r) : null,
                s.OpeningBalance, s.CashSales, s.ExpectedCash, s.CountedCash, s.Variance, s.Status }).ToList(),
            new() { ["Net variance"] = shifts.Sum(s => s.Variance ?? 0) });
    }

    // ---------------- Margins & stock ----------------
    private async Task<Table> Margins(DateTime f, DateTime t, Guid? branchId)
    {
        var lines = await Lines(f, t, branchId);
        var rows = lines.GroupBy(l => new { l.Name, l.Category }).Select(g =>
        {
            var net = g.Sum(x => x.Net); var cost = g.Sum(x => x.Cost * x.Qty);
            return new object?[] { g.Key.Name, g.Key.Category, g.Sum(x => x.Qty), Math.Round(net, 2), Math.Round(cost, 2), Math.Round(net - cost, 2), net > 0 ? Math.Round((net - cost) / net * 100, 1) : 0 };
        }).OrderByDescending(r => (decimal)r[5]!).ToList();
        var totalNet = lines.Sum(l => l.Net); var totalCost = lines.Sum(l => l.Cost * l.Qty);
        return new Table("Product margins", ["Product", "Category", "Qty", "Net sales", "Cost", "Gross profit", "Margin %"], rows,
            new() { ["Net sales"] = totalNet, ["Cost"] = Math.Round(totalCost, 2), ["Margin %"] = totalNet > 0 ? Math.Round((totalNet - totalCost) / totalNet * 100, 1) : 0 });
    }

    private async Task<Table> StockMovement(DateTime f, DateTime t, Guid? branchId)
    {
        var rows = await (from m in db.StockMovements.AsNoTracking() join p in db.Products on m.ProductId equals p.Id
                          where m.CreatedAt >= f && m.CreatedAt < t && (branchId == null || m.BranchId == branchId)
                          group m by new { p.Name, m.MovementType } into g
                          select new { g.Key.Name, g.Key.MovementType, Qty = g.Sum(x => x.Quantity), Value = g.Sum(x => x.Quantity * x.UnitCost) }).ToListAsync();
        var pivot = rows.GroupBy(r => r.Name).Select(g =>
        {
            decimal Q(params string[] types) => g.Where(x => types.Contains(x.MovementType)).Sum(x => x.Qty);
            return new object?[] { g.Key, Q("purchase"), Q("production"), Q("sale"), Q("return"), Q("waste"), Q("consumption"), Q("adjustment", "count"), Q("transfer_in", "transfer_out"), g.Sum(x => x.Qty), Math.Round(g.Sum(x => x.Value), 2) };
        }).OrderBy(r => r[0]).ToList();
        return new Table("Stock movement", ["Product", "Purchased", "Produced", "Sold", "Returned", "Wasted", "Consumed", "Adjusted", "Transferred", "Net change", "Net value"], pivot);
    }

    private async Task<Table> Expiry(Guid? branchId)
    {
        var rows = await (from b in db.StockBatches.AsNoTracking() join p in db.Products on b.ProductId equals p.Id
                          where b.Quantity > 0 && b.ExpiryDate != null && (branchId == null || b.BranchId == branchId)
                          orderby b.ExpiryDate select new { p.Name, b.BatchNo, b.LotNo, b.ExpiryDate, b.Quantity, b.Cost }).ToListAsync();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        return new Table("Batch expiry", ["Product", "Batch", "Lot", "Expiry", "Days left", "Qty", "Value"],
            rows.Select(r => new object?[] { r.Name, r.BatchNo, r.LotNo, r.ExpiryDate, r.ExpiryDate!.Value.DayNumber - today.DayNumber, r.Quantity, Math.Round(r.Quantity * r.Cost, 2) }).ToList());
    }

    private async Task<Table> Waste(DateTime f, DateTime t, Guid? branchId)
    {
        var rows = await (from w in db.WasteRecords.AsNoTracking() join p in db.Products on w.ProductId equals p.Id
                          where w.CreatedAt >= f && w.CreatedAt < t && (branchId == null || w.BranchId == branchId)
                          group w by new { p.Name, w.WasteType } into g
                          select new { g.Key.Name, g.Key.WasteType, Qty = g.Sum(x => x.Quantity), Cost = g.Sum(x => x.TotalCost) }).ToListAsync();
        return new Table("Waste, spoilage & samples", ["Product", "Type", "Qty", "Cost"], rows.OrderByDescending(r => r.Cost).Select(r => new object?[] { r.Name, r.WasteType, r.Qty, r.Cost }).ToList(),
            new() { ["Total waste cost"] = rows.Sum(r => r.Cost) }, "bar");
    }

    private async Task<Table> Shrinkage(DateTime f, DateTime t, Guid? branchId)
    {
        var rows = await (from m in db.StockMovements.AsNoTracking() join p in db.Products on m.ProductId equals p.Id
                          where m.MovementType == "count" && m.CreatedAt >= f && m.CreatedAt < t && (branchId == null || m.BranchId == branchId)
                          group m by p.Name into g select new { Name = g.Key, Qty = g.Sum(x => x.Quantity), Value = g.Sum(x => x.Quantity * x.UnitCost) }).ToListAsync();
        return new Table("Shrinkage (stock count variances)", ["Product", "Variance qty", "Variance value"], rows.OrderBy(r => r.Value).Select(r => new object?[] { r.Name, r.Qty, Math.Round(r.Value, 2) }).ToList(),
            new() { ["Net shrinkage value"] = Math.Round(rows.Sum(r => r.Value), 2) });
    }

    // ---------------- Suppliers & customers ----------------
    private async Task<Table> SupplierPurchases(DateTime f, DateTime t)
    {
        var receipts = await (from g in db.GoodsReceipts.AsNoTracking() join s in db.Suppliers on g.SupplierId equals s.Id
                              where g.CreatedAt >= f && g.CreatedAt < t group g by new { s.Name, s.Balance } into gr
                              select new { gr.Key.Name, gr.Key.Balance, Deliveries = gr.Count(), Total = gr.Sum(x => x.Total) }).ToListAsync();
        var returns = await (from r in db.PurchaseReturns.AsNoTracking() join s in db.Suppliers on r.SupplierId equals s.Id
                             where r.CreatedAt >= f && r.CreatedAt < t group r by s.Name into g select new { Name = g.Key, Total = g.Sum(x => x.Total) }).ToListAsync();
        return new Table("Supplier purchases", ["Supplier", "Deliveries", "Purchased", "Returned", "Balance owed"],
            receipts.Select(r => new object?[] { r.Name, r.Deliveries, r.Total, returns.FirstOrDefault(x => x.Name == r.Name)?.Total ?? 0, r.Balance }).ToList(),
            new() { ["Total purchases"] = receipts.Sum(r => r.Total) });
    }

    private async Task<Table> CustomerBalances()
    {
        var rows = await db.Customers.AsNoTracking().Where(c => c.AccountBalance != 0 || c.StoreCredit != 0 || c.LoyaltyPoints > 0)
            .OrderByDescending(c => c.AccountBalance).ToListAsync();
        return new Table("Customer balances", ["Customer", "Phone", "Account owed", "Credit limit", "Store credit", "Loyalty points"],
            rows.Select(c => new object?[] { c.Name, c.Phone, c.AccountBalance, c.CreditLimit, c.StoreCredit, c.LoyaltyPoints }).ToList(),
            new() { ["Total receivable"] = rows.Sum(c => c.AccountBalance), ["Store credit liability"] = rows.Sum(c => c.StoreCredit) });
    }

    private async Task<Table> CreditSales(DateTime f, DateTime t)
    {
        var rows = await (from l in db.CustomerLedgerEntries.AsNoTracking() join c in db.Customers on l.CustomerId equals c.Id
                          where l.CreatedAt >= f && l.CreatedAt < t orderby l.CreatedAt descending
                          select new { l.CreatedAt, c.Name, l.EntryType, l.Amount, l.BalanceAfter, l.Reference }).ToListAsync();
        return new Table("Credit sales & account payments", ["Date", "Customer", "Type", "Amount", "Balance after", "Reference"],
            rows.Select(r => new object?[] { r.CreatedAt.ToLocalTime(), r.Name, r.EntryType, r.Amount, r.BalanceAfter, r.Reference }).ToList(),
            new() { ["Charged"] = rows.Where(r => r.EntryType == "charge").Sum(r => r.Amount), ["Paid"] = -rows.Where(r => r.EntryType == "payment").Sum(r => r.Amount) });
    }

    // ---------------- Bakery ----------------
    private async Task<Table> Production(DateTime f, DateTime t)
    {
        var fd = DateOnly.FromDateTime(f); var td = DateOnly.FromDateTime(t);
        var rows = await (from i in db.ProductionItems.AsNoTracking() join pl in db.ProductionPlans on i.PlanId equals pl.Id join p in db.Products on i.ProductId equals p.Id
                          where pl.PlanDate >= fd && pl.PlanDate < td group i by p.Name into g
                          select new { Name = g.Key, Planned = g.Sum(x => x.PlannedQty), Produced = g.Sum(x => x.ProducedQty) }).ToListAsync();
        var waste = await (from w in db.WasteRecords.AsNoTracking() join p in db.Products on w.ProductId equals p.Id
                           where w.CreatedAt >= f && w.CreatedAt < t group w by p.Name into g select new { Name = g.Key, Qty = g.Sum(x => x.Quantity) }).ToListAsync();
        var sold = (await Lines(f, t, null)).GroupBy(l => l.Name).ToDictionary(g => g.Key, g => g.Sum(x => x.Qty));
        return new Table("Production vs sales", ["Product", "Planned", "Produced", "Sold", "Wasted", "Sell-through %"],
            rows.Select(r =>
            {
                var s = sold.GetValueOrDefault(r.Name);
                return new object?[] { r.Name, r.Planned, r.Produced, s, waste.FirstOrDefault(w => w.Name == r.Name)?.Qty ?? 0, r.Produced > 0 ? Math.Round(s / r.Produced * 100, 1) : 0 };
            }).ToList(), null, "bar");
    }

    private async Task<Table> Preorders(DateTime f, DateTime t)
    {
        var rows = await db.AdvanceOrders.AsNoTracking().Where(a => a.DueAt >= f && a.DueAt < t).OrderBy(a => a.DueAt).ToListAsync();
        return new Table("Advance orders", ["Due", "Order", "Customer", "Kind", "Fulfilment", "Total", "Deposit", "Balance", "Status"],
            rows.Select(a => new object?[] { a.DueAt.ToLocalTime(), a.OrderNo, a.CustomerName, a.OrderKind, a.Fulfillment, a.Total, a.Deposit, a.BalanceDue, a.Status }).ToList(),
            new() { ["Orders"] = rows.Count, ["Value"] = rows.Sum(a => a.Total), ["Deposits held"] = rows.Where(a => a.Status != "completed").Sum(a => a.Deposit) });
    }

    // ---------------- Restaurant ----------------
    private async Task<Table> Tables(DateTime f, DateTime t, Guid? branchId)
    {
        var tables = await db.DiningTables.AsNoTracking().ToDictionaryAsync(x => x.Id, x => x.Name);
        var orders = await Sales(f, t, branchId).Where(o => o.TableId != null).ToListAsync();
        var rows = orders.GroupBy(o => o.TableId!.Value).Select(g => new object?[]
        {
            tables.GetValueOrDefault(g.Key, "?"), g.Count(), g.Sum(o => o.Guests), Math.Round(g.Sum(o => o.Total), 2),
            Math.Round(g.Average(o => o.Total), 2), Math.Round(g.Where(o => o.CompletedAt != null).Select(o => (o.CompletedAt!.Value - o.CreatedAt).TotalMinutes).DefaultIfEmpty(0).Average(), 0),
        }).OrderByDescending(r => (decimal)r[3]!).ToList();
        return new Table("Table performance", ["Table", "Checks", "Covers", "Sales", "Avg check", "Avg minutes seated"], rows, null, "bar");
    }

    private async Task<Table> KitchenTimes(DateTime f, DateTime t, Guid? branchId)
    {
        var stations = await db.KitchenStations.AsNoTracking().ToDictionaryAsync(s => s.Id, s => s.Name);
        var lines = (await Lines(f, t, branchId)).Where(l => l.FiredAt != null && l.ReadyAt != null).ToList();
        var rows = lines.GroupBy(l => l.StationId).Select(g => new object?[]
        {
            g.Key is { } s ? stations.GetValueOrDefault(s, "?") : "No station", g.Count(),
            Math.Round(g.Average(x => (x.ReadyAt!.Value - x.FiredAt!.Value).TotalMinutes), 1), Math.Round(g.Max(x => (x.ReadyAt!.Value - x.FiredAt!.Value).TotalMinutes), 1),
        }).ToList();
        return new Table("Kitchen ticket times", ["Station", "Items", "Avg minutes", "Max minutes"], rows, null, "bar");
    }

    /// <summary>Menu engineering: popularity vs contribution margin → Star / Plowhorse / Puzzle / Dog.</summary>
    private async Task<Table> MenuEngineering(DateTime f, DateTime t, Guid? branchId)
    {
        var lines = (await Lines(f, t, branchId)).Where(l => l.ProductId != null).ToList();
        var groups = lines.GroupBy(l => l.Name).Select(g => new { Name = g.Key, Qty = g.Sum(x => x.Qty), Margin = g.Sum(x => x.Qty) == 0 ? 0 : g.Sum(x => x.Net - x.Cost * x.Qty) / g.Sum(x => x.Qty), Profit = g.Sum(x => x.Net - x.Cost * x.Qty) }).ToList();
        if (groups.Count == 0) return new Table("Menu engineering", ["Item", "Sold", "Unit margin", "Total profit", "Class"], []);
        var popThreshold = groups.Sum(g => g.Qty) / groups.Count * 0.7m;
        var avgMargin = groups.Sum(g => g.Profit) / Math.Max(1, groups.Sum(g => g.Qty));
        return new Table("Menu engineering", ["Item", "Sold", "Unit margin", "Total profit", "Class"],
            groups.OrderByDescending(g => g.Profit).Select(g => new object?[]
            {
                g.Name, g.Qty, Math.Round(g.Margin, 2), Math.Round(g.Profit, 2),
                g.Qty >= popThreshold ? (g.Margin >= avgMargin ? "Star" : "Plowhorse") : (g.Margin >= avgMargin ? "Puzzle" : "Dog"),
            }).ToList());
    }

    private async Task<Table> FoodCost(DateTime f, DateTime t, Guid? branchId)
    {
        var lines = await Lines(f, t, branchId);
        var rows = lines.GroupBy(l => l.Category).Select(g =>
        {
            var net = g.Sum(x => x.Net); var cost = g.Sum(x => x.Cost * x.Qty);
            return new object?[] { g.Key, Math.Round(net, 2), Math.Round(cost, 2), net > 0 ? Math.Round(cost / net * 100, 1) : 0 };
        }).ToList();
        var waste = await db.WasteRecords.Where(w => w.CreatedAt >= f && w.CreatedAt < t).SumAsync(w => (decimal?)w.TotalCost) ?? 0;
        var totalNet = lines.Sum(l => l.Net); var totalCost = lines.Sum(l => l.Cost * l.Qty);
        return new Table("Food cost %", ["Category", "Net sales", "Theoretical cost", "Food cost %"], rows,
            new() { ["Theoretical food cost %"] = totalNet > 0 ? Math.Round(totalCost / totalNet * 100, 1) : 0, ["Waste cost"] = waste, ["Actual food cost %"] = totalNet > 0 ? Math.Round((totalCost + waste) / totalNet * 100, 1) : 0 });
    }

    // ---------------- Supermarket ----------------
    private async Task<Table> Basket(DateTime f, DateTime t, Guid? branchId)
    {
        var lines = await Lines(f, t, branchId);
        var baskets = lines.GroupBy(l => l.OrderId).Select(g => g.Select(x => x.Name).Distinct().OrderBy(x => x).ToList()).ToList();
        var pairs = baskets.SelectMany(b => b.SelectMany((a, i) => b.Skip(i + 1).Select(c => $"{a} + {c}")))
            .GroupBy(x => x).Select(g => new object?[] { g.Key, g.Count(), baskets.Count > 0 ? Math.Round(g.Count() * 100m / baskets.Count, 1) : 0 })
            .OrderByDescending(r => (int)r[1]!).Take(25).ToList();
        var orders = await Sales(f, t, branchId).ToListAsync();
        return new Table("Basket analysis – items bought together", ["Pair", "Baskets", "% of baskets"], pairs,
            new() { ["Baskets"] = baskets.Count, ["Avg basket value"] = orders.Count > 0 ? Math.Round(orders.Average(o => o.Total), 2) : 0, ["Avg items per basket"] = baskets.Count > 0 ? Math.Round(lines.Sum(l => l.Qty) / baskets.Count, 1) : 0 });
    }

    private async Task<Table> ProductMovement(DateTime f, DateTime t, Guid? branchId)
    {
        var lines = await Lines(f, t, branchId);
        var days = Math.Max(1, (t - f).Days);
        var stock = await db.StockLevels.AsNoTracking().GroupBy(s => s.ProductId).Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) }).ToDictionaryAsync(x => x.Key, x => x.Qty);
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && p.ProductType != "ingredient").ToListAsync();
        var sold = lines.Where(l => l.ProductId != null).GroupBy(l => l.ProductId!.Value).ToDictionary(g => g.Key, g => g.Sum(x => x.Qty));
        var rows = products.Select(p =>
        {
            var s = sold.GetValueOrDefault(p.Id); var perDay = s / days; var onHand = stock.GetValueOrDefault(p.Id);
            return new object?[] { p.Name, s, Math.Round(perDay, 2), onHand, perDay > 0 ? Math.Round(onHand / perDay, 1) : null, s == 0 ? "No movement" : perDay >= 5 ? "Fast" : perDay >= 1 ? "Medium" : "Slow" };
        }).OrderByDescending(r => (decimal)r[1]!).ToList();
        return new Table("Product movement", ["Product", "Sold", "Per day", "On hand", "Days of cover", "Velocity"], rows);
    }

    private async Task<Table> Promotions(DateTime f, DateTime t, Guid? branchId)
    {
        var promos = await db.Promotions.AsNoTracking().ToDictionaryAsync(p => p.Id, p => p.Name);
        var rows = await (from i in db.OrderItems.AsNoTracking() join o in db.Orders on i.OrderId equals o.Id
                          where i.PromotionId != null && SoldStatuses.Contains(o.Status) && o.CreatedAt >= f && o.CreatedAt < t && (branchId == null || o.BranchId == branchId)
                          group i by i.PromotionId into g
                          select new { Id = g.Key, Orders = g.Select(x => x.OrderId).Distinct().Count(), Qty = g.Sum(x => x.Quantity), Sales = g.Sum(x => x.LineTotal - x.Discount), Discount = g.Sum(x => x.Discount) }).ToListAsync();
        return new Table("Promotion performance", ["Promotion", "Orders", "Units", "Net sales", "Discount given"],
            rows.Select(r => new object?[] { promos.GetValueOrDefault(r.Id!.Value, "?"), r.Orders, r.Qty, Math.Round(r.Sales, 2), Math.Round(r.Discount, 2) }).ToList(), null, "bar");
    }

    private async Task<Table> Cashiers(DateTime f, DateTime t, Guid? branchId)
    {
        var users = await db.AppUsers.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName);
        var orders = await db.Orders.AsNoTracking().Where(o => o.CreatedAt >= f && o.CreatedAt < t && (branchId == null || o.BranchId == branchId)).ToListAsync();
        var lines = await Lines(f, t, branchId);
        var returns = await db.SaleReturns.AsNoTracking().Where(r => r.CreatedAt >= f && r.CreatedAt < t).ToListAsync();
        var shifts = await db.Shifts.AsNoTracking().Where(s => s.OpenedAt >= f && s.OpenedAt < t).ToListAsync();
        var rows = orders.Where(o => o.UserId != null).GroupBy(o => o.UserId!.Value).Select(g =>
        {
            var sold = g.Where(o => SoldStatuses.Contains(o.Status)).ToList();
            var items = lines.Where(l => l.UserId == g.Key).Sum(l => l.Qty);
            var hours = shifts.Where(s => s.UserId == g.Key).Sum(s => ((s.ClosedAt ?? DateTime.UtcNow) - s.OpenedAt).TotalHours);
            return new object?[]
            {
                users.GetValueOrDefault(g.Key, "?"), sold.Count, Math.Round(sold.Sum(o => o.Total), 2), sold.Count > 0 ? Math.Round(sold.Average(o => o.Total), 2) : 0, items,
                hours > 0 ? Math.Round(items / (decimal)(hours * 60), 2) : null, g.Count(o => o.Status == "voided"), returns.Count(r => r.UserId == g.Key),
                Math.Round(shifts.Where(s => s.UserId == g.Key).Sum(s => s.Variance ?? 0), 2),
            };
        }).OrderByDescending(r => (decimal)r[2]!).ToList();
        return new Table("Cashier performance", ["Cashier", "Sales", "Revenue", "Avg sale", "Items scanned", "Items / min", "Voids", "Refunds", "Cash variance"], rows, null, "bar");
    }

    private async Task<Table> Lanes(DateTime f, DateTime t, Guid? branchId)
    {
        var registers = await db.Registers.AsNoTracking().ToDictionaryAsync(r => r.Id, r => r.Name);
        var orders = await Sales(f, t, branchId).ToListAsync();
        var lines = await Lines(f, t, branchId);
        var rows = orders.GroupBy(o => o.RegisterId).Select(g => new object?[]
        {
            g.Key is { } r ? registers.GetValueOrDefault(r, "?") : "Unassigned", g.Count(), Math.Round(g.Sum(o => o.Total), 2),
            lines.Where(l => l.RegisterId == g.Key).Sum(l => l.Qty), g.Count() > 0 ? Math.Round(g.Average(o => o.Total), 2) : 0,
            g.GroupBy(o => o.CreatedAt.ToLocalTime().Hour).OrderByDescending(h => h.Count()).Select(h => $"{h.Key:00}:00").FirstOrDefault(),
        }).ToList();
        return new Table("Checkout lane performance", ["Lane", "Transactions", "Revenue", "Items", "Avg basket", "Busiest hour"], rows, null, "bar");
    }

    /// <summary>Daily journal summary for import into QuickBooks / Xero / any GL.</summary>
    private async Task<Table> AccountingExport(DateTime f, DateTime t, Guid? branchId)
    {
        var orders = await Sales(f, t, branchId).ToListAsync();
        var payments = await (from p in db.Payments.AsNoTracking() join o in db.Orders on p.OrderId equals o.Id
                              where p.CreatedAt >= f && p.CreatedAt < t && (branchId == null || o.BranchId == branchId) select p).ToListAsync();
        var cogs = (await Lines(f, t, branchId)).GroupBy(l => l.CreatedAt.ToLocalTime().Date).ToDictionary(g => g.Key, g => g.Sum(x => x.Cost * x.Qty));
        var rows = new List<object?[]>();
        foreach (var day in orders.GroupBy(o => o.CreatedAt.ToLocalTime().Date).OrderBy(g => g.Key))
        {
            var d = day.Key.ToString("yyyy-MM-dd");
            var netSales = day.Sum(o => o.Subtotal - o.DiscountTotal);
            rows.Add([d, "4000 Sales", null, Math.Round(netSales, 2), "Net sales"]);
            rows.Add([d, "2200 Sales tax payable", null, day.Sum(o => o.TaxTotal), "Tax collected"]);
            rows.Add([d, "4100 Service charges & tips", null, day.Sum(o => o.ServiceCharge + o.Tip), "Service charges / tips"]);
            foreach (var pm in payments.Where(p => p.CreatedAt.ToLocalTime().Date == day.Key).GroupBy(p => p.Method))
                rows.Add([d, pm.Key switch { "cash" => "1000 Cash on hand", "card" => "1010 Card clearing", "account" => "1200 Accounts receivable", "gift_card" or "store_credit" or "credit_note" => "2300 Customer credits", _ => $"1090 {pm.Key} clearing" }, pm.Sum(p => p.Amount), null, $"{pm.Key} receipts"]);
            var c = Math.Round(cogs.GetValueOrDefault(day.Key), 2);
            rows.Add([d, "5000 Cost of goods sold", c, null, "COGS"]);
            rows.Add([d, "1300 Inventory", null, c, "Inventory relief"]);
        }
        return new Table("Accounting journal export", ["Date", "Account", "Debit", "Credit", "Memo"], rows);
    }
}
