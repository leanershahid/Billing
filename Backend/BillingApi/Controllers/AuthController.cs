using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(AppDbContext db, TokenService tokens, ActivityLogger log) : ControllerBase
{
    public record LoginRequest(string? Email, string? Password, string? Pin);
    public record ApproveRequest(string Pin, string Action, string? Reason, string? Reference, decimal? Amount);

    [HttpPost("login")]
    [AllowAnonymous]
    public async Task<IActionResult> Login(LoginRequest req)
    {
        AppUser? user = null;
        if (!string.IsNullOrWhiteSpace(req.Email))
        {
            user = await db.AppUsers.FirstOrDefaultAsync(u => u.Email == req.Email.Trim().ToLower() && u.IsActive);
            if (user is null || !BCrypt.Net.BCrypt.Verify(req.Password ?? "", user.PasswordHash)) user = null;
        }
        else if (!string.IsNullOrWhiteSpace(req.Pin))
        {
            // Quick PIN login for cashiers at a register
            var candidates = await db.AppUsers.Where(u => u.IsActive && u.Pin != null).ToListAsync();
            user = candidates.FirstOrDefault(u => BCrypt.Net.BCrypt.Verify(req.Pin, u.Pin));
        }
        if (user is null) return Unauthorized(new { error = "Invalid credentials" });

        var role = await db.Roles.FindAsync(user.RoleId) ?? throw new ApiException(500, "User role missing");
        user.LastLoginAt = DateTime.UtcNow;
        db.ActivityLogs.Add(new ActivityLog { UserId = user.Id, UserName = user.FullName, Action = "auth.login" });
        await db.SaveChangesAsync();
        return Ok(new { token = tokens.Create(user, role), user = Profile(user, role) });
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<IActionResult> Me()
    {
        var user = await db.AppUsers.FindAsync(User.UserId());
        if (user is null) return Unauthorized();
        var role = await db.Roles.FindAsync(user.RoleId);
        return Ok(Profile(user, role!));
    }

    /// <summary>A manager enters their PIN on the cashier's screen to authorise one sensitive action.</summary>
    [HttpPost("approve")]
    [Authorize]
    public async Task<IActionResult> Approve(ApproveRequest req)
    {
        var managers = await (from u in db.AppUsers
                              join r in db.Roles on u.RoleId equals r.Id
                              where u.IsActive && u.Pin != null
                              select new { User = u, Role = r }).ToListAsync();
        var manager = managers.FirstOrDefault(m =>
            (m.Role.Permissions.Contains("*") || m.Role.Permissions.Contains(Permissions.ApprovalsGrant)) &&
            BCrypt.Net.BCrypt.Verify(req.Pin, m.User.Pin));
        if (manager is null) return StatusCode(403, new { error = "PIN not recognised or not a manager" });

        var approval = new ManagerApproval
        {
            RequestedBy = User.UserId(), ApprovedBy = manager.User.Id, Action = req.Action,
            Reason = req.Reason, Reference = req.Reference, Amount = req.Amount,
        };
        db.ManagerApprovals.Add(approval);
        log.Log("approval.grant", "manager_approval", approval.Id, new { req.Action, manager = manager.User.FullName });
        await db.SaveChangesAsync();
        return Ok(new { approvalId = approval.Id, approvedBy = manager.User.FullName });
    }

    [HttpGet("permissions")]
    [Authorize]
    public IActionResult AllPermissions() => Ok(Permissions.All);

    private static object Profile(AppUser u, Role r) => new
    {
        u.Id, u.FullName, u.Email, u.BranchId, role = r.Name, permissions = r.Permissions,
    };
}

[ApiController]
[Route("api/users")]
[Authorize]
public class UsersController(AppDbContext db, ActivityLogger log) : ControllerBase
{
    public record UserInput(string FullName, string Email, string? Password, string? Pin, Guid RoleId, Guid? BranchId, bool IsActive = true);

    [HttpGet]
    public async Task<IActionResult> List() =>
        Ok(new { items = await db.AppUsers.AsNoTracking().OrderBy(u => u.FullName).ToListAsync() });

    [HttpPost]
    [RequirePermission(Permissions.UsersManage)]
    public async Task<IActionResult> Create(UserInput input)
    {
        if (string.IsNullOrWhiteSpace(input.Password)) throw new ApiException(400, "Password is required");
        var user = new AppUser
        {
            FullName = input.FullName, Email = input.Email.Trim().ToLower(), RoleId = input.RoleId, BranchId = input.BranchId,
            IsActive = input.IsActive, PasswordHash = BCrypt.Net.BCrypt.HashPassword(input.Password),
            Pin = string.IsNullOrWhiteSpace(input.Pin) ? null : BCrypt.Net.BCrypt.HashPassword(input.Pin),
        };
        db.AppUsers.Add(user);
        log.Log("user.create", "app_user", user.Id, new { user.Email });
        await db.SaveChangesAsync();
        return Ok(user);
    }

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.UsersManage)]
    public async Task<IActionResult> Update(Guid id, UserInput input)
    {
        var user = await db.AppUsers.FindAsync(id) ?? throw new ApiException(404, "User not found");
        user.FullName = input.FullName;
        user.Email = input.Email.Trim().ToLower();
        user.RoleId = input.RoleId;
        user.BranchId = input.BranchId;
        user.IsActive = input.IsActive;
        if (!string.IsNullOrWhiteSpace(input.Password)) user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(input.Password);
        if (!string.IsNullOrWhiteSpace(input.Pin)) user.Pin = BCrypt.Net.BCrypt.HashPassword(input.Pin);
        log.Log("user.update", "app_user", user.Id);
        await db.SaveChangesAsync();
        return Ok(user);
    }

    [HttpDelete("{id:guid}")]
    [RequirePermission(Permissions.UsersManage)]
    public async Task<IActionResult> Deactivate(Guid id)
    {
        var user = await db.AppUsers.FindAsync(id) ?? throw new ApiException(404, "User not found");
        user.IsActive = false;
        log.Log("user.deactivate", "app_user", user.Id);
        await db.SaveChangesAsync();
        return NoContent();
    }
}

[ApiController]
[Route("api/settings")]
[Authorize]
public class SettingsController(AppDbContext db, ActivityLogger log) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> All()
    {
        var all = await db.Settings.AsNoTracking().ToListAsync();
        return Ok(all.ToDictionary(s => s.Key, s => System.Text.Json.JsonDocument.Parse(s.Value).RootElement));
    }

    [HttpPut("{key}")]
    [RequirePermission(Permissions.SettingsManage)]
    public async Task<IActionResult> Put(string key, [FromBody] System.Text.Json.JsonElement value)
    {
        var s = await db.Settings.FirstOrDefaultAsync(x => x.Key == key);
        if (s is null) db.Settings.Add(s = new Setting { Key = key });
        s.Value = value.GetRawText();
        log.Log("settings.update", "setting", key);
        await db.SaveChangesAsync();
        return Ok(value);
    }
}
