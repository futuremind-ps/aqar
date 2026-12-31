# Contributing to Aqar

Thanks for helping build Arabic-first tooling.

## Ground rules

- **Never commit real personal data.** No real names, phone numbers, records,
  screenshots of real tenants, production databases, or `.env` files.
  Demo/seed data must be clearly fictional.
- Keep the domain engine (`server/src/domain.ts`) pure and dependency-free;
  new business rules belong there with unit tests.
- Money is always integer minor units. Every tenant query must be scoped by
  the tenant id column.
- Notifications stay log-only unless a real provider integration is reviewed
  end-to-end — never claim a message was sent when it was only logged.
- Arabic-first UI: new strings in Arabic, RTL-safe layout, and update
  `README.ar.md` when features change.
- Fair-price bands must stay framed as guidance from the agency's own comparables, never as official valuation.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```
