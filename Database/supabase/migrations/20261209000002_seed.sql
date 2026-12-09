-- =====================================================================
--  Seed data: roles, a demo branch, taxes, catalogue for bakery,
--  restaurant and supermarket. The first admin user is created by the
--  API on startup from appsettings (Seed:AdminEmail / Seed:AdminPassword).
-- =====================================================================

insert into roles (name, description, permissions) values
 ('Admin',      'Full access', array['*']),
 ('Manager',    'Store manager',
   array['pos.sell','pos.discount','pos.price_override','pos.void','pos.refund','pos.open_drawer','pos.age_override',
         'orders.view','shifts.manage','inventory.view','inventory.manage','purchasing.manage','bakery.manage',
         'restaurant.manage','kitchen.view','customers.manage','promotions.manage','reports.view','approvals.grant']),
 ('Cashier',    'Front counter', array['pos.sell','orders.view','kitchen.view','inventory.view']),
 ('Waiter',     'Floor staff',   array['pos.sell','orders.view','kitchen.view']),
 ('Kitchen',    'Kitchen / bakery production', array['kitchen.view','bakery.manage','inventory.view']),
 ('Stock Clerk','Inventory and purchasing', array['inventory.view','inventory.manage','purchasing.manage']);

insert into branches (name, code, business_type, address, phone, currency)
values ('Main Store', 'MAIN', 'mixed', '1 Market Street', '+1 555 0100', 'USD');

insert into registers (branch_id, name, code)
select id, 'Counter 1', 'R1' from branches where code = 'MAIN'
union all select id, 'Counter 2', 'R2' from branches where code = 'MAIN'
union all select id, 'Express Lane', 'R3' from branches where code = 'MAIN';

insert into storage_locations (branch_id, name, location_type)
select id, 'Shop Floor', 'shelf' from branches where code = 'MAIN'
union all select id, 'Cold Room', 'cold_room' from branches where code = 'MAIN'
union all select id, 'Back Store', 'back_store' from branches where code = 'MAIN';

insert into tax_rates (name, rate, is_inclusive, is_default) values
 ('Standard 5%', 0.05, false, true),
 ('Zero rated', 0, false, false),
 ('Alcohol 12%', 0.12, false, false);

insert into service_charges (name, rate, order_types) values ('Dine-in service', 0.10, array['dine_in']);

insert into kitchen_stations (branch_id, name, color)
select id, 'Grill', '#B5562F' from branches where code='MAIN'
union all select id, 'Bakery', '#A47148' from branches where code='MAIN'
union all select id, 'Drinks', '#5A7D8C' from branches where code='MAIN';

insert into units (name, abbreviation, allow_fraction) values
 ('Piece', 'pc', false), ('Kilogram', 'kg', true), ('Gram', 'g', true),
 ('Litre', 'L', true), ('Pack', 'pk', false), ('Case', 'cs', false);

insert into categories (name, color, sort_order, kitchen_station_id) values
 ('Breads',        '#C89B6D', 1, (select id from kitchen_stations where name='Bakery')),
 ('Cakes',         '#B07A56', 2, (select id from kitchen_stations where name='Bakery')),
 ('Pastries',      '#D2A679', 3, (select id from kitchen_stations where name='Bakery')),
 ('Mains',         '#8C5A3C', 4, (select id from kitchen_stations where name='Grill')),
 ('Beverages',     '#6F8F8A', 5, (select id from kitchen_stations where name='Drinks')),
 ('Produce',       '#7C9A5B', 6, null),
 ('Grocery',       '#9C8467', 7, null),
 ('Dairy',         '#B9A68C', 8, null),
 ('Alcohol',       '#7A4A3A', 9, null),
 ('Ingredients',   '#A89683', 10, null);

insert into suppliers (name, contact_name, phone, email, payment_terms) values
 ('Golden Mills Flour Co.', 'Ravi', '+1 555 0111', 'orders@goldenmills.example', 'Net 30'),
 ('Fresh Farms Produce',    'Maya', '+1 555 0122', 'sales@freshfarms.example',   'Net 7'),
 ('Metro Beverage Dist.',   'Leo',  '+1 555 0133', 'hello@metrobev.example',     'Net 15');

-- Ingredients
insert into products (name, sku, category_id, product_type, unit_id, price, cost, reorder_level, reorder_qty, available_online, tax_rate_id, preferred_supplier_id)
select v.name, v.sku, (select id from categories where name='Ingredients'), 'ingredient',
       (select id from units where abbreviation = v.unit), 0, v.cost, v.rl, v.rq, false,
       (select id from tax_rates where name='Zero rated'), (select id from suppliers where name = v.sup)
from (values
  ('Flour (bread)',  'ING-FLOUR', 'kg', 0.90, 20, 50, 'Golden Mills Flour Co.'),
  ('Sugar',          'ING-SUGAR', 'kg', 1.10, 10, 25, 'Golden Mills Flour Co.'),
  ('Butter',         'ING-BUTTER','kg', 7.50,  5, 10, 'Fresh Farms Produce'),
  ('Eggs',           'ING-EGG',   'pc', 0.25, 60, 180,'Fresh Farms Produce'),
  ('Yeast',          'ING-YEAST', 'kg', 6.00,  1, 2,  'Golden Mills Flour Co.'),
  ('Milk',           'ING-MILK',  'L',  1.20, 10, 20, 'Fresh Farms Produce'),
  ('Cocoa powder',   'ING-COCOA', 'kg', 9.00,  1, 3,  'Golden Mills Flour Co.'),
  ('Beef patty',     'ING-PATTY', 'pc', 1.40, 20, 60, 'Fresh Farms Produce'),
  ('Burger bun',     'ING-BUN',   'pc', 0.30, 20, 60, 'Golden Mills Flour Co.')
) as v(name, sku, unit, cost, rl, rq, sup);

-- Bakery finished goods (produced ahead)
insert into products (name, sku, barcode, category_id, product_type, unit_id, price, cost, daily_limit, shelf_life_days, allergens, ingredients_text, kitchen_station_id, tax_rate_id, track_expiry)
select v.name, v.sku, v.barcode, (select id from categories where name = v.cat), 'prepared',
       (select id from units where abbreviation='pc'), v.price, v.cost, v.lim, v.life, v.allergens, v.ingr,
       (select id from kitchen_stations where name='Bakery'), (select id from tax_rates where is_default), true
from (values
  ('Sourdough Loaf',     'BAK-SOUR',  '2000000000015', 'Breads',   6.50, 1.20, 40, 3, 'Gluten',                'Flour, water, salt, yeast'),
  ('Butter Croissant',   'BAK-CROI',  '2000000000022', 'Pastries', 3.25, 0.70, 80, 2, 'Gluten, Milk, Egg',     'Flour, butter, sugar, egg, milk, yeast'),
  ('Chocolate Cake 8"',  'BAK-CHOC8', '2000000000039', 'Cakes',   32.00, 8.50, 10, 4, 'Gluten, Milk, Egg',     'Flour, sugar, cocoa, butter, egg, milk'),
  ('Cinnamon Roll',      'BAK-CINR',  '2000000000046', 'Pastries', 3.75, 0.65, 60, 2, 'Gluten, Milk',          'Flour, butter, sugar, cinnamon, milk')
) as v(name, sku, barcode, cat, price, cost, lim, life, allergens, ingr);

-- Restaurant menu (made to order, recipe deducted)
insert into products (name, sku, category_id, product_type, unit_id, price, cost, kitchen_station_id, tax_rate_id)
select v.name, v.sku, (select id from categories where name = v.cat), 'made_to_order',
       (select id from units where abbreviation='pc'), v.price, v.cost,
       (select id from kitchen_stations where name = v.st), (select id from tax_rates where is_default)
from (values
  ('Classic Burger',  'MENU-BURG', 'Mains',     12.50, 3.10, 'Grill'),
  ('Grilled Chicken', 'MENU-CHIK', 'Mains',     14.00, 4.20, 'Grill'),
  ('Cappuccino',      'MENU-CAPP', 'Beverages',  4.20, 0.80, 'Drinks'),
  ('Fresh Orange Juice','MENU-OJ', 'Beverages',  5.00, 1.30, 'Drinks')
) as v(name, sku, cat, price, cost, st);

-- Supermarket goods
insert into products (name, sku, barcode, plu_code, category_id, product_type, unit_id, price, cost, member_price, is_weighed, is_age_restricted, min_age, reorder_level, reorder_qty, track_batches, track_expiry, tax_rate_id, preferred_supplier_id)
select v.name, v.sku, v.barcode, v.plu, (select id from categories where name = v.cat), 'stocked',
       (select id from units where abbreviation = v.unit), v.price, v.cost, v.member, v.weighed, v.age, v.min_age,
       v.rl, v.rq, v.batches, v.expiry,
       (select id from tax_rates where name = v.tax), (select id from suppliers where name = v.sup)
from (values
  ('Bananas (per kg)',      'PRD-BAN',  null,            '4011', 'Produce',  'kg', 1.99, 0.80, null::numeric, true,  false, null::int, 20, 50, false, false, 'Zero rated',   'Fresh Farms Produce'),
  ('Tomatoes (per kg)',     'PRD-TOM',  null,            '4087', 'Produce',  'kg', 3.49, 1.40, null,          true,  false, null,      15, 40, false, false, 'Zero rated',   'Fresh Farms Produce'),
  ('Whole Milk 1L',         'GRO-MILK', '5000112345670', null,   'Dairy',    'pc', 1.79, 1.05, 1.59,          false, false, null,      24, 96, true,  true,  'Zero rated',   'Fresh Farms Produce'),
  ('Cola 330ml',            'GRO-COLA', '5449000000996', null,   'Beverages','pc', 1.25, 0.55, null,          false, false, null,      48, 240,false, false, 'Standard 5%',  'Metro Beverage Dist.'),
  ('Pasta 500g',            'GRO-PAST', '8076800195057', null,   'Grocery',  'pc', 2.10, 1.10, 1.89,          false, false, null,      30, 120,false, false, 'Standard 5%',  'Golden Mills Flour Co.'),
  ('Red Wine 750ml',        'ALC-WINE', '3263280112345', null,   'Alcohol',  'pc',14.99, 7.50, null,          false, true,  21,        12, 36, false, false, 'Alcohol 12%',  'Metro Beverage Dist.')
) as v(name, sku, barcode, plu, cat, unit, price, cost, member, weighed, age, min_age, rl, rq, batches, expiry, tax, sup);

insert into product_packs (product_id, name, quantity, barcode, price)
select id, 'Case of 24', 24, '15449000000993', 26.00 from products where sku='GRO-COLA';

insert into product_variants (product_id, name, sku, price, cost)
select id, 'Small', 'MENU-CAPP-S', 3.60, 0.65 from products where sku='MENU-CAPP'
union all select id, 'Large', 'MENU-CAPP-L', 4.80, 0.95 from products where sku='MENU-CAPP';

insert into modifier_groups (name, min_select, max_select, is_required) values
 ('Burger doneness', 1, 1, true), ('Burger add-ons', 0, 5, false), ('Milk options', 0, 1, false);
insert into modifiers (group_id, name, price)
select id, 'Medium', 0 from modifier_groups where name='Burger doneness'
union all select id, 'Well done', 0 from modifier_groups where name='Burger doneness'
union all select id, 'Extra cheese', 1.00 from modifier_groups where name='Burger add-ons'
union all select id, 'Bacon', 1.50 from modifier_groups where name='Burger add-ons'
union all select id, 'No onion', 0 from modifier_groups where name='Burger add-ons'
union all select id, 'Oat milk', 0.60 from modifier_groups where name='Milk options'
union all select id, 'Almond milk', 0.60 from modifier_groups where name='Milk options';
insert into product_modifier_groups (product_id, group_id)
select p.id, g.id from products p, modifier_groups g where p.sku='MENU-BURG' and g.name in ('Burger doneness','Burger add-ons')
union all select p.id, g.id from products p, modifier_groups g where p.sku='MENU-CAPP' and g.name='Milk options';

-- Recipes
insert into recipes (product_id, name, yield_qty, labor_cost, overhead_cost, prep_minutes)
select id, 'Butter Croissant batch', 24, 12, 4, 180 from products where sku='BAK-CROI'
union all select id, 'Sourdough batch', 10, 8, 3, 1440 from products where sku='BAK-SOUR'
union all select id, 'Chocolate cake', 1, 4, 1, 90 from products where sku='BAK-CHOC8'
union all select id, 'Classic burger', 1, 0, 0, 12 from products where sku='MENU-BURG';

insert into recipe_items (recipe_id, ingredient_id, quantity, waste_percent)
select r.id, i.id, v.qty, v.waste from (values
  ('Butter Croissant batch', 'ING-FLOUR', 2.0, 2), ('Butter Croissant batch', 'ING-BUTTER', 1.2, 0),
  ('Butter Croissant batch', 'ING-SUGAR', 0.2, 0), ('Butter Croissant batch', 'ING-EGG', 4, 0),
  ('Butter Croissant batch', 'ING-YEAST', 0.05, 0), ('Butter Croissant batch', 'ING-MILK', 0.5, 0),
  ('Sourdough batch', 'ING-FLOUR', 5.0, 3),
  ('Chocolate cake', 'ING-FLOUR', 0.35, 0), ('Chocolate cake', 'ING-SUGAR', 0.3, 0), ('Chocolate cake', 'ING-COCOA', 0.08, 0),
  ('Chocolate cake', 'ING-BUTTER', 0.25, 0), ('Chocolate cake', 'ING-EGG', 4, 0),
  ('Classic burger', 'ING-PATTY', 1, 0), ('Classic burger', 'ING-BUN', 1, 0)
) as v(recipe, sku, qty, waste)
join recipes r on r.name = v.recipe join products i on i.sku = v.sku;

-- Opening stock
insert into stock_levels (product_id, branch_id, quantity)
select p.id, b.id,
  case p.product_type when 'ingredient' then 100 when 'prepared' then 30 when 'stocked' then 120 else 0 end
from products p cross join branches b
where p.product_type in ('ingredient','prepared','stocked');

insert into stock_batches (product_id, branch_id, batch_no, expiry_date, quantity, cost)
select p.id, b.id, 'B-OPEN-1', current_date + 10, 120, p.cost
from products p cross join branches b where p.sku = 'GRO-MILK';

-- Customers & loyalty
insert into customer_groups (name, discount_percent, description) values
 ('Retail', 0, 'Walk-in customers'), ('Members', 0, 'Loyalty members – member pricing'),
 ('Wholesale', 10, 'Trade / wholesale accounts'), ('Staff', 15, 'Employee discount');
insert into loyalty_tiers (name, min_points, points_multiplier, benefits) values
 ('Bronze', 0, 1, 'Earn 1 pt per $1'), ('Silver', 500, 1.25, 'Birthday treat'), ('Gold', 2000, 1.5, 'Free delivery, priority cake orders');
insert into customers (name, phone, email, group_id, loyalty_points, tier_id, credit_limit, contact_preference, marketing_opt_in)
values
 ('Walk-in Customer', null, null, (select id from customer_groups where name='Retail'), 0, null, 0, 'none', false),
 ('Aisha Khan', '+1 555 0200', 'aisha@example.com', (select id from customer_groups where name='Members'), 640,
   (select id from loyalty_tiers where name='Silver'), 0, 'sms', true),
 ('Cafe Corner LLC', '+1 555 0300', 'accounts@cafecorner.example', (select id from customer_groups where name='Wholesale'), 0, null, 2000, 'email', false);

insert into coupons (code, description, discount_type, value, min_spend) values
 ('WELCOME10', '10% off first order', 'percent', 10, 20),
 ('SAVE5', '$5 off over $50', 'fixed', 5, 50);

insert into promotions (name, promo_type, buy_qty, get_qty, discount_value, bundle_price, product_ids, is_active)
select 'Cola 3 for $3', 'multi_buy', 3, 0, 0, 3.00, array[id], true from products where sku='GRO-COLA'
union all
select 'Croissant buy 5 get 1 free', 'bogo', 5, 1, 100, null, array[id], true from products where sku='BAK-CROI';

insert into gift_cards (code, initial_balance, balance) values ('GC-1000-0001', 50, 50);

-- Restaurant floor
insert into floors (branch_id, name, sort_order) select id, 'Main Hall', 1 from branches where code='MAIN';
insert into floors (branch_id, name, sort_order) select id, 'Terrace', 2 from branches where code='MAIN';
insert into dining_tables (floor_id, name, seats, shape, pos_x, pos_y)
select f.id, 'T' || g, case when g % 3 = 0 then 6 else 4 end, case when g % 2 = 0 then 'round' else 'square' end,
       ((g - 1) % 4) * 160 + 30, ((g - 1) / 4) * 150 + 30
from floors f, generate_series(1, 8) g where f.name = 'Main Hall';
insert into dining_tables (floor_id, name, seats, shape, pos_x, pos_y)
select f.id, 'P' || g, 2, 'round', (g - 1) * 140 + 30, 40 from floors f, generate_series(1, 4) g where f.name = 'Terrace';

-- Devices & integrations placeholders
insert into devices (device_type, name, connection) values
 ('receipt_printer', 'Front receipt printer (80mm)', 'browser'),
 ('label_printer', 'Label printer', 'browser'),
 ('scale', 'Checkout scale', 'serial'),
 ('cash_drawer', 'Cash drawer (via printer)', 'serial'),
 ('kitchen_display', 'Kitchen screen – Grill', 'browser');
insert into integrations (provider, integration_type, is_enabled) values
 ('Stripe Terminal', 'payment', false), ('QuickBooks', 'accounting', false), ('Xero', 'accounting', false),
 ('Shopify', 'ecommerce', false), ('Uber Eats', 'delivery', false), ('DoorDash', 'delivery', false),
 ('Twilio SMS', 'messaging', false);

-- Settings
insert into settings (key, value) values
 ('business', '{"name":"Milk & Crumb Market","address":"1 Market Street","phone":"+1 555 0100","taxNumber":"TAX-000123","currency":"USD","currencySymbol":"$"}'),
 ('receipt', '{"header":"Thank you for visiting!","footer":"Returns accepted within 14 days with receipt.","showLogo":false,"paperWidth":80}'),
 ('loyalty', '{"enabled":true,"pointsPerCurrency":1,"pointValue":0.01,"minRedeem":100}'),
 ('scaleBarcode', '{"prefixes":["20","21","22","23","24","25","26","27","28","29"],"itemDigits":5,"valueDigits":5,"mode":"price","valueDivisor":100}'),
 ('approvals', '{"maxDiscountPercentWithoutApproval":10,"refundRequiresApproval":true,"voidRequiresApproval":true,"priceOverrideRequiresApproval":true}'),
 ('pos', '{"allowNegativeStock":true,"defaultOrderType":"counter","requireOpenShift":true,"endOfDayDiscountPercent":30}');
