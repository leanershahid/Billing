# Hearth POS – billing for bakeries, restaurants & supermarkets

| Layer    | Tech                                                      | Folder                         |
|----------|-----------------------------------------------------------|--------------------------------|
| Frontend | React 19 + TypeScript + Vite, react-router, recharts       | `Frontend/`                    |
| Backend  | ASP.NET Core (.NET 10) Web API, EF Core + Npgsql, JWT      | `Backend/BillingApi/`          |
| Database | Supabase (PostgreSQL 15+)                                  | `Database/supabase/migrations` |

UI theme: Milky White + Brown (`Frontend/src/styles.css`, tokens on `:root`).

## 1. Database (Supabase)

1. Create a Supabase project.
2. In **SQL Editor** run, in order:
   - `Database/supabase/migrations/20261209000001_schema.sql` (61 tables, indexes, RLS lock-down)
   - `Database/supabase/migrations/20261209000002_seed.sql` (roles, demo branch, taxes, catalogue, tables…)
   Or with the Supabase CLI: copy the folder into `supabase/migrations` and run `supabase db push`.
3. **Project Settings → Database → Connection string**: use the *Session pooler* (port 5432) or direct connection.

Row Level Security is enabled on every table with **no policies**, so the public `anon` key cannot read or
write anything. All access goes through the .NET API using the database connection string.

## 2. Backend (.NET)

```powershell
cd Backend/BillingApi
dotnet user-secrets init
dotnet user-secrets set "ConnectionStrings:Supabase" "Host=aws-0-<region>.pooler.supabase.com;Port=5432;Database=postgres;Username=postgres.<ref>;Password=<pw>;SSL Mode=Require;Trust Server Certificate=true"
dotnet user-secrets set "Jwt:Key" "<64+ random characters>"
dotnet user-secrets set "Seed:AdminPassword" "<first admin password>"
dotnet run --launch-profile http      # http://localhost:5080
```

On first start the API creates the admin user from `Seed:AdminEmail` / `Seed:AdminPassword` / `Seed:AdminPin`
(defaults `admin@example.com` / `ChangeMe!123` / PIN `1234` – change them). Health check: `GET /api/health`.

## 3. Frontend

```powershell
cd Frontend
npm install
npm run dev        # http://localhost:5173 – /api is proxied to :5080
npm run build      # production build in dist/ (set VITE_API_URL to the API origin)
```

Public online ordering page: `http://localhost:5173/shop`.

## Feature map

**Shared POS** – `pages/pos`: barcode / SKU / PLU / variable-weight scanning, keyboard shortcuts (F2 search, F3
customer, F4 pay, F7 discount, F8 hold, F9 recall, +/−/Del), quantity editing, live server pricing, split tender
(cash, card, wallet, gift card, store credit, account, loyalty points, credit note), hold/resume, split/merge/transfer
checks, receipts (print + SMS/email), cash drawer, shifts with float, drops, payouts, X/Z reports. Roles &
permissions with **manager PIN approvals** (voids, refunds, large discounts, price overrides). Activity log.
**Offline checkout**: sales queue in the browser with an idempotency key and sync automatically (`/api/pos/sync`).
Multiple branches, registers/lanes.

**Products & inventory** – variants, packs/cases, modifiers, units, product types (stocked, ingredient, prepared,
made-to-order, non-stock, service), stock per branch, batches/lots/expiry (FEFO), adjustments, transfers, cycle
counts & stocktakes, suppliers, POs, deliveries (weighted-average cost), supplier invoices, purchase returns, reorder
suggestions, CSV import/export.

**Bakery** – recipes & costing, production suggestions (sales history + preorders), prep and ingredient-picking
lists, recording production (finished stock in, ingredients out, losses), daily limits & sold-out, waste/spoilage/
samples, advance orders (custom cakes, deposits, calendar, reminders, hand-over), labels, end-of-day markdowns.

**Restaurant** – floor plan, reservations, dine-in/takeaway/delivery, modifiers & allergy notes, kitchen station
routing, kitchen display with timers, courses (hold & fire), reopen orders, tips & service charges, recipe deduction.

**Supermarket** – fast scan checkout, scale integration (Web Serial), variable-weight barcodes, packs/cases,
multi-buy / mix & match / bundle / BOGO / member pricing, coupons, loyalty, gift cards, age-restriction prompts,
shelf/price/barcode labels, receipt lookup for returns, online picking & substitutions.

**Customers & channels** – groups, tiers, points, store credit, credit limits & account ledger, promotions by
product/category/group/date/time/location, online ordering tied to stock, order notifications, feedback.

**Reports** – 26 reports (sales by every dimension, payments, taxes, discounts, refunds/voids, cash variance, margins,
stock movement, expiry, waste, shrinkage, suppliers, customer balances, credit sales, production, preorders, tables,
kitchen times, menu engineering, food cost, basket analysis, product movement, promotions, cashiers, lanes,
accounting journal). Every report exports to CSV and prints.

## Integrations

- **Delivery platforms / e-commerce**: `POST /api/integrations/webhook/{provider}` with header `X-Webhook-Secret`
  (`Integrations:WebhookSecret`). Enable the provider under Settings → Integrations. Each platform needs a small
  adapter mapping its payload to the normalised `ExternalOrder` shape (see `OnlineAndDataControllers.cs`).
- **Accounting**: Reports → Accounting journal → CSV (QuickBooks/Xero import), or call `/api/reports/accounting-export`.
- **Payments**: card/wallet tenders record the terminal approval reference. A gateway (e.g. Stripe Terminal) plugs in
  where `PaymentModal` adds a card payment.
- **Messaging**: notifications are stored in `notifications`; with a messaging integration enabled they stay `queued`
  for a sender worker (Twilio/email), otherwise they are marked sent.

## Hardware

Receipt, kitchen and label printers print through the OS driver (80 mm / 58 mm layouts). Keyboard-wedge barcode
scanners work anywhere on the POS screen. Scales and ESC/POS cash drawers use the Web Serial API (Chrome / Edge).
Kitchen displays are any browser on `/kitchen`.

## Project layout

```
Backend/BillingApi
  Models/Entities.cs              all tables as EF entities (snake_case mapping in Data/AppDbContext.cs)
  Services/OrderService.cs        pricing, promotions, tax, payments, completion (stock, loyalty, shifts)
  Services/CoreServices.cs        stock movements (FEFO batches, recipe consumption), settings, activity log
  Infrastructure/                 JWT, permissions, manager approvals, generic CRUD controller
  Controllers/                    POS, returns, cash, inventory, purchasing, bakery, kitchen, reports, public shop
Frontend/src
  pages/                          one folder per area (pos, restaurant, sales, bakery, inventory, customers, settings)
  components/ResourcePage.tsx     generic list/create/edit page used for most master data
  lib/                            offline queue, printing & hardware, receipts, CSV, formatting
```
