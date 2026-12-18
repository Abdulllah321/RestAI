# RestAI — Production Deployment Guide

This guide covers deploying all **6 RestAI apps** with HTTPS subdomains, PostgreSQL, Redis, and a persistent WhatsApp QR session.

---

## 1. Recommended Subdomain Architecture

| Subdomain | App | Port (Internal) | Hosting Recommendation |
| --- | --- | :---: | --- |
| `restai.yourdomain.com` | `@restai/landing` (Astro static) | `4321` | Cloudflare Pages (`wrangler.jsonc`) |
| `api.yourdomain.com` | `@restai/api` (Bun + Hono + WS + SSE) | `4001` | VPS / Docker / Railway / Fly.io *(needs persistent disk for `.whatsapp-auth/`)* |
| `portal.yourdomain.com` | `@restai/web` (Staff & Admin Portal) | `4000` | Vercel / Cloudflare / Docker |
| `order.yourdomain.com` | `@restai/customer` (Customer PWA) | `4002` | Vercel / Cloudflare / Docker |
| `rider.yourdomain.com` | `@restai/rider` (Rider PWA) | `4003` | Vercel / Cloudflare / Docker |
| `events.yourdomain.com` | `@restai/events` (Events Team PWA) | `4004` | Vercel / Cloudflare / Docker |

> **Important for WhatsApp & WebSockets/SSE:** Host `@restai/api` on a long-running Node/Bun server (not serverless functions) with a **persistent volume** mounted at `/app/apps/api/.whatsapp-auth` so your WhatsApp QR session stays linked across restarts.

---

## 2. Required Environment Variables

### Core API (`apps/api/.env`)
```env
NODE_ENV=production
API_PORT=4001
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/restai?sslmode=require
REDIS_URL=redis://:PASSWORD@HOST:6379
REALTIME_PROVIDER=websocket

# Generate strong random 64-char secrets!
JWT_SECRET=<generate-with-openssl-rand-hex-32>
JWT_REFRESH_SECRET=<generate-with-openssl-rand-hex-32>
ENCRYPTION_KEY=<generate-with-openssl-rand-hex-32>

# Allow all frontend subdomains (comma-separated, no trailing slashes)
CORS_ORIGINS=https://portal.yourdomain.com,https://order.yourdomain.com,https://rider.yourdomain.com,https://events.yourdomain.com,https://restai.yourdomain.com

# Optional: Free LLM keys for WhatsApp AI Waiter & Voice Note transcription
GROQ_API_KEY=
GEMINI_API_KEY=
```

### Staff Portal (`apps/web/.env.production`)
```env
NEXT_PUBLIC_API_URL=https://api.yourdomain.com
NEXT_PUBLIC_CUSTOMER_APP_URL=https://order.yourdomain.com
NEXT_PUBLIC_RIDER_APP_URL=https://rider.yourdomain.com
```

### Customer, Rider & Events PWAs (`apps/customer`, `apps/rider`, `apps/events`)
```env
NEXT_PUBLIC_API_URL=https://api.yourdomain.com
```

---

## 3. Database & Redis Setup
1. Provision **PostgreSQL 16+** and **Redis 7+** (or Memurai on Windows).
2. Enable **automated daily backups** on PostgreSQL.
3. Run your schema push/migrations against the production `DATABASE_URL` before starting `@restai/api`.
4. Ensure all reverse proxies (Nginx / Caddy / Traefik / Cloudflare) forward:
   - `Upgrade` and `Connection` headers for `/ws` (WebSockets).
   - `proxy_buffering off;` for `/api/delivery/public/track/*/stream` (Server-Sent Events / SSE).

---

## 4. Build Commands
```bash
bun install

# Typecheck all 5 TypeScript apps
bunx tsc -p apps/api/tsconfig.json --noEmit
bunx tsc -p apps/web/tsconfig.json --noEmit
bunx tsc -p apps/customer/tsconfig.json --noEmit
bunx tsc -p apps/rider/tsconfig.json --noEmit
bunx tsc -p apps/events/tsconfig.json --noEmit

# Build Next.js apps
bun run --filter @restai/web build
bun run --filter @restai/customer build
bun run --filter @restai/rider build
bun run --filter @restai/events build

# Build & deploy Landing Page (Cloudflare)
bun run --filter @restai/landing build
```

---

## 5. Post-Deploy First-Run Checklist
- [ ] Log into `https://portal.yourdomain.com` and open **Settings → Branch**: set your **Currency** (e.g. `PKR`), **Time Zone** (e.g. `Asia/Karachi`), and **Cash / Card Tax (%)**.
- [ ] Open **Settings → Owner Alerts**: enter the owner's WhatsApp number, pick nightly closing digest time, and enable void/refund alerts.
- [ ] Open **WhatsApp Bot**: set **Menu Card Public Base URL** to `https://order.yourdomain.com` and scan the QR code with your business phone.
- [ ] Open **Payments → Slip Verification**: add your JazzCash, EasyPaisa, SadaPay, NayaPay, or Bank IBFT receiving accounts.
- [ ] Open **Finance → Chart of Accounts**: seed or create your hierarchical accounts, then map your cash/bank/card merchant accounts under **Bank & Merchant Map**.
- [ ] Open **Riders → Delivery Zones & Fees**: set your **Branch GPS Pin** and create your delivery zones (e.g. `Johar 1-10`).
- [ ] Open **Thermal Printers** on each POS terminal: select your installed KOT & Receipt printers (or install QZ Tray for raw ESC/POS + RJ11 cash drawer kick).
