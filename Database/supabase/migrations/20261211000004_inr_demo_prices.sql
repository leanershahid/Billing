-- =====================================================================
--  Reprice the demo catalogue to typical Indian rupee prices (₹).
--  Only touches the seeded demo SKUs and settings; your own products are left alone.
-- =====================================================================

-- Selling price, cost and member price per demo SKU
update products p set price = v.price, cost = v.cost, member_price = v.member
from (values
  -- Bakery (prepared)
  ('BAK-SOUR',  180.00,  45.00, null::numeric),
  ('BAK-CROI',   90.00,  28.00, null),
  ('BAK-CHOC8', 850.00, 260.00, null),
  ('BAK-CINR',  110.00,  30.00, null),
  -- Restaurant menu (made to order)
  ('MENU-BURG', 249.00,  90.00, null),
  ('MENU-CHIK', 349.00, 130.00, null),
  ('MENU-CAPP', 160.00,  35.00, null),
  ('MENU-OJ',   120.00,  40.00, null),
  -- Supermarket
  ('PRD-BAN',    60.00,  35.00, null),   -- per kg
  ('PRD-TOM',    40.00,  22.00, null),   -- per kg
  ('GRO-MILK',   68.00,  58.00, 65.00),
  ('GRO-COLA',   40.00,  28.00, null),
  ('GRO-PAST',  120.00,  85.00, 110.00),
  ('ALC-WINE', 1200.00, 800.00, null),
  -- Ingredients (cost per stock unit)
  ('ING-FLOUR',   0,  45.00, null),      -- per kg
  ('ING-SUGAR',   0,  48.00, null),      -- per kg
  ('ING-BUTTER',  0, 550.00, null),      -- per kg
  ('ING-EGG',     0,   7.00, null),      -- each
  ('ING-YEAST',   0, 400.00, null),      -- per kg
  ('ING-MILK',    0,  60.00, null),      -- per litre
  ('ING-COCOA',   0, 800.00, null),      -- per kg
  ('ING-PATTY',   0,  60.00, null),      -- each
  ('ING-BUN',     0,  10.00, null)       -- each
) as v(sku, price, cost, member)
where p.sku = v.sku;

-- Cappuccino sizes and cola case
update product_variants set price = 130.00, cost = 28.00 where sku = 'MENU-CAPP-S';
update product_variants set price = 190.00, cost = 42.00 where sku = 'MENU-CAPP-L';
update product_packs set price = 900.00
where product_id = (select id from products where sku = 'GRO-COLA') and name = 'Case of 24';

-- Add-ons
update modifiers set price = v.price
from (values ('Extra cheese', 40.00), ('Bacon', 60.00), ('Oat milk', 40.00), ('Almond milk', 50.00)) as v(name, price)
where modifiers.name = v.name;

-- Recipe labour and overhead per batch
update recipes set labor_cost = v.labor, overhead_cost = v.overhead
from (values ('Butter Croissant batch', 400.00, 150.00), ('Sourdough batch', 300.00, 100.00),
             ('Chocolate cake', 150.00, 50.00), ('Classic burger', 0, 0)) as v(name, labor, overhead)
where recipes.name = v.name;

-- Batch cost for opening milk stock
update stock_batches set cost = 58.00
where batch_no = 'B-OPEN-1' and product_id = (select id from products where sku = 'GRO-MILK');

-- Promotions & coupons
update promotions set name = 'Cola 3 for ₹100', bundle_price = 100.00
where promo_type = 'multi_buy' and product_ids = array[(select id from products where sku = 'GRO-COLA')];
update coupons set min_spend = 300.00 where code = 'WELCOME10';
update coupons set value = 50.00, min_spend = 500.00, description = '₹50 off over ₹500' where code = 'SAVE5';

-- Demo gift card (only if unused) and wholesale credit limit
update gift_cards set initial_balance = 500.00, balance = 500.00
where code = 'GC-1000-0001' and balance = initial_balance;
update customers set credit_limit = 20000.00 where name = 'Cafe Corner LLC' and credit_limit = 2000;

-- Loyalty: 1 point per ₹10 spent, each point worth ₹0.25 when redeemed (2.5% back)
update loyalty_tiers set benefits = 'Earn 1 pt per ₹10' where name = 'Bronze';
update settings set value = value || '{"pointsPerCurrency":0.1,"pointValue":0.25,"minRedeem":100}'::jsonb where key = 'loyalty';
