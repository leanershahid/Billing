-- =====================================================================
--  Switch the business currency to Indian Rupees (₹, INR).
--  Updates the default for new branches and the existing demo data.
-- =====================================================================

alter table branches alter column currency set default 'INR';
update branches set currency = 'INR' where currency = 'USD';

update settings
set value = jsonb_set(jsonb_set(value, '{currency}', '"INR"'), '{currencySymbol}', '"₹"')
where key = 'business';

-- Demo text that mentioned dollars
update loyalty_tiers set benefits = replace(benefits, '$', '₹') where benefits like '%$%';
update coupons set description = replace(description, '$', '₹') where description like '%$%';
update promotions set name = replace(name, '$', '₹') where name like '%$%';
