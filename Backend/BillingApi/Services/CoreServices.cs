using System.Security.Claims;
using System.Text.Json;
using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Services;

public static class Numbering
{
    private static int _counter = Random.Shared.Next(100, 999);

    /// <summary>Readable, sortable document number, e.g. INV-261209-143012-417.</summary>
    public static string Next(string prefix)
    {
        var n = Interlocked.Increment(ref _counter) % 1000;
        return $"{prefix}-{DateTime.UtcNow:yyMMdd-HHmmss}-{n:000}";
    }

    public static decimal Money(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);
}

public static class Json
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);
    public static string Serialize(object? value) => JsonSerializer.Serialize(value, Options);
    public static T? Deserialize<T>(string? json) => string.IsNullOrWhiteSpace(json) ? default : JsonSerializer.Deserialize<T>(json, Options);
}

public class SettingsService(AppDbContext db)
{
    public async Task<JsonElement> GetAsync(string key)
    {
        var s = await db.Settings.AsNoTracking().FirstOrDefaultAsync(x => x.Key == key);
        return JsonDocument.Parse(s?.Value ?? "{}").RootElement.Clone();
    }

    public async Task<decimal> GetDecimalAsync(string key, string prop, decimal fallback)
    {
        var el = await GetAsync(key);
        return el.TryGetProperty(prop, out var v) && v.TryGetDecimal(out var d) ? d : fallback;
    }

    public async Task<bool> GetBoolAsync(string key, string prop, bool fallback)
    {
        var el = await GetAsync(key);
        return el.TryGetProperty(prop, out var v) && v.ValueKind is JsonValueKind.True or JsonValueKind.False ? v.GetBoolean() : fallback;
    }
}

public class ActivityLogger(AppDbContext db, IHttpContextAccessor http)
{
    public void Log(string action, string? entity = null, object? entityId = null, object? details = null)
    {
        var user = http.HttpContext?.User ?? new ClaimsPrincipal();
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = user.UserId(),
            UserName = user.UserName(),
            BranchId = user.BranchId(),
            Action = action,
            Entity = entity,
            EntityId = entityId?.ToString(),
            Details = details is null ? null : Json.Serialize(details),
        });
    }
}

/// <summary>All stock changes go through here so levels, batches and movements stay consistent.</summary>
public class StockService(AppDbContext db)
{
    public async Task<StockLevel> GetLevelAsync(Guid productId, Guid branchId)
    {
        var level = db.StockLevels.Local.FirstOrDefault(l => l.ProductId == productId && l.BranchId == branchId && l.StorageLocationId == null)
                    ?? await db.StockLevels.FirstOrDefaultAsync(l => l.ProductId == productId && l.BranchId == branchId && l.StorageLocationId == null);
        if (level is null)
        {
            level = new StockLevel { ProductId = productId, BranchId = branchId, Quantity = 0 };
            db.StockLevels.Add(level);
        }
        return level;
    }

    /// <summary>Apply a signed quantity change. Negative quantities consume batches first-expiry-first-out.</summary>
    public async Task ChangeAsync(Product product, Guid branchId, decimal quantity, string type, string? reference,
        Guid? userId, string? reason = null, decimal? unitCost = null, string? batchNo = null, DateOnly? expiry = null)
    {
        if (!product.IsStockTracked || quantity == 0) return;

        var level = await GetLevelAsync(product.Id, branchId);
        level.Quantity += quantity;
        level.UpdatedAt = DateTime.UtcNow;

        Guid? batchId = null;
        if (product.TrackBatches || product.TrackExpiry)
        {
            if (quantity > 0)
            {
                var batch = new StockBatch
                {
                    ProductId = product.Id, BranchId = branchId, Quantity = quantity, Cost = unitCost ?? product.Cost,
                    BatchNo = batchNo ?? $"B-{DateTime.UtcNow:yyMMddHHmm}",
                    ExpiryDate = expiry ?? (product.ShelfLifeDays is { } d ? DateOnly.FromDateTime(DateTime.UtcNow.AddDays(d)) : null),
                };
                db.StockBatches.Add(batch);
                batchId = batch.Id;
            }
            else
            {
                var remaining = -quantity;
                var batches = await db.StockBatches
                    .Where(b => b.ProductId == product.Id && b.BranchId == branchId && b.Quantity > 0)
                    .OrderBy(b => b.ExpiryDate == null).ThenBy(b => b.ExpiryDate).ThenBy(b => b.ReceivedAt)
                    .ToListAsync();
                foreach (var b in batches)
                {
                    if (remaining <= 0) break;
                    var take = Math.Min(b.Quantity, remaining);
                    b.Quantity -= take;
                    remaining -= take;
                    batchId ??= b.Id;
                }
            }
        }

        db.StockMovements.Add(new StockMovement
        {
            ProductId = product.Id, BranchId = branchId, MovementType = type, Quantity = quantity,
            UnitCost = unitCost ?? product.Cost, Reference = reference, Reason = reason, UserId = userId, BatchId = batchId,
        });
    }

    /// <summary>Consume recipe ingredients for a quantity of finished product.</summary>
    public async Task ConsumeRecipeAsync(Guid productId, decimal quantity, Guid branchId, string reference, Guid? userId, string type = "consumption")
    {
        var recipe = await db.Recipes.AsNoTracking().FirstOrDefaultAsync(r => r.ProductId == productId);
        if (recipe is null || recipe.YieldQty <= 0) return;
        var items = await db.RecipeItems.AsNoTracking().Where(i => i.RecipeId == recipe.Id).ToListAsync();
        var ingredientIds = items.Select(i => i.IngredientId).ToList();
        var ingredients = await db.Products.Where(p => ingredientIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        foreach (var item in items)
        {
            if (!ingredients.TryGetValue(item.IngredientId, out var ingredient)) continue;
            var qty = item.Quantity * (1 + item.WastePercent / 100m) * quantity / recipe.YieldQty;
            await ChangeAsync(ingredient, branchId, -qty, type, reference, userId);
        }
    }
}
