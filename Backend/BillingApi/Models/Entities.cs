using System.ComponentModel.DataAnnotations.Schema;

namespace BillingApi.Models;

// Column / table names are mapped to snake_case automatically in AppDbContext.
// Every entity mirrors a table in Database/supabase/migrations/*_schema.sql.

public abstract class BaseEntity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

// ---------------- Organisation & security ----------------
public class Branch : BaseEntity
{
    public string Name { get; set; } = "";
    public string Code { get; set; } = "";
    public string BusinessType { get; set; } = "mixed";
    public string? Address { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? TaxNumber { get; set; }
    public string Currency { get; set; } = "USD";
    public string? Timezone { get; set; }
    public bool IsActive { get; set; } = true;
}

public class Register : BaseEntity
{
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public string Code { get; set; } = "";
    public bool IsActive { get; set; } = true;
}

public class Role : BaseEntity
{
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public string[] Permissions { get; set; } = [];
}

public class AppUser : BaseEntity
{
    public string FullName { get; set; } = "";
    public string Email { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore] public string PasswordHash { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore] public string? Pin { get; set; }
    public Guid RoleId { get; set; }
    public Guid? BranchId { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime? LastLoginAt { get; set; }
}

public class ActivityLog : BaseEntity
{
    public Guid? UserId { get; set; }
    public string? UserName { get; set; }
    public Guid? BranchId { get; set; }
    public string Action { get; set; } = "";
    public string? Entity { get; set; }
    public string? EntityId { get; set; }
    [Column(TypeName = "jsonb")] public string? Details { get; set; }
}

public class ManagerApproval : BaseEntity
{
    public Guid? RequestedBy { get; set; }
    public Guid? ApprovedBy { get; set; }
    public string Action { get; set; } = "";
    public string? Reason { get; set; }
    public string? Reference { get; set; }
    public decimal? Amount { get; set; }
    public bool Used { get; set; }
}

public class Setting : BaseEntity
{
    public string Key { get; set; } = "";
    [Column(TypeName = "jsonb")] public string Value { get; set; } = "{}";
}

public class TaxRate : BaseEntity
{
    public string Name { get; set; } = "";
    public decimal Rate { get; set; }
    public bool IsInclusive { get; set; }
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; } = true;
}

public class ServiceCharge : BaseEntity
{
    public string Name { get; set; } = "";
    public decimal Rate { get; set; }
    public string[] OrderTypes { get; set; } = [];
    public bool IsActive { get; set; } = true;
}

public class KitchenStation : BaseEntity
{
    public Guid? BranchId { get; set; }
    public string Name { get; set; } = "";
    public string? PrinterName { get; set; }
    public string? Color { get; set; }
    public bool IsActive { get; set; } = true;
}

// ---------------- Catalogue ----------------
public class Unit : BaseEntity
{
    public string Name { get; set; } = "";
    public string Abbreviation { get; set; } = "";
    public bool AllowFraction { get; set; }
    public Guid? BaseUnitId { get; set; }
    public decimal ConversionFactor { get; set; } = 1;
}

public class Category : BaseEntity
{
    public string Name { get; set; } = "";
    public Guid? ParentId { get; set; }
    public string? Color { get; set; }
    public int SortOrder { get; set; }
    public Guid? KitchenStationId { get; set; }
    public bool IsActive { get; set; } = true;
}

public class Product : BaseEntity
{
    public string Name { get; set; } = "";
    public string? Sku { get; set; }
    public string? Barcode { get; set; }
    public string? PluCode { get; set; }
    public Guid? CategoryId { get; set; }
    public string ProductType { get; set; } = "stocked";
    public Guid? UnitId { get; set; }
    public decimal Price { get; set; }
    public decimal Cost { get; set; }
    public decimal? MemberPrice { get; set; }
    public Guid? TaxRateId { get; set; }
    public bool IsWeighed { get; set; }
    public bool IsAgeRestricted { get; set; }
    public int? MinAge { get; set; }
    public bool TrackBatches { get; set; }
    public bool TrackExpiry { get; set; }
    public decimal ReorderLevel { get; set; }
    public decimal ReorderQty { get; set; }
    public Guid? PreferredSupplierId { get; set; }
    public decimal? DailyLimit { get; set; }
    public bool SoldOut { get; set; }
    public int? ShelfLifeDays { get; set; }
    public string? Allergens { get; set; }
    public string? IngredientsText { get; set; }
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    public Guid? KitchenStationId { get; set; }
    public bool AvailableOnline { get; set; } = true;
    public bool IsActive { get; set; } = true;

    public bool IsStockTracked => ProductType is "stocked" or "ingredient" or "prepared";
}

public class ProductVariant : BaseEntity
{
    public Guid ProductId { get; set; }
    public string Name { get; set; } = "";
    public string? Sku { get; set; }
    public string? Barcode { get; set; }
    public decimal Price { get; set; }
    public decimal Cost { get; set; }
    public bool IsActive { get; set; } = true;
}

public class ProductPack : BaseEntity
{
    public Guid ProductId { get; set; }
    public string Name { get; set; } = "";
    public decimal Quantity { get; set; }
    public string? Barcode { get; set; }
    public decimal Price { get; set; }
}

public class ModifierGroup : BaseEntity
{
    public string Name { get; set; } = "";
    public int MinSelect { get; set; }
    public int MaxSelect { get; set; } = 1;
    public bool IsRequired { get; set; }
}

public class Modifier : BaseEntity
{
    public Guid GroupId { get; set; }
    public string Name { get; set; } = "";
    public decimal Price { get; set; }
    public bool IsActive { get; set; } = true;
}

public class ProductModifierGroup : BaseEntity
{
    public Guid ProductId { get; set; }
    public Guid GroupId { get; set; }
}

// ---------------- Inventory ----------------
public class StorageLocation : BaseEntity
{
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public string? LocationType { get; set; }
}

public class StockLevel : BaseEntity
{
    public Guid ProductId { get; set; }
    public Guid BranchId { get; set; }
    public Guid? StorageLocationId { get; set; }
    public decimal Quantity { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class StockBatch : BaseEntity
{
    public Guid ProductId { get; set; }
    public Guid BranchId { get; set; }
    public string BatchNo { get; set; } = "";
    public string? LotNo { get; set; }
    public DateOnly? ExpiryDate { get; set; }
    public decimal Quantity { get; set; }
    public decimal Cost { get; set; }
    public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
}

public class StockMovement : BaseEntity
{
    public Guid ProductId { get; set; }
    public Guid BranchId { get; set; }
    public string MovementType { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal UnitCost { get; set; }
    public string? Reference { get; set; }
    public string? Reason { get; set; }
    public Guid? UserId { get; set; }
    public Guid? BatchId { get; set; }
}

public class StockTransfer : BaseEntity
{
    public string TransferNo { get; set; } = "";
    public Guid FromBranchId { get; set; }
    public Guid ToBranchId { get; set; }
    public string Status { get; set; } = "draft";
    public string? Notes { get; set; }
    public DateTime? CompletedAt { get; set; }
    public Guid? UserId { get; set; }
}

public class StockTransferItem : BaseEntity
{
    public Guid TransferId { get; set; }
    public Guid ProductId { get; set; }
    public decimal Quantity { get; set; }
}

public class StockCount : BaseEntity
{
    public string CountNo { get; set; } = "";
    public Guid BranchId { get; set; }
    public string CountType { get; set; } = "cycle";
    public string Status { get; set; } = "in_progress";
    public string? Notes { get; set; }
    public DateTime? CompletedAt { get; set; }
    public Guid? UserId { get; set; }
}

public class StockCountItem : BaseEntity
{
    public Guid CountId { get; set; }
    public Guid ProductId { get; set; }
    public decimal ExpectedQty { get; set; }
    public decimal? CountedQty { get; set; }
}

// ---------------- Purchasing ----------------
public class Supplier : BaseEntity
{
    public string Name { get; set; } = "";
    public string? ContactName { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Address { get; set; }
    public string? TaxNumber { get; set; }
    public string? PaymentTerms { get; set; }
    public decimal Balance { get; set; }
    public bool IsActive { get; set; } = true;
}

public class PurchaseOrder : BaseEntity
{
    public string PoNumber { get; set; } = "";
    public Guid SupplierId { get; set; }
    public Guid BranchId { get; set; }
    public string Status { get; set; } = "draft";
    public DateTime OrderDate { get; set; } = DateTime.UtcNow;
    public DateOnly? ExpectedDate { get; set; }
    public decimal Subtotal { get; set; }
    public decimal TaxTotal { get; set; }
    public decimal Total { get; set; }
    public string? Notes { get; set; }
    public Guid? UserId { get; set; }
}

public class PurchaseOrderItem : BaseEntity
{
    public Guid PurchaseOrderId { get; set; }
    public Guid ProductId { get; set; }
    public decimal Quantity { get; set; }
    public decimal ReceivedQty { get; set; }
    public decimal UnitCost { get; set; }
    public decimal TaxRate { get; set; }
}

public class GoodsReceipt : BaseEntity
{
    public string ReceiptNo { get; set; } = "";
    public Guid? PurchaseOrderId { get; set; }
    public Guid SupplierId { get; set; }
    public Guid BranchId { get; set; }
    public decimal Total { get; set; }
    public string? Notes { get; set; }
    public Guid? UserId { get; set; }
}

public class SupplierInvoice : BaseEntity
{
    public string InvoiceNo { get; set; } = "";
    public Guid SupplierId { get; set; }
    public Guid? PurchaseOrderId { get; set; }
    public DateOnly InvoiceDate { get; set; } = DateOnly.FromDateTime(DateTime.UtcNow);
    public DateOnly? DueDate { get; set; }
    public decimal Amount { get; set; }
    public decimal PaidAmount { get; set; }
    public string Status { get; set; } = "unpaid";
}

public class PurchaseReturn : BaseEntity
{
    public string ReturnNo { get; set; } = "";
    public Guid SupplierId { get; set; }
    public Guid BranchId { get; set; }
    public string? Reason { get; set; }
    public decimal Total { get; set; }
    public string Status { get; set; } = "completed";
    public Guid? UserId { get; set; }
}

public class PurchaseReturnItem : BaseEntity
{
    public Guid PurchaseReturnId { get; set; }
    public Guid ProductId { get; set; }
    public decimal Quantity { get; set; }
    public decimal UnitCost { get; set; }
}

// ---------------- Customers & marketing ----------------
public class CustomerGroup : BaseEntity
{
    public string Name { get; set; } = "";
    public decimal DiscountPercent { get; set; }
    public string? Description { get; set; }
}

public class LoyaltyTier : BaseEntity
{
    public string Name { get; set; } = "";
    public int MinPoints { get; set; }
    public decimal PointsMultiplier { get; set; } = 1;
    public string? Benefits { get; set; }
}

public class Customer : BaseEntity
{
    public string Name { get; set; } = "";
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Address { get; set; }
    public Guid? GroupId { get; set; }
    public int LoyaltyPoints { get; set; }
    public Guid? TierId { get; set; }
    public decimal StoreCredit { get; set; }
    public decimal AccountBalance { get; set; }
    public decimal CreditLimit { get; set; }
    public DateOnly? Birthday { get; set; }
    public string? ContactPreference { get; set; }
    public bool MarketingOptIn { get; set; }
    public string? Allergies { get; set; }
    public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;
}

public class CustomerLedgerEntry : BaseEntity
{
    public Guid CustomerId { get; set; }
    public string EntryType { get; set; } = "";
    public decimal Amount { get; set; }
    public decimal BalanceAfter { get; set; }
    public string? Reference { get; set; }
    public string? Notes { get; set; }
}

public class GiftCard : BaseEntity
{
    public string Code { get; set; } = "";
    public decimal InitialBalance { get; set; }
    public decimal Balance { get; set; }
    public Guid? CustomerId { get; set; }
    public DateOnly? ExpiresAt { get; set; }
    public bool IsActive { get; set; } = true;
}

public class Coupon : BaseEntity
{
    public string Code { get; set; } = "";
    public string? Description { get; set; }
    public string DiscountType { get; set; } = "percent";
    public decimal Value { get; set; }
    public decimal MinSpend { get; set; }
    public int? MaxUses { get; set; }
    public int UsedCount { get; set; }
    public DateTime? ValidFrom { get; set; }
    public DateTime? ValidTo { get; set; }
    public Guid? CustomerGroupId { get; set; }
    public bool IsActive { get; set; } = true;
}

public class Promotion : BaseEntity
{
    public string Name { get; set; } = "";
    public string PromoType { get; set; } = "percent_off";
    public int BuyQty { get; set; } = 1;
    public int GetQty { get; set; }
    public decimal DiscountValue { get; set; }
    public decimal? BundlePrice { get; set; }
    public Guid[] ProductIds { get; set; } = [];
    public Guid[] CategoryIds { get; set; } = [];
    public Guid? CustomerGroupId { get; set; }
    public Guid[] BranchIds { get; set; } = [];
    public DateTime? StartAt { get; set; }
    public DateTime? EndAt { get; set; }
    public int[] DaysOfWeek { get; set; } = [];
    public TimeOnly? StartTime { get; set; }
    public TimeOnly? EndTime { get; set; }
    public bool MembersOnly { get; set; }
    public int Priority { get; set; }
    public bool IsActive { get; set; } = true;
}

// ---------------- Cash ----------------
public class Shift : BaseEntity
{
    public Guid BranchId { get; set; }
    public Guid? RegisterId { get; set; }
    public Guid UserId { get; set; }
    public DateTime OpenedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ClosedAt { get; set; }
    public decimal OpeningBalance { get; set; }
    public decimal ExpectedCash { get; set; }
    public decimal? CountedCash { get; set; }
    public decimal? Variance { get; set; }
    public decimal CashSales { get; set; }
    public decimal CardSales { get; set; }
    public decimal OtherSales { get; set; }
    public string Status { get; set; } = "open";
    public string? Notes { get; set; }
}

public class CashMovement : BaseEntity
{
    public Guid ShiftId { get; set; }
    public string MovementType { get; set; } = "";
    public decimal Amount { get; set; }
    public string? Reason { get; set; }
    public Guid? UserId { get; set; }
}

// ---------------- Restaurant ----------------
public class Floor : BaseEntity
{
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public int SortOrder { get; set; }
}

public class DiningTable : BaseEntity
{
    public Guid FloorId { get; set; }
    public string Name { get; set; } = "";
    public int Seats { get; set; } = 4;
    public string Shape { get; set; } = "square";
    public int PosX { get; set; }
    public int PosY { get; set; }
    public string Status { get; set; } = "available";
    public Guid? CurrentOrderId { get; set; }
}

public class Reservation : BaseEntity
{
    public Guid? TableId { get; set; }
    public Guid? BranchId { get; set; }
    public Guid? CustomerId { get; set; }
    public string CustomerName { get; set; } = "";
    public string? Phone { get; set; }
    public int PartySize { get; set; } = 2;
    public DateTime ReservedAt { get; set; }
    public int DurationMinutes { get; set; } = 90;
    public string Status { get; set; } = "booked";
    public string? Notes { get; set; }
}

// ---------------- Sales ----------------
public class Order : BaseEntity
{
    public string OrderNumber { get; set; } = "";
    public string? ClientRef { get; set; }
    public Guid BranchId { get; set; }
    public Guid? RegisterId { get; set; }
    public Guid? ShiftId { get; set; }
    public Guid? UserId { get; set; }
    public Guid? CustomerId { get; set; }
    public Guid? TableId { get; set; }
    public string OrderType { get; set; } = "counter";
    public string Channel { get; set; } = "pos";
    public string Status { get; set; } = "open";
    public string? FulfillmentStatus { get; set; }
    public int Guests { get; set; }
    public decimal Subtotal { get; set; }
    public decimal DiscountTotal { get; set; }
    public decimal TaxTotal { get; set; }
    public decimal ServiceCharge { get; set; }
    public decimal Tip { get; set; }
    public decimal Total { get; set; }
    public decimal PaidTotal { get; set; }
    public decimal ChangeDue { get; set; }
    public decimal BalanceDue { get; set; }
    public string? CouponCode { get; set; }
    public int LoyaltyEarned { get; set; }
    public int LoyaltyRedeemed { get; set; }
    public string? Notes { get; set; }
    public string? CustomerName { get; set; }
    public string? CustomerPhone { get; set; }
    public string? DeliveryAddress { get; set; }
    public DateTime? ScheduledFor { get; set; }
    public Guid? ParentOrderId { get; set; }
    public string? ExternalRef { get; set; }
    public DateTime? CompletedAt { get; set; }
    public string? VoidReason { get; set; }
}

public class OrderItem : BaseEntity
{
    public Guid OrderId { get; set; }
    public Guid? ProductId { get; set; }
    public Guid? VariantId { get; set; }
    public string Name { get; set; } = "";
    public string? Sku { get; set; }
    public decimal Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal Cost { get; set; }
    public decimal Discount { get; set; }
    public decimal TaxRate { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal LineTotal { get; set; }
    [Column(TypeName = "jsonb")] public string? Modifiers { get; set; }
    public string? Notes { get; set; }
    public string? AllergyNotes { get; set; }
    public int Course { get; set; } = 1;
    public int? Seat { get; set; }
    public Guid? KitchenStationId { get; set; }
    public string KitchenStatus { get; set; } = "none";
    public DateTime? FiredAt { get; set; }
    public DateTime? ReadyAt { get; set; }
    public bool IsVoid { get; set; }
    public string? VoidReason { get; set; }
    public Guid? PromotionId { get; set; }
    public decimal? PickedQty { get; set; }
    public Guid? SubstituteProductId { get; set; }
    public decimal ReturnedQty { get; set; }
}

public class Payment : BaseEntity
{
    public Guid OrderId { get; set; }
    public Guid? ShiftId { get; set; }
    public string Method { get; set; } = "cash";
    public decimal Amount { get; set; }
    public decimal? Tendered { get; set; }
    public decimal ChangeGiven { get; set; }
    public string? Reference { get; set; }
    public string Status { get; set; } = "captured";
}

public class SaleReturn : BaseEntity
{
    public string ReturnNo { get; set; } = "";
    public Guid OriginalOrderId { get; set; }
    public Guid BranchId { get; set; }
    public Guid? UserId { get; set; }
    public Guid? CustomerId { get; set; }
    public string ReturnType { get; set; } = "refund";
    public string? Reason { get; set; }
    public decimal Total { get; set; }
    public string RefundMethod { get; set; } = "cash";
    public bool Restock { get; set; } = true;
    public Guid? ExchangeOrderId { get; set; }
}

public class SaleReturnItem : BaseEntity
{
    public Guid ReturnId { get; set; }
    public Guid? OrderItemId { get; set; }
    public Guid? ProductId { get; set; }
    public string Name { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal Amount { get; set; }
}

public class CreditNote : BaseEntity
{
    public string CreditNoteNo { get; set; } = "";
    public Guid? CustomerId { get; set; }
    public Guid? ReturnId { get; set; }
    public decimal Amount { get; set; }
    public decimal Balance { get; set; }
    public string Status { get; set; } = "open";
}

// ---------------- Bakery / production ----------------
public class Recipe : BaseEntity
{
    public Guid ProductId { get; set; }
    public string Name { get; set; } = "";
    public decimal YieldQty { get; set; } = 1;
    public string? Instructions { get; set; }
    public decimal LaborCost { get; set; }
    public decimal OverheadCost { get; set; }
    public int? PrepMinutes { get; set; }
}

public class RecipeItem : BaseEntity
{
    public Guid RecipeId { get; set; }
    public Guid IngredientId { get; set; }
    public decimal Quantity { get; set; }
    public decimal WastePercent { get; set; }
}

public class ProductionPlan : BaseEntity
{
    public string PlanNo { get; set; } = "";
    public Guid BranchId { get; set; }
    public DateOnly PlanDate { get; set; }
    public string Status { get; set; } = "planned";
    public string? Notes { get; set; }
    public Guid? UserId { get; set; }
}

public class ProductionItem : BaseEntity
{
    public Guid PlanId { get; set; }
    public Guid ProductId { get; set; }
    public decimal PlannedQty { get; set; }
    public decimal ProducedQty { get; set; }
    public string Status { get; set; } = "pending";
}

public class WasteRecord : BaseEntity
{
    public Guid BranchId { get; set; }
    public Guid ProductId { get; set; }
    public decimal Quantity { get; set; }
    public string WasteType { get; set; } = "waste";
    public decimal UnitCost { get; set; }
    public decimal TotalCost { get; set; }
    public string? Reason { get; set; }
    public Guid? UserId { get; set; }
}

public class AdvanceOrder : BaseEntity
{
    public string OrderNo { get; set; } = "";
    public Guid BranchId { get; set; }
    public Guid? CustomerId { get; set; }
    public string CustomerName { get; set; } = "";
    public string? Phone { get; set; }
    public string OrderKind { get; set; } = "cake";
    public string Fulfillment { get; set; } = "pickup";
    public DateTime DueAt { get; set; }
    public string? DeliveryAddress { get; set; }
    public string? CakeSize { get; set; }
    public string? CakeFlavor { get; set; }
    public string? CakeDesign { get; set; }
    public string? CakeMessage { get; set; }
    [Column(TypeName = "jsonb")] public string Items { get; set; } = "[]";
    public decimal Total { get; set; }
    public decimal Deposit { get; set; }
    public decimal BalanceDue { get; set; }
    public string Status { get; set; } = "confirmed";
    public string ProductionStatus { get; set; } = "not_started";
    public bool ReminderSent { get; set; }
    public string? Notes { get; set; }
    public Guid? SaleOrderId { get; set; }
}

// ---------------- Communication & system ----------------
public class Notification : BaseEntity
{
    public Guid? CustomerId { get; set; }
    public Guid? OrderId { get; set; }
    public string Channel { get; set; } = "sms";
    public string? Recipient { get; set; }
    public string? Subject { get; set; }
    public string Message { get; set; } = "";
    public string Status { get; set; } = "queued";
    public DateTime? SentAt { get; set; }
}

public class FeedbackEntry : BaseEntity
{
    public Guid? CustomerId { get; set; }
    public Guid? OrderId { get; set; }
    public Guid? BranchId { get; set; }
    public string EntryType { get; set; } = "feedback";
    public int? Rating { get; set; }
    public string Message { get; set; } = "";
    public string Status { get; set; } = "open";
    public string? Resolution { get; set; }
}

public class Device : BaseEntity
{
    public Guid? BranchId { get; set; }
    public Guid? RegisterId { get; set; }
    public string DeviceType { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Connection { get; set; }
    [Column(TypeName = "jsonb")] public string? Config { get; set; }
    public bool IsActive { get; set; } = true;
}

public class Integration : BaseEntity
{
    public string Provider { get; set; } = "";
    public string IntegrationType { get; set; } = "";
    [Column(TypeName = "jsonb")] public string? Config { get; set; }
    public bool IsEnabled { get; set; }
    public DateTime? LastSyncAt { get; set; }
}
