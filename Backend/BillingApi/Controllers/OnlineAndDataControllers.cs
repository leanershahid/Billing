using System.Text.Json;
using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Controllers;

// =====================================================================
// Public online ordering (order-ahead pickup, delivery, catering)
// =====================================================================
[ApiController]
[Route("api/public")]
[AllowAnonymous]
public class PublicController(AppDbContext db, OrderService orders, NotificationService notify, SettingsService settings) : ControllerBase
{
    /// <summary>Online menu connected to live stock, sold-out flags and daily limits.</summary>
    [HttpGet("menu")]
    public async Task<IActionResult> Menu([FromQuery] Guid? branchId)
    {
        var branch = branchId ?? await db.Branches.Where(b => b.IsActive).OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync();
        var stock = await db.StockLevels.Where(s => s.BranchId == branch).GroupBy(s => s.ProductId)
            .Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) }).ToDictionaryAsync(x => x.Key, x => x.Qty);
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && p.AvailableOnline && p.ProductType != "ingredient").OrderBy(p => p.Name).ToListAsync();
        var business = await settings.GetAsync("business");
        return Ok(new
        {
            branchId = branch,
            business,
            categories = await db.Categories.AsNoTracking().Where(c => c.IsActive).OrderBy(c => c.SortOrder).Select(c => new { c.Id, c.Name, c.Color }).ToListAsync(),
            products = products.Select(p =>
            {
                var tracked = p.ProductType is "stocked" or "prepared";
                var qty = stock.GetValueOrDefault(p.Id);
                return new
                {
                    p.Id, p.Name, p.Description, p.Price, p.ImageUrl, p.CategoryId, p.Allergens, p.IsWeighed, p.IsAgeRestricted,
                    available = !p.SoldOut && (!tracked || qty > 0), stock = tracked ? qty : (decimal?)null,
                };
            }),
        });
    }

    public class OnlineOrderRequest
    {
        public Guid? BranchId { get; set; }
        public string CustomerName { get; set; } = "";
        public string Phone { get; set; } = "";
        public string? Email { get; set; }
        public string Fulfillment { get; set; } = "pickup";     // pickup | delivery | catering
        public string? DeliveryAddress { get; set; }
        public DateTime? ScheduledFor { get; set; }
        public string? Notes { get; set; }
        public string? CouponCode { get; set; }
        public List<OrderLineRequest> Items { get; set; } = [];
        public string PaymentMethod { get; set; } = "pay_on_pickup"; // pay_on_pickup | card (via payment integration)
        public string? PaymentReference { get; set; }
    }

    [HttpPost("orders")]
    public async Task<IActionResult> PlaceOrder(OnlineOrderRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.CustomerName) || string.IsNullOrWhiteSpace(req.Phone)) throw new ApiException(400, "Name and phone are required");
        if (req.Items.Count == 0) throw new ApiException(400, "Your basket is empty");
        await using var tx = await db.Database.BeginTransactionAsync();

        // Online stock check
        var ids = req.Items.Where(i => i.ProductId != null).Select(i => i.ProductId!.Value).ToList();
        var products = await db.Products.Where(p => ids.Contains(p.Id)).ToListAsync();
        foreach (var p in products.Where(p => p.ProductType is "stocked" or "prepared"))
        {
            var onHand = await db.StockLevels.Where(s => s.ProductId == p.Id).SumAsync(s => (decimal?)s.Quantity) ?? 0;
            var wanted = req.Items.Where(i => i.ProductId == p.Id).Sum(i => i.Quantity);
            if (wanted > onHand) throw new ApiException(409, $"Only {Math.Max(0, onHand):0} {p.Name} left", "out_of_stock");
        }

        var customer = await db.Customers.FirstOrDefaultAsync(c => c.Phone == req.Phone.Trim());
        if (customer is null)
        {
            customer = new Customer { Name = req.CustomerName.Trim(), Phone = req.Phone.Trim(), Email = req.Email, ContactPreference = "sms" };
            db.Customers.Add(customer);
        }
        foreach (var i in req.Items) { i.UnitPrice = null; i.Discount = null; i.DiscountPercent = null; } // prices are server-side only

        var order = await orders.SaveAsync(new OrderRequest
        {
            BranchId = req.BranchId, CustomerId = customer.Id, Channel = "online", OrderType = req.Fulfillment == "delivery" ? "delivery" : req.Fulfillment == "catering" ? "catering" : "pickup",
            Status = "pending", FulfillmentStatus = "received", CustomerName = req.CustomerName, CustomerPhone = req.Phone, DeliveryAddress = req.DeliveryAddress,
            ScheduledFor = req.ScheduledFor, Notes = req.Notes, CouponCode = req.CouponCode, Items = req.Items,
        }, online: true);
        if (req.PaymentMethod == "card" && !string.IsNullOrWhiteSpace(req.PaymentReference))
        {
            await orders.PayAsync(order, [new PaymentRequest("card", order.Total, null, req.PaymentReference)]);
            order.Status = "pending"; // paid but still to be fulfilled
        }
        await notify.SendAsync(customer.Id, order.Id, "sms", req.Phone, "Order received",
            $"Thanks {req.CustomerName}! We received order {order.OrderNumber} ({order.Total:0.00}). We'll text you when it's ready.");
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { order.OrderNumber, order.Total, order.Status, order.FulfillmentStatus });
    }

    [HttpGet("orders/{number}")]
    public async Task<IActionResult> Track(string number)
    {
        var o = await db.Orders.AsNoTracking().FirstOrDefaultAsync(x => x.OrderNumber == number);
        return o is null ? NotFound(new { error = "Order not found" }) : Ok(new { o.OrderNumber, o.Status, o.FulfillmentStatus, o.Total, o.BalanceDue, o.ScheduledFor });
    }

    public record FeedbackRequest(string? OrderNumber, string? Phone, int? Rating, string Message, string EntryType = "feedback");

    [HttpPost("feedback")]
    public async Task<IActionResult> Feedback(FeedbackRequest req)
    {
        var order = req.OrderNumber is null ? null : await db.Orders.FirstOrDefaultAsync(o => o.OrderNumber == req.OrderNumber);
        var customer = req.Phone is null ? null : await db.Customers.FirstOrDefaultAsync(c => c.Phone == req.Phone);
        db.FeedbackEntries.Add(new FeedbackEntry { OrderId = order?.Id, CustomerId = customer?.Id ?? order?.CustomerId, BranchId = order?.BranchId, Rating = req.Rating, Message = req.Message, EntryType = req.EntryType });
        await db.SaveChangesAsync();
        return Ok(new { ok = true });
    }
}

// =====================================================================
// Delivery-platform / e-commerce webhooks (Uber Eats, DoorDash, Shopify …)
// =====================================================================
[ApiController]
[Route("api/integrations/webhook")]
[AllowAnonymous]
public class WebhookController(AppDbContext db, OrderService orders, IConfiguration config) : ControllerBase
{
    public class ExternalOrder
    {
        public string ExternalId { get; set; } = "";
        public string? CustomerName { get; set; }
        public string? Phone { get; set; }
        public string? Address { get; set; }
        public string OrderType { get; set; } = "delivery";
        public decimal? PrepaidAmount { get; set; }
        public List<ExternalLine> Items { get; set; } = [];
    }
    public record ExternalLine(string? Sku, string Name, decimal Quantity, decimal Price, string? Notes);

    /// <summary>
    /// Normalised inbound order. Each provider adapter maps its payload to this shape.
    /// Requests must carry header X-Webhook-Secret matching Integrations:WebhookSecret.
    /// </summary>
    [HttpPost("{provider}")]
    public async Task<IActionResult> Receive(string provider, ExternalOrder payload)
    {
        if (Request.Headers["X-Webhook-Secret"] != config["Integrations:WebhookSecret"]) return Unauthorized();
        var integration = await db.Integrations.FirstOrDefaultAsync(i => i.Provider.ToLower() == provider.ToLower() && i.IsEnabled);
        if (integration is null) return NotFound(new { error = "Integration not enabled" });
        if (await db.Orders.AnyAsync(o => o.ExternalRef == $"{provider}:{payload.ExternalId}")) return Ok(new { duplicate = true });

        await using var tx = await db.Database.BeginTransactionAsync();
        var skus = payload.Items.Where(i => i.Sku != null).Select(i => i.Sku).ToList();
        var bySku = await db.Products.Where(p => skus.Contains(p.Sku)).ToDictionaryAsync(p => p.Sku!);
        var order = await orders.SaveAsync(new OrderRequest
        {
            Channel = "delivery_platform", OrderType = payload.OrderType, Status = "pending", FulfillmentStatus = "received",
            CustomerName = payload.CustomerName, CustomerPhone = payload.Phone, DeliveryAddress = payload.Address, ExternalRef = $"{provider}:{payload.ExternalId}",
            Notes = $"via {integration.Provider}",
            Items = payload.Items.Select(i => new OrderLineRequest
            {
                ProductId = i.Sku is not null && bySku.TryGetValue(i.Sku, out var p) ? p.Id : null,
                Name = i.Name, Quantity = i.Quantity, UnitPrice = i.Sku is not null && bySku.ContainsKey(i.Sku) ? null : i.Price, Notes = i.Notes,
            }).ToList(),
        }, online: true);
        if (payload.PrepaidAmount is > 0) await orders.PayAsync(order, [new PaymentRequest("delivery_platform", payload.PrepaidAmount.Value, null, payload.ExternalId)]);
        order.Status = order.Status == "completed" ? "pending" : order.Status;
        integration.LastSyncAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { order.OrderNumber });
    }
}

// =====================================================================
// Import / export of products and customers
// =====================================================================
[ApiController]
[Route("api/data")]
[Authorize]
public class DataController(AppDbContext db, ActivityLogger log) : ControllerBase
{
    [HttpGet("export/{entity}")]
    [RequirePermission(Permissions.ReportsView)]
    public async Task<IActionResult> Export(string entity) => entity switch
    {
        "products" => Ok(await db.Products.AsNoTracking().OrderBy(p => p.Name).ToListAsync()),
        "customers" => Ok(await db.Customers.AsNoTracking().OrderBy(c => c.Name).ToListAsync()),
        "suppliers" => Ok(await db.Suppliers.AsNoTracking().OrderBy(c => c.Name).ToListAsync()),
        "stock" => Ok(await (from s in db.StockLevels join p in db.Products on s.ProductId equals p.Id select new { p.Sku, p.Name, s.Quantity, s.BranchId }).ToListAsync()),
        _ => NotFound(),
    };

    /// <summary>
    /// Upsert rows parsed from CSV on the client. Products match on SKU or barcode; customers on phone or email.
    /// Category / unit / tax may be given by name (categoryName, unitName, taxName).
    /// </summary>
    [HttpPost("import/{entity}")]
    [RequirePermission(Permissions.InventoryManage)]
    public async Task<IActionResult> Import(string entity, List<Dictionary<string, JsonElement>> rows)
    {
        int created = 0, updated = 0; var errors = new List<string>();
        var categories = await db.Categories.ToListAsync();
        var units = await db.Units.ToListAsync();
        var taxes = await db.TaxRates.ToListAsync();
        for (var idx = 0; idx < rows.Count; idx++)
        {
            var r = new Dictionary<string, string?>(rows[idx].ToDictionary(k => k.Key.Trim(), v => v.Value.ValueKind == JsonValueKind.String ? v.Value.GetString() : v.Value.ToString()), StringComparer.OrdinalIgnoreCase);
            string? S(string k) => r.TryGetValue(k, out var v) && !string.IsNullOrWhiteSpace(v) ? v.Trim() : null;
            decimal? D(string k) => decimal.TryParse(S(k), out var d) ? d : null;
            bool? B(string k) => S(k) is { } v ? v is "1" or "true" or "yes" or "TRUE" or "Yes" : null;
            try
            {
                if (entity == "products")
                {
                    var sku = S("sku"); var barcode = S("barcode");
                    var p = await db.Products.FirstOrDefaultAsync(x => (sku != null && x.Sku == sku) || (barcode != null && x.Barcode == barcode));
                    if (p is null) { p = new Product(); db.Products.Add(p); created++; } else updated++;
                    p.Name = S("name") ?? p.Name;
                    if (string.IsNullOrEmpty(p.Name)) throw new Exception("name is required");
                    p.Sku = sku ?? p.Sku; p.Barcode = barcode ?? p.Barcode; p.PluCode = S("pluCode") ?? p.PluCode;
                    p.Price = D("price") ?? p.Price; p.Cost = D("cost") ?? p.Cost; p.MemberPrice = D("memberPrice") ?? p.MemberPrice;
                    p.ProductType = S("productType") ?? p.ProductType;
                    p.ReorderLevel = D("reorderLevel") ?? p.ReorderLevel; p.ReorderQty = D("reorderQty") ?? p.ReorderQty;
                    p.IsWeighed = B("isWeighed") ?? p.IsWeighed; p.IsAgeRestricted = B("isAgeRestricted") ?? p.IsAgeRestricted;
                    p.Allergens = S("allergens") ?? p.Allergens; p.Description = S("description") ?? p.Description;
                    if (S("categoryName") is { } cn)
                    {
                        var c = categories.FirstOrDefault(x => x.Name.Equals(cn, StringComparison.OrdinalIgnoreCase));
                        if (c is null) { c = new Category { Name = cn }; db.Categories.Add(c); categories.Add(c); }
                        p.CategoryId = c.Id;
                    }
                    if (S("unitName") is { } un) p.UnitId = units.FirstOrDefault(x => x.Name.Equals(un, StringComparison.OrdinalIgnoreCase) || x.Abbreviation == un)?.Id ?? p.UnitId;
                    if (S("taxName") is { } tn) p.TaxRateId = taxes.FirstOrDefault(x => x.Name.Equals(tn, StringComparison.OrdinalIgnoreCase))?.Id ?? p.TaxRateId;
                }
                else if (entity == "customers")
                {
                    var phone = S("phone"); var email = S("email");
                    var c = await db.Customers.FirstOrDefaultAsync(x => (phone != null && x.Phone == phone) || (email != null && x.Email == email));
                    if (c is null) { c = new Customer(); db.Customers.Add(c); created++; } else updated++;
                    c.Name = S("name") ?? c.Name;
                    if (string.IsNullOrEmpty(c.Name)) throw new Exception("name is required");
                    c.Phone = phone ?? c.Phone; c.Email = email ?? c.Email; c.Address = S("address") ?? c.Address;
                    c.CreditLimit = D("creditLimit") ?? c.CreditLimit; c.LoyaltyPoints = (int)(D("loyaltyPoints") ?? c.LoyaltyPoints);
                    c.MarketingOptIn = B("marketingOptIn") ?? c.MarketingOptIn; c.Notes = S("notes") ?? c.Notes;
                }
                else return NotFound();
            }
            catch (Exception ex) { errors.Add($"Row {idx + 2}: {ex.Message}"); }
        }
        log.Log($"import.{entity}", entity, null, new { created, updated, errors = errors.Count });
        await db.SaveChangesAsync();
        return Ok(new { created, updated, errors });
    }
}
