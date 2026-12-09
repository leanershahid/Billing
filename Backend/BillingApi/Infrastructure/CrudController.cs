using System.Linq.Expressions;
using System.Reflection;
using BillingApi.Data;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Infrastructure;

public record PagedResult<T>(List<T> Items, int Total, int Page, int PageSize);

/// <summary>
/// Generic REST resource: GET list (search, equality filters, sort, paging), GET by id,
/// POST, PUT, DELETE. Writes require <see cref="WritePermission"/>.
///   GET /api/products?search=milk&amp;categoryId=...&amp;sort=-createdAt&amp;page=1&amp;pageSize=50
/// </summary>
[ApiController]
[Authorize]
public abstract class CrudController<T>(AppDbContext db, ActivityLogger log) : ControllerBase where T : BaseEntity
{
    protected readonly AppDbContext Db = db;
    protected readonly ActivityLogger Log = log;
    protected virtual string? ReadPermission => null;
    protected abstract string WritePermission { get; }
    protected virtual string DefaultSort => "-createdAt";

    private static readonly PropertyInfo[] Props = typeof(T).GetProperties(BindingFlags.Public | BindingFlags.Instance)
        .Where(p => p.CanWrite).ToArray();

    [HttpGet]
    public virtual async Task<ActionResult<PagedResult<T>>> List(
        [FromQuery] string? search, [FromQuery] string? sort, [FromQuery] int page = 1, [FromQuery] int pageSize = 100)
    {
        Guard(ReadPermission);
        IQueryable<T> q = Db.Set<T>().AsNoTracking();
        q = ApplyFilters(q, Request.Query);
        if (!string.IsNullOrWhiteSpace(search)) q = ApplySearch(q, search.Trim());
        var total = await q.CountAsync();
        q = ApplySort(q, sort ?? DefaultSort);
        pageSize = Math.Clamp(pageSize, 1, 1000);
        var items = await q.Skip((Math.Max(page, 1) - 1) * pageSize).Take(pageSize).ToListAsync();
        return new PagedResult<T>(items, total, page, pageSize);
    }

    [HttpGet("{id:guid}")]
    public virtual async Task<ActionResult<T>> Get(Guid id)
    {
        Guard(ReadPermission);
        var entity = await Db.Set<T>().FindAsync(id);
        return entity is null ? NotFound() : entity;
    }

    [HttpPost]
    public virtual async Task<ActionResult<T>> Create([FromBody] T entity)
    {
        Guard(WritePermission);
        if (entity.Id == Guid.Empty) entity.Id = Guid.NewGuid();
        entity.CreatedAt = DateTime.UtcNow;
        await BeforeSaveAsync(entity, true);
        Db.Set<T>().Add(entity);
        Log.Log($"{typeof(T).Name}.create", typeof(T).Name, entity.Id);
        await Db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = entity.Id }, entity);
    }

    [HttpPut("{id:guid}")]
    public virtual async Task<ActionResult<T>> Update(Guid id, [FromBody] T input)
    {
        Guard(WritePermission);
        var entity = await Db.Set<T>().FindAsync(id);
        if (entity is null) return NotFound();
        foreach (var p in Props.Where(p => p.Name is not nameof(BaseEntity.Id) and not nameof(BaseEntity.CreatedAt)))
            p.SetValue(entity, p.GetValue(input));
        await BeforeSaveAsync(entity, false);
        Log.Log($"{typeof(T).Name}.update", typeof(T).Name, id);
        await Db.SaveChangesAsync();
        return entity;
    }

    [HttpDelete("{id:guid}")]
    public virtual async Task<IActionResult> Delete(Guid id)
    {
        Guard(WritePermission);
        var entity = await Db.Set<T>().FindAsync(id);
        if (entity is null) return NotFound();
        // Soft delete when the entity supports it (keeps history intact)
        var active = typeof(T).GetProperty("IsActive");
        if (active is not null) active.SetValue(entity, false);
        else Db.Set<T>().Remove(entity);
        Log.Log($"{typeof(T).Name}.delete", typeof(T).Name, id);
        await Db.SaveChangesAsync();
        return NoContent();
    }

    protected virtual Task BeforeSaveAsync(T entity, bool isNew) => Task.CompletedTask;

    protected void Guard(string? permission)
    {
        if (permission is not null && !User.HasPermission(permission))
            throw new ApiException(403, $"Missing permission: {permission}", "forbidden");
    }

    // ---------------- dynamic query helpers ----------------
    private static readonly HashSet<string> Reserved = ["search", "sort", "page", "pageSize"];

    private static IQueryable<T> ApplyFilters(IQueryable<T> q, IQueryCollection query)
    {
        foreach (var (key, values) in query)
        {
            if (Reserved.Contains(key)) continue;
            var value = values.ToString();
            var name = key; var op = "eq";
            foreach (var suffix in new[] { "From", "To" })
                if (key.EndsWith(suffix) && key.Length > suffix.Length) { name = key[..^suffix.Length]; op = suffix.ToLower(); }
            var prop = Props.FirstOrDefault(p => string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase));
            if (prop is null) { op = "eq"; prop = Props.FirstOrDefault(p => string.Equals(p.Name, key, StringComparison.OrdinalIgnoreCase)); }
            if (prop is null || prop.PropertyType.IsArray) continue;

            var param = Expression.Parameter(typeof(T), "x");
            var member = Expression.Property(param, prop);
            var targetType = Nullable.GetUnderlyingType(prop.PropertyType) ?? prop.PropertyType;
            Expression body;
            if (value is "null" && (prop.PropertyType.IsClass || Nullable.GetUnderlyingType(prop.PropertyType) != null))
            {
                body = Expression.Equal(member, Expression.Constant(null, prop.PropertyType));
            }
            else if (targetType == typeof(string) && value.Contains(','))
            {
                var list = value.Split(',').ToList();
                body = Expression.Call(Expression.Constant(list), typeof(List<string>).GetMethod("Contains")!, member);
            }
            else
            {
                object? converted;
                try { converted = Convert(value, targetType); } catch { continue; }
                var constant = Expression.Constant(converted, prop.PropertyType);
                body = op switch
                {
                    "from" => Expression.GreaterThanOrEqual(member, constant),
                    "to" => Expression.LessThanOrEqual(member, constant),
                    _ => Expression.Equal(member, constant),
                };
            }
            q = q.Where(Expression.Lambda<Func<T, bool>>(body, param));
        }
        return q;
    }

    private static object? Convert(string value, Type type)
    {
        if (type == typeof(Guid)) return Guid.Parse(value);
        if (type == typeof(bool)) return bool.Parse(value);
        if (type == typeof(DateTime)) return DateTime.Parse(value).ToUniversalTime();
        if (type == typeof(DateOnly)) return DateOnly.Parse(value);
        if (type == typeof(TimeOnly)) return TimeOnly.Parse(value);
        if (type == typeof(decimal)) return decimal.Parse(value);
        if (type == typeof(int)) return int.Parse(value);
        return value;
    }

    private static IQueryable<T> ApplySearch(IQueryable<T> q, string search)
    {
        var stringProps = Props.Where(p => p.PropertyType == typeof(string) && !p.GetCustomAttributes<System.ComponentModel.DataAnnotations.Schema.ColumnAttribute>().Any()
                                           && p.Name is not "PasswordHash" and not "Pin").ToList();
        if (stringProps.Count == 0) return q;
        var param = Expression.Parameter(typeof(T), "x");
        var pattern = Expression.Constant($"%{search.Replace("%", "\\%").Replace("_", "\\_")}%");
        var ilike = typeof(NpgsqlDbFunctionsExtensions).GetMethod(nameof(NpgsqlDbFunctionsExtensions.ILike),
            [typeof(DbFunctions), typeof(string), typeof(string)])!;
        Expression? body = null;
        foreach (var p in stringProps)
        {
            var call = Expression.Call(ilike, Expression.Constant(EF.Functions), Expression.Property(param, p), pattern);
            body = body is null ? call : Expression.OrElse(body, call);
        }
        return q.Where(Expression.Lambda<Func<T, bool>>(body!, param));
    }

    private static IQueryable<T> ApplySort(IQueryable<T> q, string sort)
    {
        var desc = sort.StartsWith('-');
        var name = sort.TrimStart('-', '+');
        var prop = Props.FirstOrDefault(p => string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase));
        if (prop is null || prop.PropertyType.IsArray) return q;
        var param = Expression.Parameter(typeof(T), "x");
        var lambda = Expression.Lambda(Expression.Property(param, prop), param);
        var method = desc ? "OrderByDescending" : "OrderBy";
        var call = Expression.Call(typeof(Queryable), method, [typeof(T), prop.PropertyType], q.Expression, Expression.Quote(lambda));
        return q.Provider.CreateQuery<T>(call);
    }
}
