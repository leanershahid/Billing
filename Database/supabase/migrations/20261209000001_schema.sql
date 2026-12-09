-- =====================================================================
--  Billing / POS platform – Supabase (PostgreSQL 15+) schema
--  Bakery · Restaurant (food hotel) · Supermarket
--  All tables are accessed by the .NET API through a server-side
--  connection. RLS is enabled with no policies so the public anon key
--  cannot read or write anything directly.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Organisation, locations, users, security
-- ---------------------------------------------------------------------
create table branches (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  code text not null unique,
  business_type text not null default 'mixed',      -- bakery | restaurant | supermarket | mixed
  address text, phone text, email text, tax_number text,
  currency text not null default 'USD',
  timezone text,
  is_active boolean not null default true
);

create table registers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  branch_id uuid not null references branches(id),
  name text not null,
  code text not null,
  is_active boolean not null default true,
  unique (branch_id, code)
);

create table roles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null unique,
  description text,
  permissions text[] not null default '{}'
);

create table app_users (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  full_name text not null,
  email text not null unique,
  password_hash text not null,
  pin text,                                          -- hashed manager / quick-login PIN
  role_id uuid not null references roles(id),
  branch_id uuid references branches(id),
  is_active boolean not null default true,
  last_login_at timestamptz
);

create table activity_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid references app_users(id),
  user_name text,
  branch_id uuid references branches(id),
  action text not null,
  entity text,
  entity_id text,
  details jsonb
);
create index on activity_logs (created_at desc);

create table manager_approvals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  requested_by uuid references app_users(id),
  approved_by uuid references app_users(id),
  action text not null,
  reason text,
  reference text,
  amount numeric(14,2),
  used boolean not null default false
);

create table settings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  key text not null unique,
  value jsonb not null
);

-- ---------------------------------------------------------------------
-- Tax, charges, kitchen stations
-- ---------------------------------------------------------------------
create table tax_rates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  rate numeric(7,4) not null,                         -- 0.0500 = 5 %
  is_inclusive boolean not null default false,
  is_default boolean not null default false,
  is_active boolean not null default true
);

create table service_charges (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  rate numeric(7,4) not null,
  order_types text[] not null default '{}',           -- empty = all order types
  is_active boolean not null default true
);

create table kitchen_stations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  branch_id uuid references branches(id),
  name text not null,
  printer_name text,
  color text,
  is_active boolean not null default true
);

-- ---------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------
create table units (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  abbreviation text not null,
  allow_fraction boolean not null default false,
  base_unit_id uuid references units(id),
  conversion_factor numeric(14,6) not null default 1
);

create table categories (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  parent_id uuid references categories(id),
  color text,
  sort_order int not null default 0,
  kitchen_station_id uuid references kitchen_stations(id),
  is_active boolean not null default true
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  contact_name text, phone text, email text, address text, tax_number text,
  payment_terms text,
  balance numeric(14,2) not null default 0,
  is_active boolean not null default true
);

create table products (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  sku text unique,
  barcode text unique,
  plu_code text unique,
  category_id uuid references categories(id),
  -- stocked | ingredient | prepared (produced ahead) | made_to_order (recipe deducted on sale) | non_stock | service
  product_type text not null default 'stocked',
  unit_id uuid references units(id),
  price numeric(14,2) not null default 0,
  cost numeric(14,4) not null default 0,
  member_price numeric(14,2),
  tax_rate_id uuid references tax_rates(id),
  is_weighed boolean not null default false,
  is_age_restricted boolean not null default false,
  min_age int,
  track_batches boolean not null default false,
  track_expiry boolean not null default false,
  reorder_level numeric(14,3) not null default 0,
  reorder_qty numeric(14,3) not null default 0,
  preferred_supplier_id uuid references suppliers(id),
  daily_limit numeric(14,3),
  sold_out boolean not null default false,
  shelf_life_days int,
  allergens text,
  ingredients_text text,
  description text,
  image_url text,
  kitchen_station_id uuid references kitchen_stations(id),
  available_online boolean not null default true,
  is_active boolean not null default true
);
create index on products (category_id);
create index on products using gin (to_tsvector('simple', name));

create table product_variants (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id uuid not null references products(id) on delete cascade,
  name text not null,
  sku text unique,
  barcode text unique,
  price numeric(14,2) not null default 0,
  cost numeric(14,4) not null default 0,
  is_active boolean not null default true
);

create table product_packs (                          -- pack / case / multi-unit barcodes
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id uuid not null references products(id) on delete cascade,
  name text not null,
  quantity numeric(14,3) not null,
  barcode text unique,
  price numeric(14,2) not null default 0
);

create table modifier_groups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  min_select int not null default 0,
  max_select int not null default 1,
  is_required boolean not null default false
);

create table modifiers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  group_id uuid not null references modifier_groups(id) on delete cascade,
  name text not null,
  price numeric(14,2) not null default 0,
  is_active boolean not null default true
);

create table product_modifier_groups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id uuid not null references products(id) on delete cascade,
  group_id uuid not null references modifier_groups(id) on delete cascade,
  unique (product_id, group_id)
);

-- ---------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------
create table storage_locations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  branch_id uuid not null references branches(id),
  name text not null,
  location_type text                                  -- shelf | cold_room | freezer | back_store
);

create table stock_levels (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id uuid not null references products(id) on delete cascade,
  branch_id uuid not null references branches(id),
  storage_location_id uuid references storage_locations(id),
  quantity numeric(14,3) not null default 0,
  updated_at timestamptz not null default now(),
  unique nulls not distinct (product_id, branch_id, storage_location_id)
);

create table stock_batches (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id uuid not null references products(id) on delete cascade,
  branch_id uuid not null references branches(id),
  batch_no text not null,
  lot_no text,
  expiry_date date,
  quantity numeric(14,3) not null default 0,
  cost numeric(14,4) not null default 0,
  received_at timestamptz not null default now()
);
create index on stock_batches (expiry_date);

create table stock_movements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id uuid not null references products(id) on delete cascade,
  branch_id uuid not null references branches(id),
  -- sale | return | purchase | purchase_return | adjustment | transfer_in | transfer_out
  -- production | consumption | waste | count
  movement_type text not null,
  quantity numeric(14,3) not null,                     -- signed
  unit_cost numeric(14,4) not null default 0,
  reference text,
  reason text,
  user_id uuid references app_users(id),
  batch_id uuid references stock_batches(id)
);
create index on stock_movements (product_id, created_at desc);
create index on stock_movements (created_at desc);

create table stock_transfers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  transfer_no text not null unique,
  from_branch_id uuid not null references branches(id),
  to_branch_id uuid not null references branches(id),
  status text not null default 'draft',               -- draft | in_transit | completed | cancelled
  notes text,
  completed_at timestamptz,
  user_id uuid references app_users(id)
);

create table stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  transfer_id uuid not null references stock_transfers(id) on delete cascade,
  product_id uuid not null references products(id),
  quantity numeric(14,3) not null
);

create table stock_counts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  count_no text not null unique,
  branch_id uuid not null references branches(id),
  count_type text not null default 'cycle',           -- cycle | full
  status text not null default 'in_progress',         -- in_progress | completed | cancelled
  notes text,
  completed_at timestamptz,
  user_id uuid references app_users(id)
);

create table stock_count_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  count_id uuid not null references stock_counts(id) on delete cascade,
  product_id uuid not null references products(id),
  expected_qty numeric(14,3) not null default 0,
  counted_qty numeric(14,3)
);

-- ---------------------------------------------------------------------
-- Purchasing
-- ---------------------------------------------------------------------
create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  po_number text not null unique,
  supplier_id uuid not null references suppliers(id),
  branch_id uuid not null references branches(id),
  status text not null default 'draft',               -- draft | ordered | partial | received | cancelled
  order_date timestamptz not null default now(),
  expected_date date,
  subtotal numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  notes text,
  user_id uuid references app_users(id)
);

create table purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  purchase_order_id uuid not null references purchase_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  quantity numeric(14,3) not null,
  received_qty numeric(14,3) not null default 0,
  unit_cost numeric(14,4) not null default 0,
  tax_rate numeric(7,4) not null default 0
);

create table goods_receipts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  receipt_no text not null unique,
  purchase_order_id uuid references purchase_orders(id),
  supplier_id uuid not null references suppliers(id),
  branch_id uuid not null references branches(id),
  total numeric(14,2) not null default 0,
  notes text,
  user_id uuid references app_users(id)
);

create table supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  invoice_no text not null,
  supplier_id uuid not null references suppliers(id),
  purchase_order_id uuid references purchase_orders(id),
  invoice_date date not null default current_date,
  due_date date,
  amount numeric(14,2) not null,
  paid_amount numeric(14,2) not null default 0,
  status text not null default 'unpaid'                -- unpaid | partial | paid
);

create table purchase_returns (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  return_no text not null unique,
  supplier_id uuid not null references suppliers(id),
  branch_id uuid not null references branches(id),
  reason text,
  total numeric(14,2) not null default 0,
  status text not null default 'completed',
  user_id uuid references app_users(id)
);

create table purchase_return_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  purchase_return_id uuid not null references purchase_returns(id) on delete cascade,
  product_id uuid not null references products(id),
  quantity numeric(14,3) not null,
  unit_cost numeric(14,4) not null default 0
);

-- ---------------------------------------------------------------------
-- Customers, loyalty, gift cards, promotions
-- ---------------------------------------------------------------------
create table customer_groups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  discount_percent numeric(5,2) not null default 0,
  description text
);

create table loyalty_tiers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  min_points int not null default 0,
  points_multiplier numeric(5,2) not null default 1,
  benefits text
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  phone text, email text, address text,
  group_id uuid references customer_groups(id),
  loyalty_points int not null default 0,
  tier_id uuid references loyalty_tiers(id),
  store_credit numeric(14,2) not null default 0,
  account_balance numeric(14,2) not null default 0,   -- amount owed on account (credit sales)
  credit_limit numeric(14,2) not null default 0,
  birthday date,
  contact_preference text,                            -- sms | email | whatsapp | none
  marketing_opt_in boolean not null default false,
  allergies text,
  notes text,
  is_active boolean not null default true
);
create index on customers (phone);

create table customer_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  customer_id uuid not null references customers(id) on delete cascade,
  entry_type text not null,                           -- charge | payment | credit | adjustment
  amount numeric(14,2) not null,
  balance_after numeric(14,2) not null,
  reference text,
  notes text
);

create table gift_cards (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  code text not null unique,
  initial_balance numeric(14,2) not null,
  balance numeric(14,2) not null,
  customer_id uuid references customers(id),
  expires_at date,
  is_active boolean not null default true
);

create table coupons (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  code text not null unique,
  description text,
  discount_type text not null default 'percent',      -- percent | fixed
  value numeric(14,2) not null,
  min_spend numeric(14,2) not null default 0,
  max_uses int,
  used_count int not null default 0,
  valid_from timestamptz,
  valid_to timestamptz,
  customer_group_id uuid references customer_groups(id),
  is_active boolean not null default true
);

create table promotions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  -- percent_off | fixed_off | multi_buy (N for price) | bogo (buy X get Y at %) | mix_match | bundle
  promo_type text not null,
  buy_qty int not null default 1,
  get_qty int not null default 0,
  discount_value numeric(14,2) not null default 0,
  bundle_price numeric(14,2),
  product_ids uuid[] not null default '{}',
  category_ids uuid[] not null default '{}',
  customer_group_id uuid references customer_groups(id),
  branch_ids uuid[] not null default '{}',
  start_at timestamptz,
  end_at timestamptz,
  days_of_week int[] not null default '{}',           -- 0 = Sunday
  start_time time,
  end_time time,
  members_only boolean not null default false,
  priority int not null default 0,
  is_active boolean not null default true
);

-- ---------------------------------------------------------------------
-- Cash management
-- ---------------------------------------------------------------------
create table shifts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  branch_id uuid not null references branches(id),
  register_id uuid references registers(id),
  user_id uuid not null references app_users(id),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_balance numeric(14,2) not null default 0,
  expected_cash numeric(14,2) not null default 0,
  counted_cash numeric(14,2),
  variance numeric(14,2),
  cash_sales numeric(14,2) not null default 0,
  card_sales numeric(14,2) not null default 0,
  other_sales numeric(14,2) not null default 0,
  status text not null default 'open',                -- open | closed
  notes text
);

create table cash_movements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  shift_id uuid not null references shifts(id) on delete cascade,
  movement_type text not null,                        -- drop | payout | pay_in | refund
  amount numeric(14,2) not null,
  reason text,
  user_id uuid references app_users(id)
);

-- ---------------------------------------------------------------------
-- Restaurant floor
-- ---------------------------------------------------------------------
create table floors (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  branch_id uuid not null references branches(id),
  name text not null,
  sort_order int not null default 0
);

create table dining_tables (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  floor_id uuid not null references floors(id) on delete cascade,
  name text not null,
  seats int not null default 4,
  shape text not null default 'square',               -- square | round | rect
  pos_x int not null default 0,
  pos_y int not null default 0,
  status text not null default 'available',           -- available | occupied | reserved | cleaning
  current_order_id uuid
);

create table reservations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  table_id uuid references dining_tables(id),
  branch_id uuid references branches(id),
  customer_id uuid references customers(id),
  customer_name text not null,
  phone text,
  party_size int not null default 2,
  reserved_at timestamptz not null,
  duration_minutes int not null default 90,
  status text not null default 'booked',              -- booked | seated | completed | cancelled | no_show
  notes text
);

-- ---------------------------------------------------------------------
-- Sales: orders, items, payments, returns
-- ---------------------------------------------------------------------
create table orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_number text not null unique,
  client_ref text unique,                             -- idempotency key for offline sync
  branch_id uuid not null references branches(id),
  register_id uuid references registers(id),
  shift_id uuid references shifts(id),
  user_id uuid references app_users(id),
  customer_id uuid references customers(id),
  table_id uuid references dining_tables(id),
  -- counter | dine_in | takeaway | delivery | pickup | catering
  order_type text not null default 'counter',
  -- pos | online | phone | delivery_platform | preorder
  channel text not null default 'pos',
  -- open | held | pending | completed | voided | refunded | partially_refunded
  status text not null default 'open',
  -- for online / delivery: received | accepted | picking | preparing | ready | out_for_delivery | delivered | collected
  fulfillment_status text,
  guests int not null default 0,
  subtotal numeric(14,2) not null default 0,
  discount_total numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  service_charge numeric(14,2) not null default 0,
  tip numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  paid_total numeric(14,2) not null default 0,
  change_due numeric(14,2) not null default 0,
  balance_due numeric(14,2) not null default 0,
  coupon_code text,
  loyalty_earned int not null default 0,
  loyalty_redeemed int not null default 0,
  notes text,
  customer_name text,
  customer_phone text,
  delivery_address text,
  scheduled_for timestamptz,
  parent_order_id uuid references orders(id),
  external_ref text,
  completed_at timestamptz,
  void_reason text
);
create index on orders (created_at desc);
create index on orders (status);
create index on orders (branch_id, created_at desc);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid references products(id),
  variant_id uuid references product_variants(id),
  name text not null,
  sku text,
  quantity numeric(14,3) not null,
  unit_price numeric(14,2) not null,
  cost numeric(14,4) not null default 0,
  discount numeric(14,2) not null default 0,
  tax_rate numeric(7,4) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0,
  modifiers jsonb,
  notes text,
  allergy_notes text,
  course int not null default 1,
  seat int,
  kitchen_station_id uuid references kitchen_stations(id),
  -- none | new | held | fired | preparing | ready | served
  kitchen_status text not null default 'none',
  fired_at timestamptz,
  ready_at timestamptz,
  is_void boolean not null default false,
  void_reason text,
  promotion_id uuid references promotions(id),
  picked_qty numeric(14,3),
  substitute_product_id uuid references products(id),
  returned_qty numeric(14,3) not null default 0
);
create index on order_items (order_id);
create index on order_items (kitchen_status) where kitchen_status in ('fired','preparing','ready');

create table payments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid not null references orders(id) on delete cascade,
  shift_id uuid references shifts(id),
  -- cash | card | wallet | gift_card | store_credit | account | loyalty | credit_note | deposit
  method text not null,
  amount numeric(14,2) not null,
  tendered numeric(14,2),
  change_given numeric(14,2) not null default 0,
  reference text,
  status text not null default 'captured'             -- captured | refunded | voided
);
create index on payments (order_id);

create table sale_returns (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  return_no text not null unique,
  original_order_id uuid not null references orders(id),
  branch_id uuid not null references branches(id),
  user_id uuid references app_users(id),
  customer_id uuid references customers(id),
  return_type text not null default 'refund',         -- refund | exchange
  reason text,
  total numeric(14,2) not null default 0,
  refund_method text not null,
  restock boolean not null default true,
  exchange_order_id uuid references orders(id)
);

create table sale_return_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  return_id uuid not null references sale_returns(id) on delete cascade,
  order_item_id uuid references order_items(id),
  product_id uuid references products(id),
  name text not null,
  quantity numeric(14,3) not null,
  unit_price numeric(14,2) not null,
  amount numeric(14,2) not null
);

create table credit_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  credit_note_no text not null unique,
  customer_id uuid references customers(id),
  return_id uuid references sale_returns(id),
  amount numeric(14,2) not null,
  balance numeric(14,2) not null,
  status text not null default 'open'                 -- open | used | void
);

-- ---------------------------------------------------------------------
-- Bakery & kitchen production
-- ---------------------------------------------------------------------
create table recipes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id uuid not null references products(id) on delete cascade,
  name text not null,
  yield_qty numeric(14,3) not null default 1,
  instructions text,
  labor_cost numeric(14,2) not null default 0,
  overhead_cost numeric(14,2) not null default 0,
  prep_minutes int
);

create table recipe_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  recipe_id uuid not null references recipes(id) on delete cascade,
  ingredient_id uuid not null references products(id),
  quantity numeric(14,4) not null,
  waste_percent numeric(5,2) not null default 0
);

create table production_plans (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  plan_no text not null unique,
  branch_id uuid not null references branches(id),
  plan_date date not null,
  status text not null default 'planned',             -- planned | in_progress | completed
  notes text,
  user_id uuid references app_users(id)
);

create table production_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  plan_id uuid not null references production_plans(id) on delete cascade,
  product_id uuid not null references products(id),
  planned_qty numeric(14,3) not null,
  produced_qty numeric(14,3) not null default 0,
  status text not null default 'pending'              -- pending | in_progress | done
);

create table waste_records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  branch_id uuid not null references branches(id),
  product_id uuid not null references products(id),
  quantity numeric(14,3) not null,
  waste_type text not null,                           -- waste | spoilage | sample | production_loss | expired | staff_meal
  unit_cost numeric(14,4) not null default 0,
  total_cost numeric(14,2) not null default 0,
  reason text,
  user_id uuid references app_users(id)
);

create table advance_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_no text not null unique,
  branch_id uuid not null references branches(id),
  customer_id uuid references customers(id),
  customer_name text not null,
  phone text,
  order_kind text not null default 'cake',            -- cake | bread | catering | seasonal | other
  fulfillment text not null default 'pickup',         -- pickup | delivery | catering
  due_at timestamptz not null,
  delivery_address text,
  cake_size text, cake_flavor text, cake_design text, cake_message text,
  items jsonb not null default '[]',
  total numeric(14,2) not null default 0,
  deposit numeric(14,2) not null default 0,
  balance_due numeric(14,2) not null default 0,
  status text not null default 'confirmed',           -- pending | confirmed | in_production | ready | completed | cancelled
  production_status text not null default 'not_started',
  reminder_sent boolean not null default false,
  notes text,
  sale_order_id uuid references orders(id)
);
create index on advance_orders (due_at);

-- ---------------------------------------------------------------------
-- Customer communication, feedback, devices, integrations
-- ---------------------------------------------------------------------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  customer_id uuid references customers(id),
  order_id uuid references orders(id),
  channel text not null default 'sms',                -- sms | email | whatsapp | push
  recipient text,
  subject text,
  message text not null,
  status text not null default 'queued',              -- queued | sent | failed
  sent_at timestamptz
);

create table feedback_entries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  customer_id uuid references customers(id),
  order_id uuid references orders(id),
  branch_id uuid references branches(id),
  entry_type text not null default 'feedback',        -- feedback | complaint | compliment
  rating int,
  message text not null,
  status text not null default 'open',                -- open | in_progress | resolved
  resolution text
);

create table devices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  branch_id uuid references branches(id),
  register_id uuid references registers(id),
  -- receipt_printer | label_printer | scanner | scale | cash_drawer | kitchen_display | payment_terminal
  device_type text not null,
  name text not null,
  connection text,                                    -- browser | serial | usb | network
  config jsonb,
  is_active boolean not null default true
);

create table integrations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  provider text not null,
  integration_type text not null,                     -- payment | accounting | ecommerce | delivery | messaging
  config jsonb,
  is_enabled boolean not null default false,
  last_sync_at timestamptz
);

alter table dining_tables
  add constraint dining_tables_current_order_fk foreign key (current_order_id) references orders(id) on delete set null;

-- ---------------------------------------------------------------------
-- Lock every table from direct anon/authenticated access (API only)
-- ---------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;
