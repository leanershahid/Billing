using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using BillingApi.Controllers;
using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("Supabase")
    ?? throw new InvalidOperationException("ConnectionStrings:Supabase is not configured");

// Explicit transactions are used for checkout, so the default (non-retrying) execution strategy is kept.
builder.Services.AddDbContext<AppDbContext>(o => o.UseNpgsql(connectionString));

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<TokenService>();
builder.Services.AddScoped<ApprovalService>();
builder.Services.AddScoped<SettingsService>();
builder.Services.AddScoped<ActivityLogger>();
builder.Services.AddScoped<StockService>();
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<NotificationService>();

builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.Converters.Add(new UtcDateTimeConverter());
    o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = builder.Configuration["Jwt:Issuer"],
        ValidateAudience = true, ValidAudience = builder.Configuration["Jwt:Audience"],
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(builder.Configuration["Jwt:Key"]!)),
        NameClaimType = "name", RoleClaimType = "role",
        ClockSkew = TimeSpan.FromMinutes(2),
    };
});
builder.Services.AddAuthorization();

builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173"])
    .AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();

app.UseMiddleware<ApiExceptionMiddleware>();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapGet("/api/health", () => Results.Ok(new { status = "ok", time = DateTime.UtcNow }));

// Create the first administrator if the database has no users yet.
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    try
    {
        if (!await db.AppUsers.AnyAsync())
        {
            var role = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Admin");
            if (role is null) { role = new Role { Name = "Admin", Permissions = ["*"] }; db.Roles.Add(role); }
            var branch = await db.Branches.OrderBy(b => b.CreatedAt).FirstOrDefaultAsync();
            db.AppUsers.Add(new AppUser
            {
                FullName = "Administrator",
                Email = (app.Configuration["Seed:AdminEmail"] ?? "admin@example.com").ToLower(),
                PasswordHash = BCrypt.Net.BCrypt.HashPassword(app.Configuration["Seed:AdminPassword"] ?? "ChangeMe!123"),
                Pin = BCrypt.Net.BCrypt.HashPassword(app.Configuration["Seed:AdminPin"] ?? "1234"),
                RoleId = role.Id, BranchId = branch?.Id,
            });
            await db.SaveChangesAsync();
            app.Logger.LogWarning("Created initial admin user {Email}. Change the password after first login.", app.Configuration["Seed:AdminEmail"]);
        }
    }
    catch (Exception ex)
    {
        app.Logger.LogError(ex, "Database not reachable or schema not applied. Run the SQL in Database/supabase/migrations first.");
    }
}

app.Run();

/// <summary>Postgres timestamptz needs UTC; treat incoming unspecified times as UTC and always emit 'Z'.</summary>
public class UtcDateTimeConverter : JsonConverter<DateTime>
{
    public override DateTime Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        var value = reader.GetDateTime();
        return value.Kind switch
        {
            DateTimeKind.Utc => value,
            DateTimeKind.Local => value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
        };
    }

    public override void Write(Utf8JsonWriter writer, DateTime value, JsonSerializerOptions options) =>
        writer.WriteStringValue(DateTime.SpecifyKind(value, DateTimeKind.Utc).ToString("O"));
}
