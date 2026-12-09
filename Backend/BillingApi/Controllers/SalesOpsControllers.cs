using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Controllers;

// =====================================================================
// Returns, refunds, exchanges, credit notes
// =====================================================================
[ApiController]
[Route("api/returns")]
[Authorize]
public class ReturnsController(AppDbContext db, StockService stock, ApprovalService approvals, SettingsService settings, ActivityLogger log) : ControllerBase
{
    public record ReturnLine(Guid OrderItemId, decimal Quantity);
    public record ReturnRequest(Guid OriginalOrderId, List<ReturnLine> Items, string Reason, string RefundMethod, bool Restock = true, string ReturnType = "refund", string? Reference = null);

    /// <summary>
    /// Refund or exchange items from a receipt. Refund methods: cash, card, wallet, store_credit, credit_note, gift_card, account.
    /// For an exchange use credit_note and then pay the new sale with that credit note.
    /// </summary>
    [HttpPost]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Create(ReturnRequest req)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var order = await db.Orders.FindAsync(req.OriginalOrderId) ?? throw new ApiException(404, "Original receipt not found");
        if (order.Status is not ("completed" or "partially_refunded")) throw new ApiException(409, "Only completed sales can be returned");
        if (await settings.GetBoolAsync("approvals", "refundRequiresApproval", true))
            await approvals.RequireAsync(Permissions.PosRefund, "refund", order.OrderNumber);

        var items = await db.OrderItems.Where(i => i.OrderId == order.Id).ToListAsync();
        var ret = new SaleReturn
        {
            ReturnNo = Numbering.Next("RET"), OriginalOrderId = order.Id, BranchId = order.BranchId, UserId = User.UserId(),
            CustomerId = order.CustomerId, ReturnType = req.ReturnType, Reason = req.Reason, RefundMethod = req.RefundMethod, Restock = req.Restock,
        };
        db.SaleReturns.Add(ret);

        foreach (var line in req.Items.Where(l => l.Quantity > 0))
        {
            var item = items.FirstOrDefault(i => i.Id == line.OrderItemId) ?? throw new ApiException(404, "Item not on receipt");
            var available = item.Quantity - item.ReturnedQty;
            if (line.Quantity > available) throw new ApiException(400, $"Only {available:0.###} of {item.Name} can be returned");
            var netPerUnit = (item.LineTotal - item.Discount + (item.TaxRate > 0 && !await IsInclusive(item.TaxRate) ? item.TaxAmount : 0)) / item.Quantity;
            var amount = Numbering.Money(netPerUnit * line.Quantity);
            item.ReturnedQty += line.Quantity;
            ret.Total += amount;
            db.SaleReturnItems.Add(new SaleReturnItem
            {
                ReturnId = ret.Id, OrderItemId = item.Id, ProductId = item.ProductId, Name = item.Name,
                Quantity = line.Quantity, UnitPrice = item.UnitPrice, Amount = amount,
            });
            if (req.Restock && item.ProductId is { } pid)
            {
                var product = await db.Products.FindAsync(pid);
                if (product is not null && product.ProductType != "made_to_order")
                    await stock.ChangeAsync(product, order.BranchId, line.Quantity, "return", ret.ReturnNo, User.UserId(), req.Reason, item.Cost);
            }
        }
        if (ret.Total <= 0) throw new ApiException(400, "Nothing to return");

        Customer? customer = order.CustomerId is { } cid ? await db.Customers.FindAsync(cid) : null;
        object? issued = null;
        switch (req.RefundMethod)
        {
            case "credit_note":
            {
                var note = new CreditNote { CreditNoteNo = Numbering.Next("CN"), CustomerId = order.CustomerId, ReturnId = ret.Id, Amount = ret.Total, Balance = ret.Total };
                db.CreditNotes.Add(note);
                issued = note;
                break;
            }
            case "store_credit":
                if (customer is null) throw new ApiException(400, "Store credit needs a customer on the original sale");
                customer.StoreCredit += ret.Total;
                break;
            case "gift_card":
            {
                var card = new GiftCard { Code = $"GC-{Random.Shared.Next(1000, 9999)}-{Random.Shared.Next(1000, 9999)}", InitialBalance = ret.Total, Balance = ret.Total, CustomerId = order.CustomerId };
                db.GiftCards.Add(card);
                issued = card;
                break;
            }
            case "account":
                if (customer is null) throw new ApiException(400, "Account refund needs a customer");
                customer.AccountBalance -= ret.Total;
                db.CustomerLedgerEntries.Add(new CustomerLedgerEntry { CustomerId = customer.Id, EntryType = "credit", Amount = -ret.Total, BalanceAfter = customer.AccountBalance, Reference = ret.ReturnNo });
                break;
            case "cash":
            {
                var uid = User.UserId();
                var shift = await db.Shifts.FirstOrDefaultAsync(s => s.UserId == uid && s.Status == "open");
                if (shift is not null)
                {
                    db.CashMovements.Add(new CashMovement { ShiftId = shift.Id, MovementType = "refund", Amount = ret.Total, Reason = ret.ReturnNo, UserId = uid });
                    shift.CashSales -= ret.Total;
                }
                break;
            }
        }

        // Negative payment record keeps payment reports accurate
        db.Payments.Add(new Payment { OrderId = order.Id, Method = req.RefundMethod, Amount = -ret.Total, Reference = req.Reference ?? ret.ReturnNo, Status = "refunded" });

        // Claw back loyalty proportionally
        if (customer is not null && order.LoyaltyEarned > 0 && order.Total > 0)
            customer.LoyaltyPoints = Math.Max(0, customer.LoyaltyPoints - (int)Math.Floor(order.LoyaltyEarned * ret.Total / order.Total));

        order.Status = items.All(i => i.IsVoid || i.ReturnedQty >= i.Quantity) ? "refunded" : "partially_refunded";
        log.Log("sale.return", "sale_return", ret.Id, new { ret.ReturnNo, order.OrderNumber, ret.Total, req.RefundMethod });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { saleReturn = ret, issued });
    }

    private async Task<bool> IsInclusive(decimal rate) => await db.TaxRates.AnyAsync(t => t.Rate == rate && t.IsInclusive);

    [HttpGet("credit-notes/{number}")]
    public async Task<IActionResult> CreditNote(string number) =>
        await db.CreditNotes.FirstOrDefaultAsync(c => c.CreditNoteNo == number) is { } n ? Ok(n) : NotFound(new { error = "Credit note not found" });
}

// =====================================================================
// Cashier shifts & cash drawer
// =====================================================================
[ApiController]
[Route("api/cash")]
[Authorize]
public class CashController(AppDbContext db, ApprovalService approvals, ActivityLogger log) : ControllerBase
{
    public record OpenRequest(Guid? RegisterId, decimal OpeningBalance, Guid? BranchId);
    public record MovementRequest(string MovementType, decimal Amount, string? Reason);
    public record CloseRequest(decimal CountedCash, string? Notes);

    [HttpGet("current")]
    public async Task<IActionResult> Current()
    {
        var uid = User.UserId();
        var shift = await db.Shifts.Where(s => s.UserId == uid && s.Status == "open").OrderByDescending(s => s.OpenedAt).FirstOrDefaultAsync();
        return Ok(shift);
    }

    [HttpPost("open")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Open(OpenRequest req)
    {
        var uid = User.UserId()!.Value;
        if (await db.Shifts.AnyAsync(s => s.UserId == uid && s.Status == "open")) throw new ApiException(409, "You already have an open shift");
        Guid branch;
        if (req.RegisterId is { } rid)
        {
            if (await db.Shifts.AnyAsync(s => s.RegisterId == rid && s.Status == "open")) throw new ApiException(409, "That register already has an open shift");
            branch = (await db.Registers.FindAsync(rid))?.BranchId ?? throw new ApiException(404, "Register not found");
        }
        else branch = req.BranchId ?? User.BranchId() ?? await db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync();

        var shift = new Shift { BranchId = branch, RegisterId = req.RegisterId, UserId = uid, OpeningBalance = req.OpeningBalance, ExpectedCash = req.OpeningBalance };
        db.Shifts.Add(shift);
        log.Log("shift.open", "shift", shift.Id, new { req.OpeningBalance });
        await db.SaveChangesAsync();
        return Ok(shift);
    }

    /// <summary>Cash drop (to safe), payout (petty cash) or pay-in.</summary>
    [HttpPost("{shiftId:guid}/movements")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Movement(Guid shiftId, MovementRequest req)
    {
        var shift = await db.Shifts.FindAsync(shiftId) ?? throw new ApiException(404, "Shift not found");
        if (shift.Status != "open") throw new ApiException(409, "Shift is closed");
        if (req.MovementType == "payout") await approvals.RequireAsync(Permissions.ShiftsManage, "cash_payout", shift.Id.ToString());
        var m = new CashMovement { ShiftId = shiftId, MovementType = req.MovementType, Amount = req.Amount, Reason = req.Reason, UserId = User.UserId() };
        db.CashMovements.Add(m);
        log.Log($"cash.{req.MovementType}", "shift", shiftId, new { req.Amount, req.Reason });
        await db.SaveChangesAsync();
        return Ok(m);
    }

    [HttpGet("{shiftId:guid}/report")]
    public async Task<IActionResult> Report(Guid shiftId) => Ok(await BuildReport(shiftId));

    /// <summary>Close (Z report): compares counted cash with expected and records the variance.</summary>
    [HttpPost("{shiftId:guid}/close")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Close(Guid shiftId, CloseRequest req)
    {
        var shift = await db.Shifts.FindAsync(shiftId) ?? throw new ApiException(404, "Shift not found");
        if (shift.Status != "open") throw new ApiException(409, "Shift already closed");
        if (shift.UserId != User.UserId()) await approvals.RequireAsync(Permissions.ShiftsManage, "close_other_shift", shiftId.ToString());
        var report = await BuildReport(shiftId);
        shift.ExpectedCash = report.ExpectedCash;
        shift.CountedCash = req.CountedCash;
        shift.Variance = req.CountedCash - report.ExpectedCash;
        shift.ClosedAt = DateTime.UtcNow;
        shift.Status = "closed";
        shift.Notes = req.Notes;
        log.Log("shift.close", "shift", shift.Id, new { report.ExpectedCash, req.CountedCash, shift.Variance });
        await db.SaveChangesAsync();
        return Ok(await BuildReport(shiftId));
    }

    public record ShiftReport(Shift Shift, decimal ExpectedCash, object PaymentsByMethod, object Movements, int OrderCount, decimal GrossSales,
        decimal Discounts, decimal Taxes, decimal Tips, decimal Refunds, int Voids);

    private async Task<ShiftReport> BuildReport(Guid shiftId)
    {
        var shift = await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.Id == shiftId) ?? throw new ApiException(404, "Shift not found");
        var payments = await db.Payments.AsNoTracking().Where(p => p.ShiftId == shiftId).ToListAsync();
        var movements = await db.CashMovements.AsNoTracking().Where(m => m.ShiftId == shiftId).OrderBy(m => m.CreatedAt).ToListAsync();
        var orders = await db.Orders.AsNoTracking().Where(o => o.ShiftId == shiftId).ToListAsync();
        var completed = orders.Where(o => o.Status is "completed" or "partially_refunded" or "refunded").ToList();
        var cashIn = payments.Where(p => p.Method == "cash" && p.Status == "captured").Sum(p => p.Amount);
        var expected = shift.OpeningBalance + cashIn
                       + movements.Where(m => m.MovementType == "pay_in").Sum(m => m.Amount)
                       - movements.Where(m => m.MovementType is "drop" or "payout" or "refund").Sum(m => m.Amount);
        return new ShiftReport(shift, expected,
            payments.Where(p => p.Status == "captured").GroupBy(p => p.Method).Select(g => new { method = g.Key, amount = g.Sum(x => x.Amount), count = g.Count() }).ToList(),
            movements, completed.Count, completed.Sum(o => o.Subtotal), completed.Sum(o => o.DiscountTotal), completed.Sum(o => o.TaxTotal),
            completed.Sum(o => o.Tip), movements.Where(m => m.MovementType == "refund").Sum(m => m.Amount), orders.Count(o => o.Status == "voided"));
    }
}

// =====================================================================
// Customers: accounts, loyalty, gift cards, coupons, notifications
// =====================================================================
[ApiController]
[Route("api/customer-accounts")]
[Authorize]
public class CustomerAccountsController(AppDbContext db, ActivityLogger log, ApprovalService approvals) : ControllerBase
{
    [HttpGet("lookup")]
    public async Task<IActionResult> Lookup([FromQuery] string q)
    {
        q = q.Trim();
        var list = await db.Customers.AsNoTracking()
            .Where(c => c.IsActive && (EF.Functions.ILike(c.Name, $"%{q}%") || (c.Phone != null && c.Phone.Contains(q)) || (c.Email != null && EF.Functions.ILike(c.Email, $"%{q}%"))))
            .OrderBy(c => c.Name).Take(20).ToListAsync();
        return Ok(list);
    }

    [HttpGet("{id:guid}/summary")]
    public async Task<IActionResult> Summary(Guid id)
    {
        var customer = await db.Customers.FindAsync(id) ?? throw new ApiException(404, "Customer not found");
        var orders = await db.Orders.AsNoTracking().Where(o => o.CustomerId == id).OrderByDescending(o => o.CreatedAt).Take(100).ToListAsync();
        var ledger = await db.CustomerLedgerEntries.AsNoTracking().Where(l => l.CustomerId == id).OrderByDescending(l => l.CreatedAt).Take(100).ToListAsync();
        var orderIds = orders.Select(o => o.Id).ToList();
        var favourites = await db.OrderItems.AsNoTracking().Where(i => orderIds.Contains(i.OrderId) && !i.IsVoid)
            .GroupBy(i => i.Name).Select(g => new { name = g.Key, qty = g.Sum(x => x.Quantity) }).OrderByDescending(x => x.qty).Take(10).ToListAsync();
        var feedback = await db.FeedbackEntries.AsNoTracking().Where(f => f.CustomerId == id).OrderByDescending(f => f.CreatedAt).ToListAsync();
        var giftCards = await db.GiftCards.AsNoTracking().Where(g => g.CustomerId == id).ToListAsync();
        var tier = customer.TierId is { } t ? await db.LoyaltyTiers.FindAsync(t) : null;
        var group = customer.GroupId is { } g2 ? await db.CustomerGroups.FindAsync(g2) : null;
        return Ok(new
        {
            customer, tier, group, orders, ledger, favourites, feedback, giftCards,
            lifetimeValue = orders.Where(o => o.Status == "completed").Sum(o => o.Total),
            visits = orders.Count(o => o.Status == "completed"),
        });
    }

    public record AmountRequest(decimal Amount, string? Method, string? Notes);

    /// <summary>Customer pays down their account (credit sales).</summary>
    [HttpPost("{id:guid}/payment")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> AccountPayment(Guid id, AmountRequest req)
    {
        var c = await db.Customers.FindAsync(id) ?? throw new ApiException(404, "Customer not found");
        c.AccountBalance -= req.Amount;
        var entry = new CustomerLedgerEntry { CustomerId = id, EntryType = "payment", Amount = -req.Amount, BalanceAfter = c.AccountBalance, Reference = req.Method, Notes = req.Notes };
        db.CustomerLedgerEntries.Add(entry);
        var uid = User.UserId();
        if (req.Method == "cash" && await db.Shifts.FirstOrDefaultAsync(s => s.UserId == uid && s.Status == "open") is { } shift)
            db.CashMovements.Add(new CashMovement { ShiftId = shift.Id, MovementType = "pay_in", Amount = req.Amount, Reason = $"Account payment – {c.Name}", UserId = uid });
        log.Log("customer.account_payment", "customer", id, req);
        await db.SaveChangesAsync();
        return Ok(entry);
    }

    [HttpPost("{id:guid}/store-credit")]
    [RequirePermission(Permissions.CustomersManage)]
    public async Task<IActionResult> StoreCredit(Guid id, AmountRequest req)
    {
        var c = await db.Customers.FindAsync(id) ?? throw new ApiException(404, "Customer not found");
        c.StoreCredit += req.Amount;
        log.Log("customer.store_credit", "customer", id, req);
        await db.SaveChangesAsync();
        return Ok(c);
    }

    public record PointsRequest(int Points, string? Reason);

    [HttpPost("{id:guid}/loyalty")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> AdjustPoints(Guid id, PointsRequest req)
    {
        await approvals.RequireAsync(Permissions.CustomersManage, "loyalty_adjust", id.ToString());
        var c = await db.Customers.FindAsync(id) ?? throw new ApiException(404, "Customer not found");
        c.LoyaltyPoints = Math.Max(0, c.LoyaltyPoints + req.Points);
        var tier = await db.LoyaltyTiers.Where(t => t.MinPoints <= c.LoyaltyPoints).OrderByDescending(t => t.MinPoints).FirstOrDefaultAsync();
        c.TierId = tier?.Id;
        log.Log("customer.loyalty_adjust", "customer", id, req);
        await db.SaveChangesAsync();
        return Ok(c);
    }

    // ----- gift cards -----
    public record IssueGiftCardRequest(decimal Amount, Guid? CustomerId, string? Code, DateOnly? ExpiresAt);

    [HttpPost("gift-cards/issue")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> IssueGiftCard(IssueGiftCardRequest req)
    {
        var card = new GiftCard
        {
            Code = string.IsNullOrWhiteSpace(req.Code) ? $"GC-{Random.Shared.Next(1000, 9999)}-{Random.Shared.Next(1000, 9999)}" : req.Code.Trim().ToUpperInvariant(),
            InitialBalance = req.Amount, Balance = req.Amount, CustomerId = req.CustomerId, ExpiresAt = req.ExpiresAt,
        };
        db.GiftCards.Add(card);
        log.Log("giftcard.issue", "gift_card", card.Id, new { card.Code, req.Amount });
        await db.SaveChangesAsync();
        return Ok(card);
    }

    [HttpGet("gift-cards/{code}")]
    public async Task<IActionResult> GiftCardBalance(string code) =>
        await db.GiftCards.AsNoTracking().FirstOrDefaultAsync(g => g.Code == code.ToUpper()) is { } g ? Ok(g) : NotFound(new { error = "Gift card not found" });

    [HttpPost("gift-cards/{code}/reload")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Reload(string code, AmountRequest req)
    {
        var g = await db.GiftCards.FirstOrDefaultAsync(x => x.Code == code.ToUpper()) ?? throw new ApiException(404, "Gift card not found");
        g.Balance += req.Amount;
        log.Log("giftcard.reload", "gift_card", g.Id, req);
        await db.SaveChangesAsync();
        return Ok(g);
    }

    [HttpGet("coupons/validate")]
    public async Task<IActionResult> ValidateCoupon([FromQuery] string code, [FromQuery] decimal subtotal)
    {
        var now = DateTime.UtcNow;
        var c = await db.Coupons.AsNoTracking().FirstOrDefaultAsync(x => x.Code == code.Trim().ToUpper() && x.IsActive);
        if (c is null) return NotFound(new { error = "Invalid coupon" });
        if (c.ValidFrom > now || c.ValidTo < now) return BadRequest(new { error = "Coupon not valid today" });
        if (c.MaxUses is { } mu && c.UsedCount >= mu) return BadRequest(new { error = "Coupon fully redeemed" });
        if (subtotal < c.MinSpend) return BadRequest(new { error = $"Minimum spend {c.MinSpend:0.00}" });
        return Ok(c);
    }
}

public class NotificationService(AppDbContext db)
{
    /// <summary>
    /// Records an outbound message. Delivery is handed to the enabled messaging integration
    /// (e.g. Twilio / email provider) by a background worker; without one it is marked sent for the audit trail.
    /// </summary>
    public async Task<Notification> SendAsync(Guid? customerId, Guid? orderId, string channel, string? recipient, string subject, string message)
    {
        var provider = await db.Integrations.AnyAsync(i => i.IntegrationType == "messaging" && i.IsEnabled);
        var n = new Notification
        {
            CustomerId = customerId, OrderId = orderId, Channel = channel, Recipient = recipient, Subject = subject, Message = message,
            Status = provider ? "queued" : "sent", SentAt = provider ? null : DateTime.UtcNow,
        };
        db.Notifications.Add(n);
        return n;
    }

    public async Task OrderStatusAsync(Order order)
    {
        Customer? c = order.CustomerId is { } id ? await db.Customers.FindAsync(id) : null;
        var recipient = c?.Phone ?? order.CustomerPhone ?? c?.Email;
        var channel = c?.ContactPreference is "email" ? "email" : "sms";
        var text = order.FulfillmentStatus switch
        {
            "accepted" => $"Order {order.OrderNumber} confirmed. We'll let you know when it's ready.",
            "ready" => $"Good news! Order {order.OrderNumber} is ready for {(order.OrderType == "delivery" ? "dispatch" : "pickup")}.",
            "out_for_delivery" => $"Order {order.OrderNumber} is on its way.",
            _ => $"Order {order.OrderNumber} status: {order.FulfillmentStatus}",
        };
        await SendAsync(order.CustomerId, order.Id, channel, recipient, "Order update", text);
    }
}

[ApiController]
[Route("api/messages")]
[Authorize]
public class MessagesController(AppDbContext db, NotificationService notify) : ControllerBase
{
    public record SendRequest(Guid? CustomerId, Guid? OrderId, string Channel, string? Recipient, string Subject, string Message);

    [HttpPost]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Send(SendRequest req)
    {
        var n = await notify.SendAsync(req.CustomerId, req.OrderId, req.Channel, req.Recipient, req.Subject, req.Message);
        await db.SaveChangesAsync();
        return Ok(n);
    }
}
