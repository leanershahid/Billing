using System.Security.Claims;
using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Services;

public record ModifierSelection(Guid? Id, string Name, decimal Price);

public class OrderLineRequest
{
    public Guid? Id { get; set; }
    public Guid? ProductId { get; set; }
    public Guid? VariantId { get; set; }
    public Guid? PackId { get; set; }
    public string? Name { get; set; }
    public decimal Quantity { get; set; } = 1;
    public decimal? UnitPrice { get; set; }
    public decimal? Discount { get; set; }
    public decimal? DiscountPercent { get; set; }
    public List<ModifierSelection>? Modifiers { get; set; }
    public string? Notes { get; set; }
    public string? AllergyNotes { get; set; }
    public int? Course { get; set; }
    public int? Seat { get; set; }
    public bool NoTax { get; set; }           // e.g. gift-card sales
}

public record PaymentRequest(string Method, decimal Amount, decimal? Tendered, string? Reference);

public class OrderRequest
{
    public Guid? Id { get; set; }
    public string? ClientRef { get; set; }
    public Guid? BranchId { get; set; }
    public Guid? RegisterId { get; set; }
    public Guid? ShiftId { get; set; }
    public Guid? CustomerId { get; set; }
    public Guid? TableId { get; set; }
    public string OrderType { get; set; } = "counter";
    public string Channel { get; set; } = "pos";
    public string? Status { get; set; }                // held | open | pending
    public int Guests { get; set; }
    public List<OrderLineRequest> Items { get; set; } = [];
    public string? OrderDiscountType { get; set; }     // percent | fixed
    public decimal? OrderDiscountValue { get; set; }
    public string? CouponCode { get; set; }
    public decimal Tip { get; set; }
    public string? Notes { get; set; }
    public string? CustomerName { get; set; }
    public string? CustomerPhone { get; set; }
    public string? DeliveryAddress { get; set; }
    public DateTime? ScheduledFor { get; set; }
    public bool AgeVerified { get; set; }
    public bool SendToKitchen { get; set; }
    public string? ExternalRef { get; set; }
    public string? FulfillmentStatus { get; set; }
    public List<PaymentRequest>? Payments { get; set; }
    public bool NoPromotions { get; set; }      // e.g. preorders sold at an agreed price
}

public record OrderDetail(Order Order, List<OrderItem> Items, List<Payment> Payments);

public class OrderService(
    AppDbContext db,
    StockService stock,
    SettingsService settings,
    ApprovalService approvals,
    ActivityLogger log,
    IHttpContextAccessor http)
{
    private ClaimsPrincipal User => http.HttpContext?.User ?? new ClaimsPrincipal();

    /// <summary>When true (POS live quote) pricing runs without manager-approval or age prompts and nothing is saved.</summary>
    public bool QuoteMode { get; set; }

    /// <summary>Items built by the last SaveAsync call, in the same order as the request lines.</summary>
    public List<OrderItem> LastItems { get; private set; } = [];

    private Task ApproveAsync(string permission, string action, string? reference) =>
        QuoteMode ? Task.CompletedTask : approvals.RequireAsync(permission, action, reference);

    public async Task<OrderDetail> GetDetailAsync(Guid id)
    {
        var order = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        var items = await db.OrderItems.Where(i => i.OrderId == id).OrderBy(i => i.CreatedAt).ToListAsync();
        var payments = await db.Payments.Where(p => p.OrderId == id).OrderBy(p => p.CreatedAt).ToListAsync();
        return new OrderDetail(order, items, payments);
    }

    // ------------------------------------------------------------------
    // Create or update an order and price it server-side
    // ------------------------------------------------------------------
    public async Task<Order> SaveAsync(OrderRequest req, bool online = false)
    {
        if (req.ClientRef is not null)
        {
            var dup = await db.Orders.FirstOrDefaultAsync(o => o.ClientRef == req.ClientRef);
            if (dup is not null && req.Id is null) return dup; // idempotent offline sync
        }

        Order order;
        List<OrderItem> existing = [];
        if (req.Id is { } id)
        {
            order = await db.Orders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
            if (order.Status is "completed" or "voided" or "refunded")
                throw new ApiException(409, "Order is already closed");
            existing = await db.OrderItems.Where(i => i.OrderId == id).ToListAsync();
        }
        else
        {
            var branchId = req.BranchId ?? User.BranchId() ?? (await db.Branches.OrderBy(b => b.CreatedAt).FirstAsync()).Id;
            order = new Order
            {
                OrderNumber = Numbering.Next(online ? "WEB" : "ORD"),
                ClientRef = req.ClientRef,
                BranchId = branchId,
                UserId = User.UserId(),
                Channel = req.Channel,
            };
            db.Orders.Add(order);
        }

        order.RegisterId = req.RegisterId ?? order.RegisterId;
        order.CustomerId = req.CustomerId;
        order.OrderType = req.OrderType;
        order.Guests = req.Guests;
        order.Notes = req.Notes;
        order.CustomerName = req.CustomerName ?? order.CustomerName;
        order.CustomerPhone = req.CustomerPhone ?? order.CustomerPhone;
        order.DeliveryAddress = req.DeliveryAddress ?? order.DeliveryAddress;
        order.ScheduledFor = req.ScheduledFor ?? order.ScheduledFor;
        order.ExternalRef = req.ExternalRef ?? order.ExternalRef;
        order.FulfillmentStatus = req.FulfillmentStatus ?? order.FulfillmentStatus;
        order.Tip = Numbering.Money(req.Tip);
        order.CouponCode = string.IsNullOrWhiteSpace(req.CouponCode) ? null : req.CouponCode.Trim().ToUpperInvariant();
        if (req.Status is not null) order.Status = req.Status;

        if (!online && order.ShiftId is null)
        {
            var uid = User.UserId();
            order.ShiftId = req.ShiftId ?? await db.Shifts.Where(s => s.UserId == uid && s.Status == "open")
                .OrderByDescending(s => s.OpenedAt).Select(s => (Guid?)s.Id).FirstOrDefaultAsync();
        }

        // Table assignment / transfer
        if (req.TableId != order.TableId)
        {
            if (order.TableId is { } oldTable)
            {
                var t = await db.DiningTables.FindAsync(oldTable);
                if (t is not null && t.CurrentOrderId == order.Id) { t.CurrentOrderId = null; t.Status = "available"; }
            }
            order.TableId = req.TableId;
            if (req.TableId is { } newTable)
            {
                var t = await db.DiningTables.FindAsync(newTable) ?? throw new ApiException(404, "Table not found");
                t.CurrentOrderId = order.Id;
                t.Status = "occupied";
            }
        }

        var items = await BuildItemsAsync(order, req, existing, online);
        LastItems = items;
        await PriceAsync(order, items, req);

        if (req.SendToKitchen) FireNewItems(items);
        log.Log(req.Id is null ? "order.create" : "order.update", "order", order.Id, new { order.OrderNumber, order.Total, order.Status });
        return order;
    }

    private async Task<List<OrderItem>> BuildItemsAsync(Order order, OrderRequest req, List<OrderItem> existing, bool online)
    {
        var productIds = req.Items.Where(i => i.ProductId != null).Select(i => i.ProductId!.Value).Distinct().ToList();
        var products = await db.Products.Where(p => productIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        var variantIds = req.Items.Where(i => i.VariantId != null).Select(i => i.VariantId!.Value).ToList();
        var variants = await db.ProductVariants.Where(v => variantIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id);
        var packIds = req.Items.Where(i => i.PackId != null).Select(i => i.PackId!.Value).ToList();
        var packs = await db.ProductPacks.Where(p => packIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        var categoryStations = await db.Categories.Where(c => c.KitchenStationId != null).ToDictionaryAsync(c => c.Id, c => c.KitchenStationId);

        Customer? customer = req.CustomerId is { } cid ? await db.Customers.FindAsync(cid) : null;
        var memberPricing = customer is not null;

        // Approvals for price overrides & large discounts
        var maxDiscount = await settings.GetDecimalAsync("approvals", "maxDiscountPercentWithoutApproval", 10);
        var restricted = new List<string>();

        var result = new List<OrderItem>();
        var keptIds = new HashSet<Guid>();

        foreach (var line in req.Items)
        {
            if (line.Quantity <= 0) throw new ApiException(400, "Quantity must be greater than zero");
            OrderItem item;
            var prior = line.Id is { } lid ? existing.FirstOrDefault(e => e.Id == lid) : null;
            if (prior is not null)
            {
                item = prior;
                keptIds.Add(prior.Id);
                if (prior.KitchenStatus is "fired" or "preparing" or "ready" or "served" && line.Quantity < prior.Quantity)
                    await ApproveAsync(Permissions.PosVoid, "void_item", order.OrderNumber);
            }
            else
            {
                item = new OrderItem { OrderId = order.Id };
                db.OrderItems.Add(item);
            }

            Product? product = line.ProductId is { } pid && products.TryGetValue(pid, out var p) ? p : null;
            if (product is null && line.ProductId is not null) throw new ApiException(404, "Product not found");

            decimal basePrice;
            decimal quantity = line.Quantity;
            decimal? fixedLineGross = null;
            string name;
            if (product is not null)
            {
                if (!product.IsActive) throw new ApiException(400, $"{product.Name} is not active");
                if (product.SoldOut && prior is null) throw new ApiException(409, $"{product.Name} is sold out", "sold_out");
                if (product.IsAgeRestricted) restricted.Add($"{product.Name} ({product.MinAge ?? 18}+)");

                name = product.Name;
                basePrice = memberPricing && product.MemberPrice is { } mp ? mp : product.Price;
                item.Cost = product.Cost;
                item.Sku = product.Sku;
                if (line.VariantId is { } vid && variants.TryGetValue(vid, out var variant))
                {
                    name = $"{product.Name} – {variant.Name}";
                    basePrice = variant.Price;
                    item.Cost = variant.Cost;
                    item.Sku = variant.Sku ?? product.Sku;
                    item.VariantId = vid;
                }
                if (line.PackId is { } pk && packs.TryGetValue(pk, out var pack))
                {
                    name = $"{product.Name} ({pack.Name})";
                    quantity = line.Quantity * pack.Quantity;           // stock & item qty in base units
                    fixedLineGross = pack.Price * line.Quantity;
                    basePrice = Math.Round(pack.Price / pack.Quantity, 2);
                }
                // Only made-to-order items are routed to a kitchen station
                if (product.ProductType == "made_to_order")
                    item.KitchenStationId = product.KitchenStationId
                        ?? (product.CategoryId is { } c && categoryStations.TryGetValue(c, out var st) ? st : null);
            }
            else
            {
                // Open / custom item (e.g. misc. charge)
                name = line.Name ?? "Custom item";
                basePrice = line.UnitPrice ?? 0;
            }

            var modifiers = line.Modifiers ?? [];
            var modTotal = modifiers.Sum(m => m.Price);
            var unitPrice = basePrice + modTotal;
            if (product is not null && line.UnitPrice is { } overridePrice && overridePrice != unitPrice)
            {
                // Agreed prices (preorders) come from trusted server code; POS overrides need approval.
                if (!online) await ApproveAsync(Permissions.PosPriceOverride, "price_override", product.Name);
                unitPrice = overridePrice;
                fixedLineGross = null;
            }

            var gross = fixedLineGross is { } fg ? fg + modTotal * line.Quantity : unitPrice * quantity;
            decimal discount = 0;
            if (!online)
            {
                if (line.DiscountPercent is { } dp && dp > 0)
                {
                    if (dp > maxDiscount) await ApproveAsync(Permissions.PosDiscount, "discount", name);
                    discount = gross * dp / 100m;
                }
                else if (line.Discount is { } d && d > 0)
                {
                    if (gross > 0 && d / gross * 100 > maxDiscount) await ApproveAsync(Permissions.PosDiscount, "discount", name);
                    discount = Math.Min(d, gross);
                }
            }

            item.ProductId = product?.Id;
            item.Name = name;
            item.Quantity = quantity;
            item.UnitPrice = Numbering.Money(unitPrice);
            item.LineTotal = Numbering.Money(gross);            // gross for now; net computed in PriceAsync
            item.Discount = Numbering.Money(discount);
            item.PromotionId = null;
            item.Modifiers = modifiers.Count > 0 ? Json.Serialize(modifiers) : null;
            item.Notes = line.Notes;
            item.AllergyNotes = line.AllergyNotes;
            item.Course = line.Course ?? 1;
            item.Seat = line.Seat;
            if (line.NoTax) item.Sku = "NOTAX";
            if (item.KitchenStationId != null && item.KitchenStatus == "none") item.KitchenStatus = "new";
            result.Add(item);
        }

        // Items removed from the order
        foreach (var gone in existing.Where(e => !keptIds.Contains(e.Id) && !e.IsVoid))
        {
            if (gone.KitchenStatus is "fired" or "preparing" or "ready" or "served")
            {
                await ApproveAsync(Permissions.PosVoid, "void_item", order.OrderNumber);
                gone.IsVoid = true;
                gone.VoidReason = "Removed after sending to kitchen";
                log.Log("order.item_void", "order_item", gone.Id, new { gone.Name, gone.Quantity });
            }
            else db.OrderItems.Remove(gone);
        }

        if (restricted.Count > 0 && !req.AgeVerified && !online && !QuoteMode)
            throw new ApiException(409, "Age verification required", "age_verification_required", new { items = restricted });

        await CheckDailyLimitsAsync(order, result, products);
        return result;
    }

    private async Task CheckDailyLimitsAsync(Order order, List<OrderItem> items, Dictionary<Guid, Product> products)
    {
        var limited = products.Values.Where(p => p.DailyLimit is not null).ToList();
        if (limited.Count == 0) return;
        var today = DateTime.UtcNow.Date;
        var ids = limited.Select(p => p.Id).ToList();
        var sold = await (from i in db.OrderItems
                          join o in db.Orders on i.OrderId equals o.Id
                          where ids.Contains(i.ProductId!.Value) && o.CreatedAt >= today && o.Id != order.Id
                                && o.Status != "voided" && !i.IsVoid
                          group i by i.ProductId into g
                          select new { ProductId = g.Key, Qty = g.Sum(x => x.Quantity) }).ToListAsync();
        foreach (var p in limited)
        {
            var already = sold.FirstOrDefault(s => s.ProductId == p.Id)?.Qty ?? 0;
            var wanted = items.Where(i => i.ProductId == p.Id).Sum(i => i.Quantity);
            if (already + wanted > p.DailyLimit)
                throw new ApiException(409, $"Daily limit reached for {p.Name}: {Math.Max(0, p.DailyLimit!.Value - already):0.##} left today", "daily_limit");
        }
    }

    private async Task PriceAsync(Order order, List<OrderItem> items, OrderRequest req)
    {
        var active = items.Where(i => !i.IsVoid).ToList();
        Customer? customer = order.CustomerId is { } cid ? await db.Customers.FindAsync(cid) : null;
        CustomerGroup? group = customer?.GroupId is { } gid ? await db.CustomerGroups.FindAsync(gid) : null;

        var productIds = active.Where(i => i.ProductId != null).Select(i => i.ProductId!.Value).Distinct().ToList();
        var productMeta = await db.Products.Where(p => productIds.Contains(p.Id))
            .Select(p => new { p.Id, p.CategoryId, p.TaxRateId }).ToDictionaryAsync(p => p.Id);

        // ---- Promotions ----
        var now = DateTime.UtcNow;
        var promos = await db.Promotions.Where(p => p.IsActive && (p.StartAt == null || p.StartAt <= now) && (p.EndAt == null || p.EndAt >= now))
            .OrderByDescending(p => p.Priority).ToListAsync();
        var timeNow = TimeOnly.FromDateTime(DateTime.Now);
        var dow = (int)DateTime.Now.DayOfWeek;
        foreach (var promo in req.NoPromotions ? [] : promos)
        {
            if (promo.BranchIds.Length > 0 && !promo.BranchIds.Contains(order.BranchId)) continue;
            if (promo.DaysOfWeek.Length > 0 && !promo.DaysOfWeek.Contains(dow)) continue;
            if (promo.StartTime is { } st && timeNow < st) continue;
            if (promo.EndTime is { } et && timeNow > et) continue;
            if (promo.MembersOnly && customer is null) continue;
            if (promo.CustomerGroupId is { } pg && customer?.GroupId != pg) continue;

            bool Matches(OrderItem i) =>
                i.PromotionId == null && i.ProductId is { } pid &&
                ((promo.ProductIds.Length == 0 && promo.CategoryIds.Length == 0) ||
                 promo.ProductIds.Contains(pid) ||
                 (productMeta.TryGetValue(pid, out var m) && m.CategoryId is { } c && promo.CategoryIds.Contains(c)));

            var lines = active.Where(Matches).ToList();
            if (lines.Count == 0) continue;
            ApplyPromotion(promo, lines);
        }

        // ---- Customer group discount ----
        if (group is { DiscountPercent: > 0 })
            foreach (var i in active.Where(i => i.PromotionId == null))
                i.Discount += Numbering.Money((i.LineTotal - i.Discount) * group.DiscountPercent / 100m);

        // ---- Order-level discount + coupon (pro-rata) ----
        var netBefore = active.Sum(i => i.LineTotal - i.Discount);
        decimal orderDiscount = 0;
        if (req.OrderDiscountValue is { } odv && odv > 0)
        {
            var pct = req.OrderDiscountType == "fixed" ? (netBefore > 0 ? odv / netBefore * 100 : 0) : odv;
            var maxDiscount = await settings.GetDecimalAsync("approvals", "maxDiscountPercentWithoutApproval", 10);
            if (pct > maxDiscount && req.Channel == "pos") await ApproveAsync(Permissions.PosDiscount, "discount", order.OrderNumber);
            orderDiscount = req.OrderDiscountType == "fixed" ? Math.Min(odv, netBefore) : netBefore * odv / 100m;
        }
        if (order.CouponCode is { } code)
        {
            var coupon = await db.Coupons.FirstOrDefaultAsync(c => c.Code == code && c.IsActive)
                         ?? throw new ApiException(400, "Invalid coupon code", "invalid_coupon");
            if (coupon.ValidFrom > now || coupon.ValidTo < now) throw new ApiException(400, "Coupon is not valid today", "invalid_coupon");
            if (coupon.MaxUses is { } mu && coupon.UsedCount >= mu) throw new ApiException(400, "Coupon usage limit reached", "invalid_coupon");
            if (netBefore < coupon.MinSpend) throw new ApiException(400, $"Coupon requires minimum spend of {coupon.MinSpend:0.00}", "invalid_coupon");
            if (coupon.CustomerGroupId is { } cg && customer?.GroupId != cg) throw new ApiException(400, "Coupon not valid for this customer", "invalid_coupon");
            orderDiscount += coupon.DiscountType == "fixed" ? coupon.Value : (netBefore - orderDiscount) * coupon.Value / 100m;
        }
        orderDiscount = Math.Min(orderDiscount, netBefore);
        if (orderDiscount > 0 && netBefore > 0)
        {
            decimal allocated = 0;
            for (var idx = 0; idx < active.Count; idx++)
            {
                var i = active[idx];
                var share = idx == active.Count - 1
                    ? orderDiscount - allocated
                    : Numbering.Money(orderDiscount * (i.LineTotal - i.Discount) / netBefore);
                i.Discount += share;
                allocated += share;
            }
        }

        // ---- Tax ----
        var taxRates = await db.TaxRates.Where(t => t.IsActive).ToListAsync();
        var defaultTax = taxRates.FirstOrDefault(t => t.IsDefault);
        decimal subtotal = 0, discountTotal = 0, taxTotal = 0, exclusiveTax = 0, net = 0;
        foreach (var i in active)
        {
            var gross = i.LineTotal;
            var lineNet = Math.Max(0, gross - i.Discount);
            TaxRate? rate = i.Sku == "NOTAX" ? null
                : i.ProductId is { } pid && productMeta.TryGetValue(pid, out var meta) && meta.TaxRateId is { } tid
                    ? taxRates.FirstOrDefault(t => t.Id == tid) : defaultTax;
            decimal tax = 0;
            if (rate is not null)
            {
                tax = rate.IsInclusive ? lineNet - lineNet / (1 + rate.Rate) : lineNet * rate.Rate;
                if (!rate.IsInclusive) exclusiveTax += Numbering.Money(tax);
            }
            i.TaxRate = rate?.Rate ?? 0;
            i.TaxAmount = Numbering.Money(tax);
            i.Discount = Numbering.Money(i.Discount);
            subtotal += gross;
            discountTotal += i.Discount;
            taxTotal += i.TaxAmount;
            net += lineNet;
            i.LineTotal = Numbering.Money(gross); // keep gross; net = LineTotal - Discount
        }

        // ---- Service charge ----
        var charges = await db.ServiceCharges.Where(s => s.IsActive).ToListAsync();
        var serviceRate = charges.Where(c => c.OrderTypes.Length == 0 || c.OrderTypes.Contains(order.OrderType)).Sum(c => c.Rate);

        order.Subtotal = Numbering.Money(subtotal);
        order.DiscountTotal = Numbering.Money(discountTotal);
        order.TaxTotal = Numbering.Money(taxTotal);
        order.ServiceCharge = Numbering.Money(net * serviceRate);
        order.Total = Numbering.Money(net + exclusiveTax + order.ServiceCharge + order.Tip);
        order.BalanceDue = Numbering.Money(order.Total - order.PaidTotal);
    }

    private static void ApplyPromotion(Promotion promo, List<OrderItem> lines)
    {
        switch (promo.PromoType)
        {
            case "percent_off":
                foreach (var i in lines) Tag(i, (i.LineTotal - i.Discount) * promo.DiscountValue / 100m);
                break;
            case "fixed_off":
                foreach (var i in lines) Tag(i, Math.Min(promo.DiscountValue * i.Quantity, i.LineTotal - i.Discount));
                break;
            case "multi_buy" when promo.BundlePrice is { } price && promo.BuyQty > 0:
                foreach (var i in lines)
                {
                    var groups = Math.Floor(i.Quantity / promo.BuyQty);
                    var saving = groups * (promo.BuyQty * i.UnitPrice - price);
                    if (saving > 0) Tag(i, saving);
                }
                break;
            case "bogo" when promo.BuyQty > 0 && promo.GetQty > 0:
                foreach (var i in lines)
                {
                    var groups = Math.Floor(i.Quantity / (promo.BuyQty + promo.GetQty));
                    var pct = promo.DiscountValue <= 0 ? 100 : promo.DiscountValue;
                    var saving = groups * promo.GetQty * i.UnitPrice * pct / 100m;
                    if (saving > 0) Tag(i, saving);
                }
                break;
            case "mix_match" when promo.BundlePrice is { } mixPrice && promo.BuyQty > 0:
            {
                var units = lines.SelectMany(i => Enumerable.Repeat(i, (int)Math.Floor(i.Quantity))).OrderByDescending(i => i.UnitPrice).ToList();
                var groups = units.Count / promo.BuyQty;
                if (groups == 0) break;
                var inDeal = units.Take(groups * promo.BuyQty).ToList();
                var saving = inDeal.Sum(i => i.UnitPrice) - groups * mixPrice;
                if (saving <= 0) break;
                Distribute(inDeal.GroupBy(i => i).Select(g => (g.Key, g.Count() * g.Key.UnitPrice)).ToList(), saving);
                break;
            }
            case "bundle" when promo.BundlePrice is { } bundlePrice && promo.ProductIds.Length > 0:
            {
                var perProduct = promo.ProductIds.Select(pid => lines.Where(l => l.ProductId == pid).ToList()).ToList();
                if (perProduct.Any(l => l.Count == 0)) break;
                var sets = perProduct.Min(l => Math.Floor(l.Sum(x => x.Quantity)));
                if (sets <= 0) break;
                var setPrice = perProduct.Sum(l => l[0].UnitPrice);
                var saving = sets * (setPrice - bundlePrice);
                if (saving <= 0) break;
                Distribute(perProduct.Select(l => (l[0], l[0].UnitPrice * sets)).ToList(), saving);
                break;
            }
        }

        void Tag(OrderItem i, decimal saving)
        {
            i.Discount += Math.Min(saving, i.LineTotal - i.Discount);
            i.PromotionId = promo.Id;
        }

        void Distribute(List<(OrderItem Item, decimal Weight)> parts, decimal saving)
        {
            var total = parts.Sum(p => p.Weight);
            foreach (var (item, weight) in parts) Tag(item, total == 0 ? 0 : saving * weight / total);
        }
    }

    // ------------------------------------------------------------------
    // Kitchen routing
    // ------------------------------------------------------------------
    public static void FireNewItems(IEnumerable<OrderItem> items)
    {
        var list = items.Where(i => i.KitchenStatus == "new" && !i.IsVoid).ToList();
        if (list.Count == 0) return;
        var firstCourse = list.Min(i => i.Course);
        foreach (var i in list)
        {
            if (i.Course <= firstCourse) { i.KitchenStatus = "fired"; i.FiredAt = DateTime.UtcNow; }
            else i.KitchenStatus = "held";
        }
    }

    // ------------------------------------------------------------------
    // Payments & completion
    // ------------------------------------------------------------------
    public async Task<Order> PayAsync(Order order, List<PaymentRequest> payments)
    {
        if (order.Status is "completed" or "voided") throw new ApiException(409, "Order already closed");
        var loyaltyCfg = await settings.GetAsync("loyalty");
        var pointValue = loyaltyCfg.TryGetProperty("pointValue", out var pv) && pv.TryGetDecimal(out var pvd) ? pvd : 0.01m;
        Customer? customer = order.CustomerId is { } cid ? await db.Customers.FindAsync(cid) : null;

        var added = new List<Payment>();
        foreach (var p in payments.Where(p => p.Amount != 0))
        {
            var amount = Numbering.Money(p.Amount);
            switch (p.Method)
            {
                case "gift_card":
                {
                    var card = await db.GiftCards.FirstOrDefaultAsync(g => g.Code == p.Reference && g.IsActive)
                               ?? throw new ApiException(400, "Gift card not found", "payment_failed");
                    if (card.ExpiresAt is { } exp && exp < DateOnly.FromDateTime(DateTime.UtcNow)) throw new ApiException(400, "Gift card expired", "payment_failed");
                    if (card.Balance < amount) throw new ApiException(400, $"Gift card balance is {card.Balance:0.00}", "payment_failed");
                    card.Balance -= amount;
                    break;
                }
                case "store_credit":
                    if (customer is null) throw new ApiException(400, "Select a customer to use store credit", "payment_failed");
                    if (customer.StoreCredit < amount) throw new ApiException(400, $"Store credit available: {customer.StoreCredit:0.00}", "payment_failed");
                    customer.StoreCredit -= amount;
                    break;
                case "account":
                    if (customer is null) throw new ApiException(400, "Select a customer for an account sale", "payment_failed");
                    if (customer.AccountBalance + amount > customer.CreditLimit)
                        throw new ApiException(400, $"Credit limit exceeded (available {customer.CreditLimit - customer.AccountBalance:0.00})", "credit_limit");
                    customer.AccountBalance += amount;
                    db.CustomerLedgerEntries.Add(new CustomerLedgerEntry
                    {
                        CustomerId = customer.Id, EntryType = "charge", Amount = amount, BalanceAfter = customer.AccountBalance, Reference = order.OrderNumber,
                    });
                    break;
                case "loyalty":
                {
                    if (customer is null) throw new ApiException(400, "Select a customer to redeem points", "payment_failed");
                    var points = (int)Math.Ceiling(amount / pointValue);
                    if (customer.LoyaltyPoints < points) throw new ApiException(400, $"Not enough points ({customer.LoyaltyPoints})", "payment_failed");
                    customer.LoyaltyPoints -= points;
                    order.LoyaltyRedeemed += points;
                    break;
                }
                case "credit_note":
                {
                    var note = await db.CreditNotes.FirstOrDefaultAsync(c => c.CreditNoteNo == p.Reference && c.Status == "open")
                               ?? throw new ApiException(400, "Credit note not found", "payment_failed");
                    if (note.Balance < amount) throw new ApiException(400, $"Credit note balance is {note.Balance:0.00}", "payment_failed");
                    note.Balance -= amount;
                    if (note.Balance == 0) note.Status = "used";
                    break;
                }
            }
            var payment = new Payment
            {
                OrderId = order.Id, ShiftId = order.ShiftId, Method = p.Method, Amount = amount,
                Tendered = p.Method == "cash" ? p.Tendered ?? amount : null, Reference = p.Reference,
            };
            db.Payments.Add(payment);
            added.Add(payment);
        }

        order.PaidTotal = Numbering.Money(order.PaidTotal + added.Sum(p => p.Amount));
        var over = order.PaidTotal - order.Total;
        if (over > 0)
        {
            var cash = added.Where(p => p.Method == "cash").ToList();
            if (cash.Sum(c => c.Amount) < over) throw new ApiException(400, "Only cash payments can exceed the total", "overpayment");
            var change = over;
            foreach (var c in cash.OrderByDescending(c => c.Amount))
            {
                var give = Math.Min(change, c.Amount);
                c.ChangeGiven = give;
                c.Amount -= give;
                change -= give;
                if (change <= 0) break;
            }
            order.ChangeDue = over;
            order.PaidTotal = order.Total;
        }
        order.BalanceDue = Numbering.Money(order.Total - order.PaidTotal);

        if (order.BalanceDue <= 0) await CompleteAsync(order);
        log.Log("order.payment", "order", order.Id, new { order.OrderNumber, payments = added.Select(a => new { a.Method, a.Amount }) });
        return order;
    }

    private async Task CompleteAsync(Order order)
    {
        order.Status = "completed";
        order.CompletedAt = DateTime.UtcNow;
        var items = db.OrderItems.Local.Where(i => i.OrderId == order.Id).ToList();
        if (items.Count == 0) items = await db.OrderItems.Where(i => i.OrderId == order.Id).ToListAsync();
        var active = items.Where(i => !i.IsVoid).ToList();

        // Kitchen: counter / takeaway orders that were never sent are fired on payment
        FireNewItems(active);

        // Stock
        var productIds = active.Where(i => i.ProductId != null).Select(i => i.ProductId!.Value).Distinct().ToList();
        var products = await db.Products.Where(p => productIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        foreach (var i in active)
        {
            if (i.ProductId is not { } pid || !products.TryGetValue(pid, out var product)) continue;
            if (product.ProductType == "made_to_order")
                await stock.ConsumeRecipeAsync(pid, i.Quantity, order.BranchId, order.OrderNumber, order.UserId);
            else
                await stock.ChangeAsync(product, order.BranchId, -i.Quantity, "sale", order.OrderNumber, order.UserId, unitCost: i.Cost);
        }

        // Sold-out flags for daily-limited products
        var today = DateTime.UtcNow.Date;
        foreach (var p in products.Values.Where(p => p.DailyLimit is not null))
        {
            var soldToday = await (from oi in db.OrderItems
                                   join o in db.Orders on oi.OrderId equals o.Id
                                   where oi.ProductId == p.Id && o.CreatedAt >= today && o.Status == "completed" && !oi.IsVoid
                                   select oi.Quantity).SumAsync();
            soldToday += active.Where(i => i.ProductId == p.Id).Sum(i => i.Quantity);
            if (soldToday >= p.DailyLimit) p.SoldOut = true;
        }

        // Loyalty
        if (order.CustomerId is { } cid && await settings.GetBoolAsync("loyalty", "enabled", true))
        {
            var customer = await db.Customers.FindAsync(cid);
            if (customer is not null)
            {
                var perCurrency = await settings.GetDecimalAsync("loyalty", "pointsPerCurrency", 1);
                var tier = customer.TierId is { } tid ? await db.LoyaltyTiers.FindAsync(tid) : null;
                var payments = db.Payments.Local.Where(p => p.OrderId == order.Id).ToList();
                var eligible = order.Total - order.Tip - payments.Where(p => p.Method is "loyalty" or "gift_card" or "store_credit").Sum(p => p.Amount);
                var earned = (int)Math.Floor(Math.Max(0, eligible) * perCurrency * (tier?.PointsMultiplier ?? 1));
                customer.LoyaltyPoints += earned;
                order.LoyaltyEarned = earned;
                var newTier = await db.LoyaltyTiers.Where(t => t.MinPoints <= customer.LoyaltyPoints).OrderByDescending(t => t.MinPoints).FirstOrDefaultAsync();
                if (newTier is not null && (tier is null || newTier.MinPoints > tier.MinPoints)) customer.TierId = newTier.Id;
            }
        }

        if (order.CouponCode is { } code)
        {
            var coupon = await db.Coupons.FirstOrDefaultAsync(c => c.Code == code);
            if (coupon is not null) coupon.UsedCount++;
        }

        // Shift totals
        if (order.ShiftId is { } sid)
        {
            var shift = await db.Shifts.FindAsync(sid);
            if (shift is not null)
            {
                foreach (var p in db.Payments.Local.Where(p => p.OrderId == order.Id && p.Status == "captured"))
                {
                    if (p.Method == "cash") shift.CashSales += p.Amount;
                    else if (p.Method == "card") shift.CardSales += p.Amount;
                    else shift.OtherSales += p.Amount;
                }
            }
        }

        // Release table
        if (order.TableId is { } tableId)
        {
            var table = await db.DiningTables.FindAsync(tableId);
            if (table is not null && table.CurrentOrderId == order.Id) { table.CurrentOrderId = null; table.Status = "cleaning"; }
        }

        log.Log("order.complete", "order", order.Id, new { order.OrderNumber, order.Total });
    }

    public async Task VoidAsync(Order order, string reason)
    {
        await ApproveAsync(Permissions.PosVoid, "void_order", order.OrderNumber);
        if (order.Status == "completed") throw new ApiException(409, "Completed orders must be refunded, not voided");
        var payments = await db.Payments.Where(p => p.OrderId == order.Id && p.Status == "captured").ToListAsync();
        if (payments.Count > 0) throw new ApiException(409, "Refund the payments on this order before voiding it");
        order.Status = "voided";
        order.VoidReason = reason;
        await db.OrderItems.Where(i => i.OrderId == order.Id).ForEachAsync(i => { i.IsVoid = true; i.VoidReason = reason; });
        if (order.TableId is { } tid)
        {
            var table = await db.DiningTables.FindAsync(tid);
            if (table is not null && table.CurrentOrderId == order.Id) { table.CurrentOrderId = null; table.Status = "available"; }
        }
        log.Log("order.void", "order", order.Id, new { order.OrderNumber, reason });
    }

    /// <summary>Recalculate totals after items are moved between orders (split / merge).</summary>
    public async Task RepriceAsync(Order order)
    {
        var items = await db.OrderItems.Where(i => i.OrderId == order.Id && !i.IsVoid).ToListAsync();
        foreach (var i in db.OrderItems.Local.Where(i => i.OrderId == order.Id && !i.IsVoid && !items.Contains(i))) items.Add(i);
        var subtotal = items.Sum(i => i.LineTotal);
        var discount = items.Sum(i => i.Discount);
        var tax = items.Sum(i => i.TaxAmount);
        var taxRates = await db.TaxRates.ToListAsync();
        var exclusive = items.Where(i => taxRates.Any(t => t.Rate == i.TaxRate && !t.IsInclusive && t.Rate > 0)).Sum(i => i.TaxAmount);
        var charges = await db.ServiceCharges.Where(s => s.IsActive).ToListAsync();
        var serviceRate = charges.Where(c => c.OrderTypes.Length == 0 || c.OrderTypes.Contains(order.OrderType)).Sum(c => c.Rate);
        order.Subtotal = subtotal;
        order.DiscountTotal = discount;
        order.TaxTotal = tax;
        order.ServiceCharge = Numbering.Money((subtotal - discount) * serviceRate);
        order.Total = Numbering.Money(subtotal - discount + exclusive + order.ServiceCharge + order.Tip);
        order.BalanceDue = Numbering.Money(order.Total - order.PaidTotal);
    }
}
