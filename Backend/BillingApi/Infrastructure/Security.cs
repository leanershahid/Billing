using System.Security.Claims;
using Microsoft.IdentityModel.JsonWebTokens;
using System.Text;
using BillingApi.Data;
using BillingApi.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace BillingApi.Infrastructure;

public static class Permissions
{
    public const string PosSell = "pos.sell";
    public const string PosDiscount = "pos.discount";
    public const string PosPriceOverride = "pos.price_override";
    public const string PosVoid = "pos.void";
    public const string PosRefund = "pos.refund";
    public const string PosOpenDrawer = "pos.open_drawer";
    public const string PosAgeOverride = "pos.age_override";
    public const string OrdersView = "orders.view";
    public const string ShiftsManage = "shifts.manage";
    public const string InventoryView = "inventory.view";
    public const string InventoryManage = "inventory.manage";
    public const string PurchasingManage = "purchasing.manage";
    public const string BakeryManage = "bakery.manage";
    public const string RestaurantManage = "restaurant.manage";
    public const string KitchenView = "kitchen.view";
    public const string CustomersManage = "customers.manage";
    public const string PromotionsManage = "promotions.manage";
    public const string ReportsView = "reports.view";
    public const string SettingsManage = "settings.manage";
    public const string UsersManage = "users.manage";
    public const string ApprovalsGrant = "approvals.grant";

    public static readonly string[] All =
    [
        PosSell, PosDiscount, PosPriceOverride, PosVoid, PosRefund, PosOpenDrawer, PosAgeOverride, OrdersView,
        ShiftsManage, InventoryView, InventoryManage, PurchasingManage, BakeryManage, RestaurantManage, KitchenView,
        CustomersManage, PromotionsManage, ReportsView, SettingsManage, UsersManage, ApprovalsGrant
    ];
}

public static class UserExtensions
{
    public static Guid? UserId(this ClaimsPrincipal user) =>
        Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue("sub"), out var id) ? id : null;

    public static string UserName(this ClaimsPrincipal user) => user.FindFirstValue("name") ?? "";

    public static Guid? BranchId(this ClaimsPrincipal user) =>
        Guid.TryParse(user.FindFirstValue("branch"), out var id) ? id : null;

    public static bool HasPermission(this ClaimsPrincipal user, string permission) =>
        user.Claims.Any(c => c.Type == "perm" && (c.Value == "*" || c.Value == permission));
}

/// <summary>Requires the authenticated user to hold a permission (or '*').</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = true)]
public class RequirePermissionAttribute(string permission) : Attribute, IAuthorizationFilter
{
    public string Permission { get; } = permission;

    public void OnAuthorization(AuthorizationFilterContext context)
    {
        if (context.HttpContext.User.Identity?.IsAuthenticated != true)
        {
            context.Result = new UnauthorizedResult();
            return;
        }
        if (!context.HttpContext.User.HasPermission(Permission))
            context.Result = new ObjectResult(new { error = $"Missing permission: {Permission}", code = "forbidden" }) { StatusCode = 403 };
    }
}

public class TokenService(IConfiguration config)
{
    public string Create(AppUser user, Role role)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new("name", user.FullName),
            new("email", user.Email),
            new("role", role.Name),
        };
        if (user.BranchId is { } b) claims.Add(new Claim("branch", b.ToString()));
        claims.AddRange(role.Permissions.Select(p => new Claim("perm", p)));

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(config["Jwt:Key"]!));
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = config["Jwt:Issuer"],
            Audience = config["Jwt:Audience"],
            Subject = new ClaimsIdentity(claims),
            Expires = DateTime.UtcNow.AddHours(double.TryParse(config["Jwt:ExpiryHours"], out var h) ? h : 12),
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256),
        };
        return new JsonWebTokenHandler().CreateToken(descriptor);
    }
}

/// <summary>
/// Manager approvals: sensitive actions succeed when the user holds the permission,
/// or when the request carries an X-Approval-Id header for an unused approval granted
/// by a manager within the last 10 minutes for the same action.
/// </summary>
public class ApprovalService(AppDbContext db, IHttpContextAccessor http)
{
    public async Task RequireAsync(string permission, string action, string? reference = null)
    {
        var ctx = http.HttpContext!;
        if (ctx.User.HasPermission(permission)) return;

        if (Guid.TryParse(ctx.Request.Headers["X-Approval-Id"].FirstOrDefault(), out var approvalId))
        {
            var approval = await db.ManagerApprovals.FirstOrDefaultAsync(a => a.Id == approvalId);
            if (approval is { Used: false } && approval.Action == action && approval.CreatedAt > DateTime.UtcNow.AddMinutes(-10))
            {
                approval.Used = true;
                approval.Reference ??= reference;
                return;
            }
        }
        throw new ApiException(403, $"Manager approval required for '{action}'", "approval_required", new { action, permission });
    }
}

public class ApiException(int status, string message, string? code = null, object? data = null) : Exception(message)
{
    public int Status { get; } = status;
    public string? Code { get; } = code;
    public object? Data2 { get; } = data;
}

public class ApiExceptionMiddleware(RequestDelegate next, ILogger<ApiExceptionMiddleware> logger)
{
    public async Task Invoke(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (ApiException ex)
        {
            context.Response.StatusCode = ex.Status;
            await context.Response.WriteAsJsonAsync(new { error = ex.Message, code = ex.Code, data = ex.Data2 });
        }
        catch (DbUpdateException ex)
        {
            logger.LogError(ex, "Database update failed");
            context.Response.StatusCode = 409;
            await context.Response.WriteAsJsonAsync(new { error = ex.InnerException?.Message ?? ex.Message, code = "db_error" });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Unhandled error");
            context.Response.StatusCode = 500;
            await context.Response.WriteAsJsonAsync(new { error = ex.Message, code = "server_error" });
        }
    }
}
