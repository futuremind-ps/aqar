# Security Policy

## Reporting a vulnerability

Please report security issues privately to the FutureMind Technologies
maintainers (open a minimal issue asking for a private channel — do not post
exploit details, credentials, or real personal data publicly).

## Deployment hardening

- Set a long random `JWT_SECRET` in production; the built-in default is for local development only.
- Disable the fictional demo seed (`SEED_DEMO=0`) or change the demo password before exposing an instance.
- Serve behind HTTPS (reverse proxy) — tokens and personal data must never travel over plain HTTP.
- Back up the SQLite database file (`DB_PATH`) regularly and treat backups as sensitive personal data.
- Keep Node.js updated (≥22.5 required).

## Scope notes

Aqar stores lead contact details, budgets and deal terms. The public listings page exposes only available listings; the inquiry endpoint is rate-limited and never returns other leads' data. Fair-price bands are internal guidance, not appraisals. Notifications are log-only.
