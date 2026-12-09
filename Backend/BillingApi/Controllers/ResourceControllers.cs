using BillingApi.Data;
using BillingApi.Infrastructure;
using BillingApi.Models;
using BillingApi.Services;
using Microsoft.AspNetCore.Mvc;
using P = BillingApi.Infrastructure.Permissions;

namespace BillingApi.Controllers;

/// <summary>History tables are written only by the business endpoints, so their generic writes are disabled.</summary>
public abstract class ReadOnlyController<T>(AppDbContext db, ActivityLogger log) : CrudController<T>(db, log) where T : BaseEntity
{
    protected override string WritePermission => "__readonly__";
    public override Task<ActionResult<T>> Create(T entity) => Task.FromResult<ActionResult<T>>(StatusCode(405));
    public override Task<ActionResult<T>> Update(Guid id, T input) => Task.FromResult<ActionResult<T>>(StatusCode(405));
    public override Task<IActionResult> Delete(Guid id) => Task.FromResult<IActionResult>(StatusCode(405));
}

// ---------------- Settings / organisation ----------------
[Route("api/branches")] public class BranchesController(AppDbContext d, ActivityLogger l) : CrudController<Branch>(d, l) { protected override string WritePermission => P.SettingsManage; protected override string DefaultSort => "name"; }
[Route("api/registers")] public class RegistersController(AppDbContext d, ActivityLogger l) : CrudController<Register>(d, l) { protected override string WritePermission => P.SettingsManage; protected override string DefaultSort => "name"; }
[Route("api/roles")] public class RolesController(AppDbContext d, ActivityLogger l) : CrudController<Role>(d, l) { protected override string WritePermission => P.UsersManage; protected override string DefaultSort => "name"; }
[Route("api/tax-rates")] public class TaxRatesController(AppDbContext d, ActivityLogger l) : CrudController<TaxRate>(d, l) { protected override string WritePermission => P.SettingsManage; protected override string DefaultSort => "name"; }
[Route("api/service-charges")] public class ServiceChargesController(AppDbContext d, ActivityLogger l) : CrudController<ServiceCharge>(d, l) { protected override string WritePermission => P.SettingsManage; }
[Route("api/kitchen-stations")] public class KitchenStationsController(AppDbContext d, ActivityLogger l) : CrudController<KitchenStation>(d, l) { protected override string WritePermission => P.SettingsManage; protected override string DefaultSort => "name"; }
[Route("api/devices")] public class DevicesController(AppDbContext d, ActivityLogger l) : CrudController<Device>(d, l) { protected override string WritePermission => P.SettingsManage; }
[Route("api/integrations")] public class IntegrationsController(AppDbContext d, ActivityLogger l) : CrudController<Integration>(d, l) { protected override string WritePermission => P.SettingsManage; protected override string DefaultSort => "provider"; }
[Route("api/activity-logs")] public class ActivityLogsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<ActivityLog>(d, l) { protected override string ReadPermission => P.ReportsView; }
[Route("api/manager-approvals")] public class ManagerApprovalsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<ManagerApproval>(d, l) { protected override string ReadPermission => P.ReportsView; }

// ---------------- Catalogue ----------------
[Route("api/units")] public class UnitsController(AppDbContext d, ActivityLogger l) : CrudController<Unit>(d, l) { protected override string WritePermission => P.InventoryManage; protected override string DefaultSort => "name"; }
[Route("api/categories")] public class CategoriesController(AppDbContext d, ActivityLogger l) : CrudController<Category>(d, l) { protected override string WritePermission => P.InventoryManage; protected override string DefaultSort => "sortOrder"; }
[Route("api/products")] public class ProductsController(AppDbContext d, ActivityLogger l) : CrudController<Product>(d, l) { protected override string WritePermission => P.InventoryManage; protected override string DefaultSort => "name"; }
[Route("api/product-variants")] public class ProductVariantsController(AppDbContext d, ActivityLogger l) : CrudController<ProductVariant>(d, l) { protected override string WritePermission => P.InventoryManage; protected override string DefaultSort => "name"; }
[Route("api/product-packs")] public class ProductPacksController(AppDbContext d, ActivityLogger l) : CrudController<ProductPack>(d, l) { protected override string WritePermission => P.InventoryManage; }
[Route("api/modifier-groups")] public class ModifierGroupsController(AppDbContext d, ActivityLogger l) : CrudController<ModifierGroup>(d, l) { protected override string WritePermission => P.InventoryManage; protected override string DefaultSort => "name"; }
[Route("api/modifiers")] public class ModifiersController(AppDbContext d, ActivityLogger l) : CrudController<Modifier>(d, l) { protected override string WritePermission => P.InventoryManage; protected override string DefaultSort => "name"; }
[Route("api/product-modifier-groups")] public class ProductModifierGroupsController(AppDbContext d, ActivityLogger l) : CrudController<ProductModifierGroup>(d, l) { protected override string WritePermission => P.InventoryManage; }

// ---------------- Inventory (history is read-only, changes via /api/inventory) ----------------
[Route("api/storage-locations")] public class StorageLocationsController(AppDbContext d, ActivityLogger l) : CrudController<StorageLocation>(d, l) { protected override string WritePermission => P.InventoryManage; }
[Route("api/stock-levels")] public class StockLevelsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<StockLevel>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/stock-batches")] public class StockBatchesController(AppDbContext d, ActivityLogger l) : ReadOnlyController<StockBatch>(d, l) { protected override string ReadPermission => P.InventoryView; protected override string DefaultSort => "expiryDate"; }
[Route("api/stock-movements")] public class StockMovementsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<StockMovement>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/stock-transfers")] public class StockTransfersController(AppDbContext d, ActivityLogger l) : ReadOnlyController<StockTransfer>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/stock-transfer-items")] public class StockTransferItemsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<StockTransferItem>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/stock-counts")] public class StockCountsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<StockCount>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/stock-count-items")] public class StockCountItemsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<StockCountItem>(d, l) { protected override string ReadPermission => P.InventoryView; protected override string DefaultSort => "createdAt"; }

// ---------------- Purchasing ----------------
[Route("api/suppliers")] public class SuppliersController(AppDbContext d, ActivityLogger l) : CrudController<Supplier>(d, l) { protected override string WritePermission => P.PurchasingManage; protected override string DefaultSort => "name"; }
[Route("api/purchase-orders")] public class PurchaseOrdersController(AppDbContext d, ActivityLogger l) : ReadOnlyController<PurchaseOrder>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/purchase-order-items")] public class PurchaseOrderItemsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<PurchaseOrderItem>(d, l) { protected override string ReadPermission => P.InventoryView; protected override string DefaultSort => "createdAt"; }
[Route("api/goods-receipts")] public class GoodsReceiptsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<GoodsReceipt>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/supplier-invoices")] public class SupplierInvoicesController(AppDbContext d, ActivityLogger l) : CrudController<SupplierInvoice>(d, l) { protected override string WritePermission => P.PurchasingManage; }
[Route("api/purchase-returns")] public class PurchaseReturnsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<PurchaseReturn>(d, l) { protected override string ReadPermission => P.InventoryView; }
[Route("api/purchase-return-items")] public class PurchaseReturnItemsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<PurchaseReturnItem>(d, l) { protected override string ReadPermission => P.InventoryView; }

// ---------------- Customers & marketing ----------------
[Route("api/customer-groups")] public class CustomerGroupsController(AppDbContext d, ActivityLogger l) : CrudController<CustomerGroup>(d, l) { protected override string WritePermission => P.CustomersManage; protected override string DefaultSort => "name"; }
[Route("api/loyalty-tiers")] public class LoyaltyTiersController(AppDbContext d, ActivityLogger l) : CrudController<LoyaltyTier>(d, l) { protected override string WritePermission => P.CustomersManage; protected override string DefaultSort => "minPoints"; }
[Route("api/customers")] public class CustomersCrudController(AppDbContext d, ActivityLogger l) : CrudController<Customer>(d, l) { protected override string WritePermission => P.PosSell; protected override string DefaultSort => "name"; }
[Route("api/customer-ledger-entries")] public class CustomerLedgerController(AppDbContext d, ActivityLogger l) : ReadOnlyController<CustomerLedgerEntry>(d, l) { }
[Route("api/gift-cards")] public class GiftCardsController(AppDbContext d, ActivityLogger l) : CrudController<GiftCard>(d, l) { protected override string WritePermission => P.CustomersManage; }
[Route("api/coupons")] public class CouponsController(AppDbContext d, ActivityLogger l) : CrudController<Coupon>(d, l)
{
    protected override string WritePermission => P.PromotionsManage;
    protected override Task BeforeSaveAsync(Coupon e, bool isNew) { e.Code = e.Code.Trim().ToUpperInvariant(); return Task.CompletedTask; }
}
[Route("api/promotions")] public class PromotionsController(AppDbContext d, ActivityLogger l) : CrudController<Promotion>(d, l) { protected override string WritePermission => P.PromotionsManage; }
[Route("api/notifications")] public class NotificationsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<Notification>(d, l) { }
[Route("api/feedback")] public class FeedbackController(AppDbContext d, ActivityLogger l) : CrudController<FeedbackEntry>(d, l) { protected override string WritePermission => P.PosSell; }

// ---------------- Restaurant ----------------
[Route("api/floors")] public class FloorsController(AppDbContext d, ActivityLogger l) : CrudController<Floor>(d, l) { protected override string WritePermission => P.RestaurantManage; protected override string DefaultSort => "sortOrder"; }
[Route("api/dining-tables")] public class DiningTablesController(AppDbContext d, ActivityLogger l) : CrudController<DiningTable>(d, l) { protected override string WritePermission => P.RestaurantManage; protected override string DefaultSort => "name"; }
[Route("api/reservations")] public class ReservationsController(AppDbContext d, ActivityLogger l) : CrudController<Reservation>(d, l) { protected override string WritePermission => P.PosSell; protected override string DefaultSort => "reservedAt"; }

// ---------------- Sales history ----------------
[Route("api/orders")] public class OrdersController(AppDbContext d, ActivityLogger l) : ReadOnlyController<Order>(d, l) { protected override string ReadPermission => P.OrdersView; }
[Route("api/order-items")] public class OrderItemsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<OrderItem>(d, l) { protected override string ReadPermission => P.OrdersView; protected override string DefaultSort => "createdAt"; }
[Route("api/payments")] public class PaymentsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<Payment>(d, l) { protected override string ReadPermission => P.OrdersView; }
[Route("api/sale-returns")] public class SaleReturnsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<SaleReturn>(d, l) { protected override string ReadPermission => P.OrdersView; }
[Route("api/sale-return-items")] public class SaleReturnItemsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<SaleReturnItem>(d, l) { protected override string ReadPermission => P.OrdersView; }
[Route("api/credit-notes")] public class CreditNotesController(AppDbContext d, ActivityLogger l) : ReadOnlyController<CreditNote>(d, l) { }
[Route("api/shifts")] public class ShiftsCrudController(AppDbContext d, ActivityLogger l) : ReadOnlyController<Shift>(d, l) { protected override string DefaultSort => "-openedAt"; }
[Route("api/cash-movements")] public class CashMovementsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<CashMovement>(d, l) { }

// ---------------- Bakery ----------------
[Route("api/recipes")] public class RecipesController(AppDbContext d, ActivityLogger l) : CrudController<Recipe>(d, l) { protected override string WritePermission => P.BakeryManage; protected override string DefaultSort => "name"; }
[Route("api/recipe-items")] public class RecipeItemsController(AppDbContext d, ActivityLogger l) : CrudController<RecipeItem>(d, l) { protected override string WritePermission => P.BakeryManage; protected override string DefaultSort => "createdAt"; }
[Route("api/production-plans")] public class ProductionPlansController(AppDbContext d, ActivityLogger l) : ReadOnlyController<ProductionPlan>(d, l) { protected override string DefaultSort => "-planDate"; }
[Route("api/production-items")] public class ProductionItemsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<ProductionItem>(d, l) { protected override string DefaultSort => "createdAt"; }
[Route("api/waste-records")] public class WasteRecordsController(AppDbContext d, ActivityLogger l) : ReadOnlyController<WasteRecord>(d, l) { }
[Route("api/advance-orders")] public class AdvanceOrdersController(AppDbContext d, ActivityLogger l) : CrudController<AdvanceOrder>(d, l)
{
    protected override string WritePermission => P.PosSell;
    protected override string DefaultSort => "dueAt";
    protected override Task BeforeSaveAsync(AdvanceOrder e, bool isNew)
    {
        if (isNew && string.IsNullOrWhiteSpace(e.OrderNo)) e.OrderNo = Numbering.Next("ADV");
        if (e.BranchId == Guid.Empty) e.BranchId = User.BranchId() ?? Db.Branches.OrderBy(b => b.CreatedAt).Select(b => b.Id).First();
        e.DueAt = e.DueAt.ToUniversalTime();
        e.BalanceDue = Math.Max(0, e.Total - e.Deposit);
        return Task.CompletedTask;
    }
}
