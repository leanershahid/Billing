using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Controllers;

// =====================================================================
// Bakery: recipe costing, production planning, waste, preorders, labels
// =====================================================================
[ApiController]
[Route("api/bakery")]
[Authorize]
public class BakeryController(AppDbContext db, StockService stock, NotificationService notify, ActivityLogger log) : ControllerBase
{
    private async Task<Guid> Branch(Guid? branchId) =>
        branchId ?? User.BranchId() ?? await db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).FirstAsync();

    /// <summary>Recipe cost: ingredients (with waste), batch cost incl. labour/overhead, per-item cost and margin.</summary>
    [HttpGet("recipes/{id:guid}/cost")]
    public async Task<IActionResult> RecipeCost(Guid id) => Ok(await CostRecipe(id));

    [HttpGet("recipes/costs")]
    public async Task<IActionResult> AllCosts()
    {
        var ids = await db.Recipes.Select(r => r.Id).ToListAsync();
        var list = new List<object>();
        foreach (var id in ids) list.Add(await CostRecipe(id));
        return Ok(list);
    }

    private async Task<object> CostRecipe(Guid id)
    {
        var recipe = await db.Recipes.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id) ?? throw new ApiException(404, "Recipe not found");
        var product = await db.Products.AsNoTracking().FirstAsync(p => p.Id == recipe.ProductId);
        var lines = await (from i in db.RecipeItems.AsNoTracking()
                           join p in db.Products on i.IngredientId equals p.Id
                           join u in db.Units on p.UnitId equals u.Id into uj
                           from u in uj.DefaultIfEmpty()
                           where i.RecipeId == id
                           select new { i.Id, i.IngredientId, ingredient = p.Name, unit = u != null ? u.Abbreviation : "", i.Quantity, i.WastePercent, unitCost = p.Cost })
            .ToListAsync();
        var ingredients = lines.Select(l => new { l.Id, l.IngredientId, l.ingredient, l.unit, l.Quantity, l.WastePercent, l.unitCost, cost = Math.Round(l.Quantity * (1 + l.WastePercent / 100) * l.unitCost, 4) }).ToList();
        var ingredientCost = ingredients.Sum(i => i.cost);
        var batchCost = ingredientCost + recipe.LaborCost + recipe.OverheadCost;
        var perItem = recipe.YieldQty > 0 ? batchCost / recipe.YieldQty : batchCost;
        return new
        {
            recipe, product = new { product.Id, product.Name, product.Price, product.Cost },
            ingredients, ingredientCost = Math.Round(ingredientCost, 2), batchCost = Math.Round(batchCost, 2), perItemCost = Math.Round(perItem, 4),
            margin = product.Price > 0 ? Math.Round((product.Price - perItem) / product.Price * 100, 1) : 0,
        };
    }

    /// <summary>Copy the calculated per-item cost onto the finished product.</summary>
    [HttpPost("recipes/{id:guid}/apply-cost")]
    [RequirePermission(Permissions.BakeryManage)]
    public async Task<IActionResult> ApplyCost(Guid id)
    {
        var recipe = await db.Recipes.FindAsync(id) ?? throw new ApiException(404, "Recipe not found");
        var items = await db.RecipeItems.Where(i => i.RecipeId == id).ToListAsync();
        decimal cost = recipe.LaborCost + recipe.OverheadCost;
        foreach (var i in items)
            cost += i.Quantity * (1 + i.WastePercent / 100) * (await db.Products.Where(p => p.Id == i.IngredientId).Select(p => p.Cost).FirstAsync());
        var product = await db.Products.FindAsync(recipe.ProductId)!;
        product!.Cost = Math.Round(cost / Math.Max(recipe.YieldQty, 1), 4);
        await db.SaveChangesAsync();
        return Ok(product);
    }

    /// <summary>Suggested production for a date: avg sales of the same weekday over 4 weeks + preorders due − stock on hand.</summary>
    [HttpGet("production/suggest")]
    public async Task<IActionResult> Suggest([FromQuery] DateOnly date, [FromQuery] Guid? branchId)
    {
        var branch = await Branch(branchId);
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && p.ProductType == "prepared").ToListAsync();
        var ids = products.Select(p => p.Id).ToList();
        var days = Enumerable.Range(1, 4).Select(w => date.AddDays(-7 * w)).ToList();
        var fromDate = days.Min().ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var sales = await (from i in db.OrderItems.AsNoTracking()
                           join o in db.Orders on i.OrderId equals o.Id
                           where o.BranchId == branch && o.Status == "completed" && o.CreatedAt >= fromDate && ids.Contains(i.ProductId!.Value) && !i.IsVoid
                           select new { i.ProductId, i.Quantity, o.CreatedAt }).ToListAsync();
        var dayFrom = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var dayTo = dayFrom.AddDays(1);
        var preorders = await db.AdvanceOrders.AsNoTracking().Where(a => a.DueAt >= dayFrom && a.DueAt < dayTo && a.Status != "cancelled").ToListAsync();
        var preorderQty = new Dictionary<Guid, decimal>();
        foreach (var a in preorders)
            foreach (var line in Json.Deserialize<List<AdvanceLine>>(a.Items) ?? [])
                if (line.ProductId is { } pid) preorderQty[pid] = preorderQty.GetValueOrDefault(pid) + line.Quantity;
        var stockLevels = await db.StockLevels.AsNoTracking().Where(s => s.BranchId == branch && ids.Contains(s.ProductId))
            .GroupBy(s => s.ProductId).Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) }).ToDictionaryAsync(x => x.Key, x => x.Qty);

        var rows = products.Select(p =>
        {
            var avg = days.Select(d => sales.Where(s => s.ProductId == p.Id && DateOnly.FromDateTime(s.CreatedAt) == d).Sum(s => s.Quantity)).Average();
            var pre = preorderQty.GetValueOrDefault(p.Id);
            var onHand = Math.Max(0, stockLevels.GetValueOrDefault(p.Id));
            var suggested = Math.Max(0, Math.Ceiling(avg + pre - (p.ShelfLifeDays > 1 ? onHand : 0)));
            if (p.DailyLimit is { } lim) suggested = Math.Min(suggested, lim + pre);
            return new { productId = p.Id, p.Name, averageSales = Math.Round(avg, 1), preorders = pre, onHand, suggested };
        }).OrderByDescending(r => r.suggested).ToList();
        return Ok(rows);
    }

    public record AdvanceLine(Guid? ProductId, string? Name, decimal Quantity, decimal Price);
    public record PlanLine(Guid ProductId, decimal PlannedQty);
    public record PlanRequest(DateOnly PlanDate, Guid? BranchId, string? Notes, List<PlanLine> Items);

    [HttpPost("production")]
    [RequirePermission(Permissions.BakeryManage)]
    public async Task<IActionResult> CreatePlan(PlanRequest req)
    {
        var plan = new ProductionPlan { PlanNo = Numbering.Next("PRD"), BranchId = await Branch(req.BranchId), PlanDate = req.PlanDate, Notes = req.Notes, UserId = User.UserId() };
        db.ProductionPlans.Add(plan);
        foreach (var l in req.Items.Where(l => l.PlannedQty > 0))
            db.ProductionItems.Add(new ProductionItem { PlanId = plan.Id, ProductId = l.ProductId, PlannedQty = l.PlannedQty });
        log.Log("production.plan", "production_plan", plan.Id, new { plan.PlanNo, plan.PlanDate });
        await db.SaveChangesAsync();
        return Ok(plan);
    }

    /// <summary>Prep list (per product with scaled recipe) and ingredient picking list (aggregated, vs stock).</summary>
    [HttpGet("production/{id:guid}/lists")]
    public async Task<IActionResult> Lists(Guid id)
    {
        var plan = await db.ProductionPlans.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id) ?? throw new ApiException(404, "Plan not found");
        var items = await (from i in db.ProductionItems.AsNoTracking() join p in db.Products on i.ProductId equals p.Id
                           where i.PlanId == id select new { item = i, product = p.Name }).ToListAsync();
        var productIds = items.Select(i => i.item.ProductId).ToList();
        var recipes = await db.Recipes.AsNoTracking().Where(r => productIds.Contains(r.ProductId)).ToListAsync();
        var recipeIds = recipes.Select(r => r.Id).ToList();
        var recipeItems = await (from ri in db.RecipeItems.AsNoTracking()
                                 join p in db.Products on ri.IngredientId equals p.Id
                                 join u in db.Units on p.UnitId equals u.Id into uj
                                 from u in uj.DefaultIfEmpty()
                                 where recipeIds.Contains(ri.RecipeId)
                                 select new { ri.RecipeId, ri.IngredientId, ingredient = p.Name, unit = u != null ? u.Abbreviation : "", ri.Quantity, ri.WastePercent }).ToListAsync();
        var stockLevels = await db.StockLevels.AsNoTracking().Where(s => s.BranchId == plan.BranchId)
            .GroupBy(s => s.ProductId).Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) }).ToDictionaryAsync(x => x.Key, x => x.Qty);

        var prep = items.Select(i =>
        {
            var recipe = recipes.FirstOrDefault(r => r.ProductId == i.item.ProductId);
            var factor = recipe is null ? 0 : i.item.PlannedQty / Math.Max(recipe.YieldQty, 1);
            return new
            {
                i.item.Id, i.item.ProductId, i.product, i.item.PlannedQty, i.item.ProducedQty, i.item.Status,
                recipe = recipe?.Name, batches = Math.Round(factor, 2), instructions = recipe?.Instructions, prepMinutes = recipe?.PrepMinutes,
                ingredients = recipe is null ? [] : recipeItems.Where(r => r.RecipeId == recipe.Id)
                    .Select(r => new { r.ingredient, r.unit, quantity = Math.Round(r.Quantity * (1 + r.WastePercent / 100) * factor, 3) }).ToList(),
            };
        }).ToList();

        var picking = prep.SelectMany(p => p.ingredients.Select(x => new { x.ingredient, x.unit, x.quantity }))
            .GroupBy(x => new { x.ingredient, x.unit })
            .Select(g =>
            {
                var ingId = recipeItems.First(r => r.ingredient == g.Key.ingredient).IngredientId;
                var need = g.Sum(x => x.quantity);
                var have = stockLevels.GetValueOrDefault(ingId);
                return new { g.Key.ingredient, g.Key.unit, required = need, inStock = have, shortfall = Math.Max(0, need - have) };
            }).OrderBy(x => x.ingredient).ToList();
        return Ok(new { plan, prep, picking });
    }

    public record ProduceLine(Guid ItemId, decimal ProducedQty, decimal? LossQty);

    /// <summary>Record production: finished goods into stock, ingredients consumed, production losses as waste.</summary>
    [HttpPost("production/{id:guid}/produce")]
    [RequirePermission(Permissions.BakeryManage)]
    public async Task<IActionResult> Produce(Guid id, List<ProduceLine> lines)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var plan = await db.ProductionPlans.FindAsync(id) ?? throw new ApiException(404, "Plan not found");
        var items = await db.ProductionItems.Where(i => i.PlanId == id).ToListAsync();
        foreach (var line in lines)
        {
            var item = items.FirstOrDefault(i => i.Id == line.ItemId) ?? throw new ApiException(404, "Plan line not found");
            var product = await db.Products.FindAsync(item.ProductId) ?? throw new ApiException(404, "Product not found");
            var total = line.ProducedQty + (line.LossQty ?? 0);
            if (total <= 0) continue;
            await stock.ConsumeRecipeAsync(product.Id, total, plan.BranchId, plan.PlanNo, User.UserId());
            await stock.ChangeAsync(product, plan.BranchId, line.ProducedQty, "production", plan.PlanNo, User.UserId());
            if (line.LossQty is > 0)
                db.WasteRecords.Add(new WasteRecord { BranchId = plan.BranchId, ProductId = product.Id, Quantity = line.LossQty.Value, WasteType = "production_loss", UnitCost = product.Cost, TotalCost = Numbering.Money(line.LossQty.Value * product.Cost), Reason = plan.PlanNo, UserId = User.UserId() });
            item.ProducedQty += line.ProducedQty;
            item.Status = item.ProducedQty >= item.PlannedQty ? "done" : "in_progress";
            if (product.SoldOut && line.ProducedQty > 0) product.SoldOut = false;
        }
        plan.Status = items.All(i => i.Status == "done") ? "completed" : "in_progress";
        log.Log("production.record", "production_plan", plan.Id, new { plan.PlanNo, lines });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(plan);
    }

    public record WasteRequest(Guid ProductId, Guid? BranchId, decimal Quantity, string WasteType, string? Reason);

    [HttpPost("waste")]
    [RequirePermission(Permissions.InventoryView)]
    public async Task<IActionResult> Waste(WasteRequest req)
    {
        var branch = await Branch(req.BranchId);
        var product = await db.Products.FindAsync(req.ProductId) ?? throw new ApiException(404, "Product not found");
        var w = new WasteRecord { BranchId = branch, ProductId = product.Id, Quantity = req.Quantity, WasteType = req.WasteType, UnitCost = product.Cost, TotalCost = Numbering.Money(req.Quantity * product.Cost), Reason = req.Reason, UserId = User.UserId() };
        db.WasteRecords.Add(w);
        if (product.ProductType == "made_to_order") await stock.ConsumeRecipeAsync(product.Id, req.Quantity, branch, "WASTE", User.UserId(), "waste");
        else await stock.ChangeAsync(product, branch, -req.Quantity, "waste", "WASTE", User.UserId(), $"{req.WasteType}: {req.Reason}");
        log.Log("waste.record", "waste_record", w.Id, req);
        await db.SaveChangesAsync();
        return Ok(w);
    }

    public record EodRequest(decimal Percent, List<Guid>? ProductIds, List<Guid>? CategoryIds, int HoursValid = 3);

    /// <summary>End-of-day markdown on remaining fresh products (creates a time-boxed promotion).</summary>
    [HttpPost("end-of-day-discount")]
    [RequirePermission(Permissions.PromotionsManage)]
    public async Task<IActionResult> EndOfDay(EodRequest req)
    {
        var ids = req.ProductIds ?? [];
        if (ids.Count == 0 && (req.CategoryIds ?? []).Count == 0)
        {
            var branch = await Branch(null);
            ids = await (from s in db.StockLevels join p in db.Products on s.ProductId equals p.Id
                         where s.BranchId == branch && p.ProductType == "prepared" && s.Quantity > 0 select p.Id).Distinct().ToListAsync();
        }
        var promo = new Promotion
        {
            Name = $"End of day {req.Percent:0}% off – {DateTime.Now:MMM d}", PromoType = "percent_off", DiscountValue = req.Percent,
            ProductIds = ids.ToArray(), CategoryIds = (req.CategoryIds ?? []).ToArray(), StartAt = DateTime.UtcNow, EndAt = DateTime.UtcNow.AddHours(req.HoursValid), Priority = 100,
        };
        db.Promotions.Add(promo);
        log.Log("promotion.end_of_day", "promotion", promo.Id, req);
        await db.SaveChangesAsync();
        return Ok(promo);
    }

    // ---------------- Advance orders ----------------
    [HttpGet("advance-orders/calendar")]
    public async Task<IActionResult> Calendar([FromQuery] DateTime from, [FromQuery] DateTime to)
    {
        var f = DateTime.SpecifyKind(from, DateTimeKind.Utc); var t = DateTime.SpecifyKind(to, DateTimeKind.Utc);
        return Ok(await db.AdvanceOrders.AsNoTracking().Where(a => a.DueAt >= f && a.DueAt < t).OrderBy(a => a.DueAt).ToListAsync());
    }

    public record StatusRequest(string? Status, string? ProductionStatus);

    [HttpPost("advance-orders/{id:guid}/status")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> AdvanceStatus(Guid id, StatusRequest req)
    {
        var a = await db.AdvanceOrders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        if (req.Status is not null) a.Status = req.Status;
        if (req.ProductionStatus is not null) a.ProductionStatus = req.ProductionStatus;
        if (a.Status == "ready" || a.ProductionStatus == "done")
        {
            a.Status = a.Status == "completed" ? a.Status : "ready";
            await notify.SendAsync(a.CustomerId, null, "sms", a.Phone, "Order ready",
                $"Hi {a.CustomerName}, your {a.OrderKind} order {a.OrderNo} is ready for {a.Fulfillment}. Balance due: {a.BalanceDue:0.00}");
        }
        await db.SaveChangesAsync();
        return Ok(a);
    }

    [HttpPost("advance-orders/{id:guid}/remind")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Remind(Guid id)
    {
        var a = await db.AdvanceOrders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        await notify.SendAsync(a.CustomerId, null, "sms", a.Phone, "Pickup reminder",
            $"Reminder: your order {a.OrderNo} is due {a.DueAt.ToLocalTime():ddd MMM d, h:mm tt}. Balance due {a.BalanceDue:0.00}.");
        a.ReminderSent = true;
        await db.SaveChangesAsync();
        return Ok(a);
    }

    /// <summary>Reminders for everything due in the next N hours that hasn't been reminded.</summary>
    [HttpPost("advance-orders/remind-due")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> RemindDue([FromQuery] int hours = 24)
    {
        var until = DateTime.UtcNow.AddHours(hours);
        var due = await db.AdvanceOrders.Where(a => !a.ReminderSent && a.DueAt <= until && a.DueAt >= DateTime.UtcNow && a.Status != "cancelled" && a.Status != "completed").ToListAsync();
        foreach (var a in due)
        {
            await notify.SendAsync(a.CustomerId, null, "sms", a.Phone, "Pickup reminder", $"Reminder: order {a.OrderNo} is due {a.DueAt.ToLocalTime():ddd h:mm tt}.");
            a.ReminderSent = true;
        }
        await db.SaveChangesAsync();
        return Ok(new { sent = due.Count });
    }

    public record CompleteAdvance(string PaymentMethod, string? Reference);

    /// <summary>Hand over a preorder: converts to a completed sale, recording the deposit and collecting the balance.</summary>
    [HttpPost("advance-orders/{id:guid}/complete")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> CompleteAdvanceOrder(Guid id, CompleteAdvance req, [FromServices] OrderService orders)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var a = await db.AdvanceOrders.FindAsync(id) ?? throw new ApiException(404, "Order not found");
        if (a.Status == "completed") throw new ApiException(409, "Already completed");
        var lines = Json.Deserialize<List<AdvanceLine>>(a.Items) ?? [];
        var request = new OrderRequest
        {
            BranchId = a.BranchId, CustomerId = a.CustomerId, Channel = "preorder", OrderType = a.Fulfillment == "delivery" ? "delivery" : "pickup",
            CustomerName = a.CustomerName, CustomerPhone = a.Phone, DeliveryAddress = a.DeliveryAddress, AgeVerified = true, NoPromotions = true,
            Notes = $"Preorder {a.OrderNo}" + (a.CakeMessage is null ? "" : $" – message: {a.CakeMessage}"),
            Items = lines.Select(l => new OrderLineRequest { ProductId = l.ProductId, Name = l.Name, Quantity = l.Quantity, UnitPrice = l.Price }).ToList(),
        };
        if (request.Items.Count == 0) request.Items.Add(new OrderLineRequest { Name = $"{a.OrderKind} order {a.OrderNo}", Quantity = 1, UnitPrice = a.Total });
        var order = await orders.SaveAsync(request, online: true);
        var payments = new List<PaymentRequest>();
        if (a.Deposit > 0) payments.Add(new PaymentRequest("deposit", Math.Min(a.Deposit, order.Total), null, a.OrderNo));
        var balance = order.Total - Math.Min(a.Deposit, order.Total);
        if (balance > 0) payments.Add(new PaymentRequest(req.PaymentMethod, balance, null, req.Reference));
        await orders.PayAsync(order, payments);
        a.Status = "completed";
        a.BalanceDue = 0;
        a.SaleOrderId = order.Id;
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(await orders.GetDetailAsync(order.Id));
    }

    /// <summary>Data for product / shelf labels: ingredients, allergens, dates, price, barcode.</summary>
    [HttpPost("labels")]
    public async Task<IActionResult> Labels(List<Guid> productIds)
    {
        var products = await db.Products.AsNoTracking().Where(p => productIds.Contains(p.Id)).ToListAsync();
        var units = await db.Units.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.Abbreviation);
        var today = DateOnly.FromDateTime(DateTime.Now);
        return Ok(products.Select(p => new
        {
            p.Id, p.Name, p.Price, p.MemberPrice, p.Barcode, p.PluCode, p.Sku, p.Allergens, p.IngredientsText,
            unit = p.UnitId is { } u && units.TryGetValue(u, out var a) ? a : "",
            packedOn = today, bestBefore = p.ShelfLifeDays is { } d ? today.AddDays(d) : (DateOnly?)null,
        }));
    }
}

// =====================================================================
// Kitchen display & restaurant floor
// =====================================================================
[ApiController]
[Route("api/kitchen")]
[Authorize]
[RequirePermission(Permissions.KitchenView)]
public class KitchenController(AppDbContext db, ActivityLogger log) : ControllerBase
{
    /// <summary>Open tickets for the kitchen display, grouped by order, optionally filtered by station.</summary>
    [HttpGet("tickets")]
    public async Task<IActionResult> Tickets([FromQuery] Guid? stationId, [FromQuery] bool includeReady = true)
    {
        var statuses = includeReady ? new[] { "fired", "preparing", "ready", "held" } : ["fired", "preparing", "held"];
        var since = DateTime.UtcNow.AddHours(-12);
        var items = await db.OrderItems.AsNoTracking()
            .Where(i => statuses.Contains(i.KitchenStatus) && !i.IsVoid && i.CreatedAt >= since && (stationId == null || i.KitchenStationId == stationId))
            .ToListAsync();
        var orderIds = items.Select(i => i.OrderId).Distinct().ToList();
        var orders = await db.Orders.AsNoTracking().Where(o => orderIds.Contains(o.Id)).ToDictionaryAsync(o => o.Id);
        var tables = await db.DiningTables.AsNoTracking().ToDictionaryAsync(t => t.Id, t => t.Name);
        var tickets = items.GroupBy(i => i.OrderId).Select(g =>
        {
            var o = orders[g.Key];
            return new
            {
                orderId = o.Id, o.OrderNumber, o.OrderType, o.Channel, o.Notes, o.CustomerName,
                table = o.TableId is { } t && tables.TryGetValue(t, out var n) ? n : null,
                firedAt = g.Where(i => i.FiredAt != null).Min(i => i.FiredAt),
                items = g.OrderBy(i => i.Course).ThenBy(i => i.CreatedAt).ToList(),
            };
        }).OrderBy(t => t.firedAt).ToList();
        return Ok(tickets);
    }

    public record ItemStatus(string Status);

    [HttpPost("items/{id:guid}/status")]
    public async Task<IActionResult> SetItemStatus(Guid id, ItemStatus req)
    {
        var item = await db.OrderItems.FindAsync(id) ?? throw new ApiException(404, "Item not found");
        item.KitchenStatus = req.Status;
        if (req.Status == "ready") item.ReadyAt = DateTime.UtcNow;
        if (req.Status == "fired") item.FiredAt ??= DateTime.UtcNow;
        await db.SaveChangesAsync();
        return Ok(item);
    }

    /// <summary>Bump a whole ticket (all fired items → ready, or ready → served).</summary>
    [HttpPost("orders/{orderId:guid}/bump")]
    public async Task<IActionResult> Bump(Guid orderId, [FromQuery] Guid? stationId)
    {
        var items = await db.OrderItems.Where(i => i.OrderId == orderId && !i.IsVoid && (stationId == null || i.KitchenStationId == stationId)).ToListAsync();
        var anyCooking = items.Any(i => i.KitchenStatus is "fired" or "preparing");
        foreach (var i in items)
        {
            if (anyCooking && i.KitchenStatus is "fired" or "preparing") { i.KitchenStatus = "ready"; i.ReadyAt = DateTime.UtcNow; }
            else if (!anyCooking && i.KitchenStatus == "ready") i.KitchenStatus = "served";
        }
        var order = await db.Orders.FindAsync(orderId);
        if (order is not null && order.Channel != "pos" && items.All(i => i.KitchenStatus is "ready" or "served" or "none"))
            order.FulfillmentStatus = "ready";
        log.Log("kitchen.bump", "order", orderId);
        await db.SaveChangesAsync();
        return Ok(items);
    }
}

[ApiController]
[Route("api/restaurant")]
[Authorize]
public class RestaurantController(AppDbContext db) : ControllerBase
{
    /// <summary>Floor plan with live table state, open check totals and seated time.</summary>
    [HttpGet("floors")]
    public async Task<IActionResult> Floors([FromQuery] Guid? branchId)
    {
        var floors = await db.Floors.AsNoTracking().Where(f => branchId == null || f.BranchId == branchId).OrderBy(f => f.SortOrder).ToListAsync();
        var floorIds = floors.Select(f => f.Id).ToList();
        var tables = await db.DiningTables.AsNoTracking().Where(t => floorIds.Contains(t.FloorId)).OrderBy(t => t.Name).ToListAsync();
        var orderIds = tables.Where(t => t.CurrentOrderId != null).Select(t => t.CurrentOrderId!.Value).ToList();
        var orders = await db.Orders.AsNoTracking().Where(o => orderIds.Contains(o.Id)).ToDictionaryAsync(o => o.Id);
        var now = DateTime.UtcNow;
        var reservations = await db.Reservations.AsNoTracking()
            .Where(r => r.Status == "booked" && r.ReservedAt >= now.AddHours(-1) && r.ReservedAt <= now.AddHours(12)).ToListAsync();
        return Ok(floors.Select(f => new
        {
            floor = f,
            tables = tables.Where(t => t.FloorId == f.Id).Select(t => new
            {
                table = t,
                order = t.CurrentOrderId is { } oid && orders.TryGetValue(oid, out var o) ? new { o.Id, o.OrderNumber, o.Total, o.Guests, o.CreatedAt, minutes = (int)(now - o.CreatedAt).TotalMinutes } : null,
                nextReservation = reservations.Where(r => r.TableId == t.Id).OrderBy(r => r.ReservedAt).FirstOrDefault(),
            }),
        }));
    }

    public record TableStatus(string Status);

    [HttpPost("tables/{id:guid}/status")]
    public async Task<IActionResult> SetStatus(Guid id, TableStatus req)
    {
        var t = await db.DiningTables.FindAsync(id) ?? throw new ApiException(404, "Table not found");
        t.Status = req.Status;
        await db.SaveChangesAsync();
        return Ok(t);
    }

    [HttpPost("reservations/{id:guid}/seat")]
    [RequirePermission(Permissions.PosSell)]
    public async Task<IActionResult> Seat(Guid id)
    {
        var r = await db.Reservations.FindAsync(id) ?? throw new ApiException(404, "Reservation not found");
        r.Status = "seated";
        if (r.TableId is { } tid && await db.DiningTables.FindAsync(tid) is { } t) t.Status = "occupied";
        await db.SaveChangesAsync();
        return Ok(r);
    }
}
