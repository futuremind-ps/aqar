# Aqar · عقار

**The Arabic-first real-estate agency CRM. Listings, leads and deals in one pipeline.**

Aqar is a free, open-source, Arabic-first (RTL) full-stack application by
[FutureMind Technologies](https://futuremind.ps). It gives agencies listings with price-per-m² fair-price bands, scored leads with follow-up cadence, conflict-checked viewings, a negotiation tracker, commission splits and installment sale schedules — plus a public listings page that turns inquiries into leads.

> Fair-price bands are computed from the agency's own comparable listings (median ±10%) and are guidance for pricing conversations, not a valuation or appraisal.

## Features

- Listings with gradient photo cards, price-per-m², and fair-price band verdict vs area median
- Area price analytics (median/min/max per m²)
- Lead scoring (budget, pre-approval, timeline, viewings, source, staleness) with hot/warm/cold bands
- Follow-up cadence by band with overdue detection
- Viewing scheduling with agent/listing/lead conflict detection and feedback ratings
- Offer negotiation tracker: rounds, gap vs asking, convergence trend
- Deal closing with commission split (agent/agency) and installment schedules with payment tracking
- Agents with share %, volume and commission totals
- Public listings page with QR + inquiry form that creates scored leads
- Dashboard, CSV reports (UTF-8 BOM), notifications log, audit log

## Tech stack

- React 19 + Vite + TypeScript (strict), Arabic-first RTL UI, installable PWA
- Express 4 + TypeScript (strict) API
- SQLite via Node's built-in `node:sqlite` (WAL mode, foreign keys, versioned migrations)
- Auth: scrypt password hashing + HS256 signed tokens; per-tenant data isolation
- Pure, dependency-free domain engine with unit tests + API integration tests
- CSV exports with UTF-8 BOM (Arabic renders correctly in Excel)
- Notifications are a **log-only** channel abstraction — nothing is ever claimed sent
- Audit log for sensitive actions

## Quick start

```bash
npm install
npm run dev        # API on :4000, web on http://localhost:5173
```

Demo account (fictional seeded data): `demo@aqar.app` / `demo1234`
Public page: `/listings/aqar-demo`

Production:

```bash
npm run build
JWT_SECRET="$(openssl rand -hex 32)" SEED_DEMO=0 npm start
# or: docker compose up --build
```

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | API port |
| `DB_PATH` | `data/aqar.db` | SQLite file |
| `JWT_SECRET` | dev default | **Set a long random value in production** |
| `SEED_DEMO` | `1` | `0` disables the fictional demo seed |

## Tests

```bash
npm run typecheck
npm test
npm run build
```

## Honest limitations (v0.1)

- One agency per account; no team roles/permissions yet (single owner login)
- Listing photos are gradient placeholders — no image uploads in v0.1
- Fair-price band needs ≥3 comparable available listings in the same city+area; it is guidance, not appraisal
- No map/geocoding, contracts, or e-signature; installment schedules carry no interest/fees
- Notifications are log-only; public inquiry is rate-limited but has no CAPTCHA/OTP
- Tokens live in localStorage; serve over HTTPS in production

## License

MIT — see [LICENSE](LICENSE). Built with care in Palestine 🇵🇸
