// Shapes returned by the .NET API (camelCase JSON).
export type Id = string

export interface Base { id: Id; createdAt: string }

export interface Branch extends Base { name: string; code: string; businessType: string; address?: string; phone?: string; currency: string; isActive: boolean }
export interface Register extends Base { branchId: Id; name: string; code: string; isActive: boolean }
export interface Category extends Base { name: string; parentId?: Id; color?: string; sortOrder: number; kitchenStationId?: Id; isActive: boolean }
export interface TaxRate extends Base { name: string; rate: number; isInclusive: boolean; isDefault: boolean; isActive: boolean }
export interface Unit extends Base { name: string; abbreviation: string; allowFraction: boolean }

export type ProductType = 'stocked' | 'ingredient' | 'prepared' | 'made_to_order' | 'non_stock' | 'service'
export interface Product extends Base {
  name: string; sku?: string; barcode?: string; pluCode?: string; categoryId?: Id; productType: ProductType; unitId?: Id
  price: number; cost: number; memberPrice?: number; taxRateId?: Id; isWeighed: boolean; isAgeRestricted: boolean; minAge?: number
  trackBatches: boolean; trackExpiry: boolean; reorderLevel: number; reorderQty: number; preferredSupplierId?: Id
  dailyLimit?: number; soldOut: boolean; shelfLifeDays?: number; allergens?: string; ingredientsText?: string; description?: string
  imageUrl?: string; kitchenStationId?: Id; availableOnline: boolean; isActive: boolean
}
export interface ProductVariant extends Base { productId: Id; name: string; sku?: string; barcode?: string; price: number; cost: number }
export interface ProductPack extends Base { productId: Id; name: string; quantity: number; barcode?: string; price: number }
export interface ModifierGroup extends Base { name: string; minSelect: number; maxSelect: number; isRequired: boolean }
export interface Modifier extends Base { groupId: Id; name: string; price: number }
export interface Promotion extends Base { name: string; promoType: string; buyQty: number; getQty: number; discountValue: number; bundlePrice?: number; productIds: Id[]; categoryIds: Id[]; isActive: boolean; startAt?: string; endAt?: string }

export interface Catalog {
  branchId: Id
  products: { product: Product; stock: number }[]
  categories: Category[]
  variants: ProductVariant[]
  packs: ProductPack[]
  modifierGroups: ModifierGroup[]
  modifiers: Modifier[]
  productModifierGroups: { productId: Id; groupId: Id }[]
  taxRates: TaxRate[]
  serviceCharges: { name: string; rate: number; orderTypes: string[] }[]
  promotions: Promotion[]
}

export interface Customer extends Base {
  name: string; phone?: string; email?: string; address?: string; groupId?: Id; loyaltyPoints: number; tierId?: Id
  storeCredit: number; accountBalance: number; creditLimit: number; birthday?: string; contactPreference?: string
  marketingOptIn: boolean; allergies?: string; notes?: string; isActive: boolean
}

export interface Order extends Base {
  orderNumber: string; clientRef?: string; branchId: Id; registerId?: Id; shiftId?: Id; userId?: Id; customerId?: Id; tableId?: Id
  orderType: string; channel: string; status: string; fulfillmentStatus?: string; guests: number
  subtotal: number; discountTotal: number; taxTotal: number; serviceCharge: number; tip: number; total: number
  paidTotal: number; changeDue: number; balanceDue: number; couponCode?: string; loyaltyEarned: number; loyaltyRedeemed: number
  notes?: string; customerName?: string; customerPhone?: string; deliveryAddress?: string; scheduledFor?: string
  parentOrderId?: Id; externalRef?: string; completedAt?: string; voidReason?: string
}
export interface OrderItem extends Base {
  orderId: Id; productId?: Id; variantId?: Id; name: string; sku?: string; quantity: number; unitPrice: number; cost: number
  discount: number; taxRate: number; taxAmount: number; lineTotal: number; modifiers?: string; notes?: string; allergyNotes?: string
  course: number; seat?: number; kitchenStationId?: Id; kitchenStatus: string; firedAt?: string; readyAt?: string; isVoid: boolean
  voidReason?: string; promotionId?: Id; pickedQty?: number; substituteProductId?: Id; returnedQty: number
}
export interface Payment extends Base { orderId: Id; method: string; amount: number; tendered?: number; changeGiven: number; reference?: string; status: string }
export interface OrderDetail { order: Order; items: OrderItem[]; payments: Payment[] }

export interface Shift extends Base {
  branchId: Id; registerId?: Id; userId: Id; openedAt: string; closedAt?: string; openingBalance: number; expectedCash: number
  countedCash?: number; variance?: number; cashSales: number; cardSales: number; otherSales: number; status: string; notes?: string
}

export interface AdvanceOrder extends Base {
  orderNo: string; branchId: Id; customerId?: Id; customerName: string; phone?: string; orderKind: string; fulfillment: string
  dueAt: string; deliveryAddress?: string; cakeSize?: string; cakeFlavor?: string; cakeDesign?: string; cakeMessage?: string
  items: string; total: number; deposit: number; balanceDue: number; status: string; productionStatus: string; reminderSent: boolean; notes?: string
}

export interface ReportTable { title: string; columns: string[]; rows: unknown[][]; summary?: Record<string, unknown>; chart?: string }

export interface UserProfile { id: Id; fullName: string; email: string; branchId?: Id; role: string; permissions: string[] }

/** Line in the POS cart before it is sent to the server. */
export interface CartLine {
  key: string
  id?: Id                    // existing order item id (when editing a saved order)
  productId?: Id
  variantId?: Id
  packId?: Id
  name: string
  quantity: number
  unitPrice: number          // display price incl. modifiers
  overridePrice?: number
  discountPercent?: number
  modifiers: { id?: Id; name: string; price: number }[]
  notes?: string
  allergyNotes?: string
  course: number
  seat?: number
  kitchenStatus?: string
  isWeighed?: boolean
  ageRestricted?: boolean
  taxRate: number
  taxInclusive: boolean
}
