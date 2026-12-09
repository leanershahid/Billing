using System.Text.RegularExpressions;
using BillingApi.Models;
using Microsoft.EntityFrameworkCore;

namespace BillingApi.Data;

public partial class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Branch> Branches => Set<Branch>();
    public DbSet<Register> Registers => Set<Register>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<AppUser> AppUsers => Set<AppUser>();
    public DbSet<ActivityLog> ActivityLogs => Set<ActivityLog>();
    public DbSet<ManagerApproval> ManagerApprovals => Set<ManagerApproval>();
    public DbSet<Setting> Settings => Set<Setting>();
    public DbSet<TaxRate> TaxRates => Set<TaxRate>();
    public DbSet<ServiceCharge> ServiceCharges => Set<ServiceCharge>();
    public DbSet<KitchenStation> KitchenStations => Set<KitchenStation>();
    public DbSet<Unit> Units => Set<Unit>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<ProductVariant> ProductVariants => Set<ProductVariant>();
    public DbSet<ProductPack> ProductPacks => Set<ProductPack>();
    public DbSet<ModifierGroup> ModifierGroups => Set<ModifierGroup>();
    public DbSet<Modifier> Modifiers => Set<Modifier>();
    public DbSet<ProductModifierGroup> ProductModifierGroups => Set<ProductModifierGroup>();
    public DbSet<StorageLocation> StorageLocations => Set<StorageLocation>();
    public DbSet<StockLevel> StockLevels => Set<StockLevel>();
    public DbSet<StockBatch> StockBatches => Set<StockBatch>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();
    public DbSet<StockTransfer> StockTransfers => Set<StockTransfer>();
    public DbSet<StockTransferItem> StockTransferItems => Set<StockTransferItem>();
    public DbSet<StockCount> StockCounts => Set<StockCount>();
    public DbSet<StockCountItem> StockCountItems => Set<StockCountItem>();
    public DbSet<Supplier> Suppliers => Set<Supplier>();
    public DbSet<PurchaseOrder> PurchaseOrders => Set<PurchaseOrder>();
    public DbSet<PurchaseOrderItem> PurchaseOrderItems => Set<PurchaseOrderItem>();
    public DbSet<GoodsReceipt> GoodsReceipts => Set<GoodsReceipt>();
    public DbSet<SupplierInvoice> SupplierInvoices => Set<SupplierInvoice>();
    public DbSet<PurchaseReturn> PurchaseReturns => Set<PurchaseReturn>();
    public DbSet<PurchaseReturnItem> PurchaseReturnItems => Set<PurchaseReturnItem>();
    public DbSet<CustomerGroup> CustomerGroups => Set<CustomerGroup>();
    public DbSet<LoyaltyTier> LoyaltyTiers => Set<LoyaltyTier>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<CustomerLedgerEntry> CustomerLedgerEntries => Set<CustomerLedgerEntry>();
    public DbSet<GiftCard> GiftCards => Set<GiftCard>();
    public DbSet<Coupon> Coupons => Set<Coupon>();
    public DbSet<Promotion> Promotions => Set<Promotion>();
    public DbSet<Shift> Shifts => Set<Shift>();
    public DbSet<CashMovement> CashMovements => Set<CashMovement>();
    public DbSet<Floor> Floors => Set<Floor>();
    public DbSet<DiningTable> DiningTables => Set<DiningTable>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<SaleReturn> SaleReturns => Set<SaleReturn>();
    public DbSet<SaleReturnItem> SaleReturnItems => Set<SaleReturnItem>();
    public DbSet<CreditNote> CreditNotes => Set<CreditNote>();
    public DbSet<Recipe> Recipes => Set<Recipe>();
    public DbSet<RecipeItem> RecipeItems => Set<RecipeItem>();
    public DbSet<ProductionPlan> ProductionPlans => Set<ProductionPlan>();
    public DbSet<ProductionItem> ProductionItems => Set<ProductionItem>();
    public DbSet<WasteRecord> WasteRecords => Set<WasteRecord>();
    public DbSet<AdvanceOrder> AdvanceOrders => Set<AdvanceOrder>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<FeedbackEntry> FeedbackEntries => Set<FeedbackEntry>();
    public DbSet<Device> Devices => Set<Device>();
    public DbSet<Integration> Integrations => Set<Integration>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // Declare every foreign key (no navigation properties needed) so EF orders inserts/updates
        // correctly within one SaveChanges – e.g. an order before its items, a batch before its movement.
        var targets = new Dictionary<string, Type>
        {
            ["OrderId"] = typeof(Order), ["CurrentOrderId"] = typeof(Order), ["SaleOrderId"] = typeof(Order),
            ["OriginalOrderId"] = typeof(Order), ["ExchangeOrderId"] = typeof(Order), ["ParentOrderId"] = typeof(Order),
            ["OrderItemId"] = typeof(OrderItem), ["ProductId"] = typeof(Product), ["IngredientId"] = typeof(Product),
            ["SubstituteProductId"] = typeof(Product), ["VariantId"] = typeof(ProductVariant), ["CustomerId"] = typeof(Customer),
            ["ShiftId"] = typeof(Shift), ["ReturnId"] = typeof(SaleReturn), ["TransferId"] = typeof(StockTransfer),
            ["CountId"] = typeof(StockCount), ["PlanId"] = typeof(ProductionPlan), ["RecipeId"] = typeof(Recipe),
            ["BatchId"] = typeof(StockBatch), ["PurchaseOrderId"] = typeof(PurchaseOrder), ["PurchaseReturnId"] = typeof(PurchaseReturn),
            ["CategoryId"] = typeof(Category), ["SupplierId"] = typeof(Supplier), ["PreferredSupplierId"] = typeof(Supplier),
            ["TableId"] = typeof(DiningTable), ["FloorId"] = typeof(Floor), ["TierId"] = typeof(LoyaltyTier), ["UnitId"] = typeof(Unit),
            ["BaseUnitId"] = typeof(Unit), ["TaxRateId"] = typeof(TaxRate), ["KitchenStationId"] = typeof(KitchenStation),
            ["BranchId"] = typeof(Branch), ["FromBranchId"] = typeof(Branch), ["ToBranchId"] = typeof(Branch),
            ["RegisterId"] = typeof(Register), ["UserId"] = typeof(AppUser), ["RoleId"] = typeof(Role), ["PromotionId"] = typeof(Promotion),
            ["StorageLocationId"] = typeof(StorageLocation), ["CustomerGroupId"] = typeof(CustomerGroup),
        };
        var overrides = new Dictionary<(Type, string), Type>
        {
            [(typeof(Category), "ParentId")] = typeof(Category),
            [(typeof(Modifier), "GroupId")] = typeof(ModifierGroup),
            [(typeof(ProductModifierGroup), "GroupId")] = typeof(ModifierGroup),
            [(typeof(Customer), "GroupId")] = typeof(CustomerGroup),
        };
        foreach (var entity in modelBuilder.Model.GetEntityTypes().ToList())
        {
            foreach (var prop in entity.ClrType.GetProperties().Where(p => p.PropertyType == typeof(Guid) || p.PropertyType == typeof(Guid?)))
            {
                if (prop.Name == "Id") continue;
                if (!overrides.TryGetValue((entity.ClrType, prop.Name), out var target) && !targets.TryGetValue(prop.Name, out target)) continue;
                modelBuilder.Entity(entity.ClrType)
                    .HasOne(target).WithMany().HasForeignKey(prop.Name)
                    .IsRequired(prop.PropertyType == typeof(Guid))
                    .OnDelete(DeleteBehavior.ClientNoAction);
            }
        }

        // Map PascalCase entities/properties to the snake_case Supabase schema.
        foreach (var entity in modelBuilder.Model.GetEntityTypes())
        {
            entity.SetTableName(Pluralize(ToSnake(entity.ClrType.Name)));
            foreach (var property in entity.GetProperties())
                property.SetColumnName(ToSnake(property.Name));
            foreach (var key in entity.GetKeys())
                key.SetName(ToSnake(key.GetName() ?? ""));
        }
    }

    public static string ToSnake(string name) => SnakeRegex().Replace(name, "$1_$2").ToLowerInvariant();

    private static string Pluralize(string name)
    {
        if (name.EndsWith("y") && name.Length > 1 && !"aeiou".Contains(name[^2])) return name[..^1] + "ies";
        if (name.EndsWith("ch") || name.EndsWith("sh") || name.EndsWith("s") || name.EndsWith("x")) return name + "es";
        return name + "s";
    }

    [GeneratedRegex("([a-z0-9])([A-Z])")]
    private static partial Regex SnakeRegex();
}
