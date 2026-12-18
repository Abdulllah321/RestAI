# RestAI — Complete Platform Feature Catalog & 13-Phase Roadmap

> **One unified operating system for Restaurants, Delivery Fleets, Events & Catering, WhatsApp AI Ordering, and Double-Entry ERP Finance.**

---

## Platform Architecture (5 Dedicated Apps + 1 Shared Engine)

```mermaid
flowchart TB
    API["RestAI Core API (:4001)<br/>Hono · Drizzle · PostgreSQL · Redis · SSE · WebSockets"]
    WEB["Staff & Admin Portal (:4000)<br/>POS · KDS · Inventory · Finance ERP · RBAC · WhatsApp Inbox"]
    CUST["Customer Mobile App (:4002)<br/>Installable PWA · Apple-style UI · Live GPS Tracker"]
    RIDER["Rider Mobile App (:4003)<br/>Installable PWA · Duty Toggle · GPS Broadcast · COD"]
    EVENTS["Events & Catering App (:4004)<br/>Installable PWA · Contracts · On-Site Checklist · BEO"]
    WA["WhatsApp Device (QR Linked)<br/>AI Waiter · Voice Notes · Anti-Ban Queue · Owner Alerts"]

    WEB <--> API
    CUST <--> API
    RIDER <--> API
    EVENTS <--> API
    WA <--> API
```

| App | Package | Local Port | Audience | Format |
| --- | --- | --- | --- | --- |
| **Staff & Admin Portal** | `@restai/web` | `:4000` | Owner, Manager, Cashier, Kitchen, Accountant, Dispatcher | Next.js 16 Dashboard |
| **Core Backend API** | `@restai/api` | `:4001` | All apps + WhatsApp + Realtime WebSockets/SSE | Bun + Hono + PostgreSQL |
| **Customer Mobile App** | `@restai/customer` | `:4002` | Dine-in, Pickup & Delivery Guests | Standalone Installable PWA |
| **Rider Mobile App** | `@restai/rider` | `:4003` | Delivery Riders | Standalone Installable PWA |
| **Events & Catering App** | `@restai/events` | `:4004` | Banquet & On-Site Catering Team | Standalone Installable PWA |
| **Marketing Landing Site** | `@restai/landing` | `:4321` | Public Visitors & Leads | Astro Static Site |

---

## Part 1 — All Features Currently Built & Live

### 1. Point of Sale (POS), Tables & Kitchen Pass (KDS)
- **Open-Check POS:** Fast dine-in, takeout/pickup, and delivery order entry with modifiers, required options, add-ons, and kitchen notes.
- **Interactive Floor Plan & Tables:** Visual table grid showing live status (available, occupied, remaining due), session approvals, and 1-click free/write-off with audit trail.
- **Course Firing & Item Cancellation:** Hold/fire courses to kitchen; cancel/void items or full orders with mandatory reasons and audit logs.
- **Kitchen Display System (KDS):** Real-time order status board (`pending → preparing → ready → served`) with undo/back-step support and **1-click item 86ing** (instantly hides out-of-stock dishes from POS, Customer App, and WhatsApp AI).
- **Cash Drawer & Shift Closeout:** Open/close cash register sessions, track expected vs actual cash, tips, payment methods, and itemized partial payments.
- **Multi-Branch Operations:** Single organization can manage unlimited branches with independent menus, zones, staff, currency, timezone, and tax rates.

### 2. Multi-Currency & Split Tax Rates *(Phase 1 — Complete)*
- **17 Currencies Supported:** `PKR (Rs.)`, `USD ($)`, `AED`, `SAR`, `GBP (£)`, `EUR (€)`, `CAD`, `AUD`, `INR (₹)`, `QAR`, `KWD`, `OMR`, `BHD`, `BDT (৳)`, `MYR (RM)`, `TRY (₺)`, and `PEN (S/)`.
- **19 Time Zones:** Including `Asia/Karachi`, `Asia/Dubai`, `Asia/Riyadh`, `Asia/Qatar`, `Asia/Kuwait`, `Asia/Kolkata`, `Asia/Dhaka`, `Asia/Kuala_Lumpur`, `Europe/London`, US, and Peru zones.
- **Split Cash vs Card Tax Rates:** Configure **Default / Cash Tax (%)** and optional **Card / Digital Tax (%)** per branch (e.g., `15%` cash vs `5%` card).
- **Instant Propagation:** Saving a branch currency updates POS, Finance ERP, Riders, Delivery Zones, Reports, Thermal Receipts, WhatsApp receipts/AI, BEO quotes, Customer App, Rider App, and Events App.

### 3. WhatsApp AI Waiter, Live Inbox & Owner Alerts *(Phase 2 — Complete)*
- **Quick QR Device Link:** Pair any WhatsApp number directly from the dashboard — no expensive WhatsApp Business API markup required.
- **Anti-Ban Pacing Queue:** Every outbound message goes through a sequential queue with randomized typing delays (`2–4.2s`) to prevent WhatsApp bans.
- **Agentic AI Waiter (Free LLM Ready):** 20-turn per-guest conversation memory, live menu awareness (reflects 86ing automatically), modifier/spice-level validation, catering package quotes, delivery zone fees, and automatic kitchen order creation.
- **Voice Note Understanding:** Inbound WhatsApp voice messages are auto-transcribed via free Groq Whisper / Gemini Audio so guests can order by speaking.
- **Native WhatsApp Catalog (`C1`/`C2`):** Works on WhatsApp-only social packages (no web data required) — customers browse categories and order straight in chat.
- **Dish-Aware Smart ETA:** Parallel-station prep time estimation (e.g., pre-cooked *Dum Biryani* ~5 min vs fresh *Seekh Kabab* ~20 min + delivery transit).
- **2-Pane Live Chat Inbox & Human Handoff:** Staff can monitor all conversations, receive desktop browser notifications when AI needs help, pause autopilot to reply manually, and return the guest to autopilot afterward.
- **Automated 30-Minute Post-Order Feedback:** Automatically schedules a feedback link after every order (both online and offline).
- **Owner Nightly Closing Digest & Fraud Alerts:** Scheduled daily WhatsApp summary (sales, payments breakdown, voids, unsettled rider COD, pending vouchers, top 3 dishes, low stock) + instant alerts on order cancels, order voids, and payment refunds.

### 4. Standalone Customer Mobile App (`:4002` — Apple-Style PWA)
- **Installable App Experience:** No App Store required; studio culinary imagery, spring motion, `startViewTransition` tab switching, and 1:1 swipe-to-dismiss sheets.
- **Delivery vs Pickup Switch:** Saved customer profile (`03...` → `923...` phone normalization), 1-tap GPS address autofill via OpenStreetMap Nominatim (zero paid Google Maps API).
- **Smart Delivery Zone Auto-Match:** Automatically calculates delivery fee & shows a live free-delivery progress bar as items are added.
- **DB-Backed Order History & Real-Time SSE Tracking:** Instant status pushes via Server-Sent Events (`EventSource`) — zero polling lag.
- **Full-Screen Live Rider GPS Map:** Embedded OpenStreetMap view showing the rider's live pin as they move.
- **In-App Feedback Sheet:** Seamless star rating, quick tags, and comment submission inside the same app.

### 5. Delivery Dispatch, Rider App (`:4003`), Smart Zones & Hardware
- **Smart Delivery Zones & Range Matching Engine:**
  - Write shorthand like `Johar 1-10`, `Johar Block 1–10`, or `DHA Phase 1-8` — automatically matches exact block/phase/sector numbers with abbreviation & spelling support (`blk` ↔ `block`, `ph` ↔ `phase`, `jauhar` ↔ `johar`, `defence` ↔ `dha`).
  - Word-boundary safe (`Block 1` never falsely matches `Block 10`) and ignores house/flat numbers (`House 5, Johar Block 15` matches `Johar 11-20`).
  - **Live Address & Fee Tester**, KPI strip, interactive keyword/range chip builder, edit/pause/priority reorder, and 1-click starter templates.
- **Rider Dispatch Console:** Add riders, copy personal PWA links, view active/unassigned orders, and dispatch with 1 click (auto-sends rider name, phone & live tracking link to customer on WhatsApp).
- **Standalone Rider App (`:4003`):** Phone login, Online/Offline duty toggle, bag item verification, live GPS broadcast, Google Maps turn-by-turn deep links, new-order sound/vibration alerts, and delivery history.
- **Rider COD Cash Settlement:** Tracks unsettled cash-on-delivery held by each rider and generates a balanced `pending_approval` **Receipt Voucher (RV)** in Finance upon 1-click shift-end handover.
- **Thermal Receipt & KOT Printer Bridge (`/printers`):** Auto-discovers installed Windows/Linux/macOS printers and QZ Tray printers, provides dropdown & 1-click KOT/Receipt assignment, and prints silently via **QZ Tray (raw ESC/POS + RJ11 cash drawer kick) → Local OS Spooler → Browser 80mm/58mm fallback**.

### 6. Events & Catering Management + Team App (`:4004`)
- **Master Data & Catalog:** Manage catering packages, menus/trays, equipment, and vendors/crews.
- **Contracts & Pipeline:** Full lifecycle from inquiry to confirmed, deposit paid, in progress, and completed, with guest count, venue, tax, and balance tracking.
- **Standalone Events Team App (`:4004`):** Staff JWT login, live KPIs, contracts pipeline, interactive on-site equipment checklist, deposit/payment recorder, 1-tap **Send Prep to Kitchen**, 1-tap **Send BEO on WhatsApp**, New Event booking, and Catering Catalog.

### 7. Enterprise Double-Entry Finance & ERP (`/finance/*`)
- **100% Database-Driven Hierarchical COA (`/finance/coa`):** Unlimited parent/child accounts (e.g., *Bank → Bank of America / Meezan / HBL*), zero hardcoded accounts, optional 1-click starter seed.
- **Account & Merchant Mappings (`/finance/mappings`):** Map payment methods, card merchants, cash drawers, and revenue channels to exact GL accounts.
- **Strict Approval-Gated Vouchers (`/finance/vouchers`):** Manual and auto-generated **JV**, **PV**, and **RV** vouchers. **Nothing enters the General Ledger until `status === 'approved'`.** Voiding a posted voucher creates an immutable reversing `JV`. Printable voucher slips.
- **Day-End Batch Voucher Generator (`/finance`):** One click generates balanced day-end vouchers for POS sales (grouped by payment method/merchant) and Event payments.
- **Detailed & Summary General Ledger (`/finance/ledger`):** Filter by account & date range with running balances and CSV export.
- **Trial Balance (`/finance/trial-balance`):** Full debit/credit verification and CSV export.
- **Cash & Bank Book (`/finance/cash-book`):** Combined liquidity overview across all cash & bank accounts with transaction-level running balances.
- **Financial Statements:** Live **Profit & Loss (P&L)** and **Balance Sheet** on the Finance overview.

### 8. Inventory, Recipes, Loyalty, Reports & Specialized RBAC
- **Inventory & Recipes:** Track raw materials, min-stock thresholds, stock movements, and dish-to-ingredient recipes with menu-dish dropdown selectors and automatic stock deduction on order close.
- **Loyalty, Coupons, Campaigns & Referrals:** Points programs, tiers, redeemable rewards, discount coupons, promotional campaigns, and customer referral tracking.
- **QR Menu with AI Voice Waiter:** Optional table QR ordering (dynamic or view-only static mode) + Gemini/voice waiter integration.
- **Reports & Audit Logs:** Daily sales charts, top-selling items, staff sales breakdown, payment summaries, and immutable audit trail of sensitive actions.
- **Specialized Custom RBAC Studio (`/roles`):** Built-in roles (including `accountant`, `event_coordinator`, `rider_dispatcher`, `whatsapp_agent`), unlimited custom roles, and per-user `grant` / `revoke` permission overrides.
- **Regional Tax Compliance:** Optional Peru SUNAT e-invoicing module (toggleable per organization).

---

## Part 2 — 13-Phase Implementation Roadmap

| Phase | Feature | Status | Key Value |
| :---: | --- | :---: | --- |
| **1** | **Multi-Currency & Split Cash/Card Tax Rates** | **Done** | 17 currencies (`PKR`, `USD`, `AED`, `SAR`, …), 19 timezones, Cash vs Card tax % everywhere |
| **2** | **Owner Daily WhatsApp Digest & Void/Fraud Alerts** | **Done** | Scheduled nightly closing summary + instant WhatsApp alert on cancels, voids & refunds |
| **3** | **JazzCash / EasyPaisa / IBFT Slip Upload & Verification** | **Done** | Customer screenshot upload (auto-compressed) + 1-click cashier verify, auto non-COD & WhatsApp confirmation |
| **4** | **Suppliers, Purchase Orders (PO) & Stock-In (GRN)** | **Done** | Vendor ledger, POs, 1-click GRN stock-in, Accounts Payable & auto pending `JV`/`PV` vouchers |
| **5** | **Auto COGS Voucher & Wastage/Spoilage Tracking** | **Done** | Quick wastage log with cost impact, top wasted items & idempotent day-end COGS + Wastage `JV` |
| **6** | **Bank Reconciliation** | **Done** | Match approved GL entries against bank/POS statements, bulk clear/unclear & saved snapshots |
| **7** | **Staff Attendance, Advances & Rider Commission/Payouts** | **Done** | 1-click clock-in/out, pay profiles, per-delivery rider commission, advances & auto payroll `PV` |
| **8** | **Events Auto Purchase / Bazar List (Indenting)** | **Done** | Auto-calculate raw materials from event recipes vs stock, shortage cost, WhatsApp copy & print |
| **9** | **Deals / Combo Bundles & Happy Hour Pricing** | **Done** | Combo platter builder with live savings + scheduled Happy Hour/Lunch rules auto-applied to Customer App |
| **10** | **Table Reservations & Waitlist** | **Done** | Bookings & walk-in waitlist, public booking endpoint, 1-hour auto WhatsApp reminder & "Table Ready" ping |
| **11** | **Interactive Map Radius & GPS Distance Delivery Zones** | **Done** | Free OpenStreetMap pin, `max_distance_km` radius rules & Haversine distance matching in quotes |
| **12** | **Offline POS Mode (PWA + IndexedDB Queue)** | **Done** | Auto-queues POS orders in IndexedDB when offline, auto-syncs on reconnect, banner & PWA manifest |
| **13** | **Housekeeping, GitHub Push & Production Deployment** | **Done** | Workspace cleaned, `docs/PRODUCTION_DEPLOY.md` & `docs/FEATURES_AND_ROADMAP.md` added, pushed to GitHub |
