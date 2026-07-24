# Production runbook

## Source of truth

Supabase project configuration and Vault secrets are the source of truth for production routing. Vercel is the control plane. Never configure the Vercel webhook as a second active Resend `email.received` consumer while Supabase is active.

## GitHub

The repository may be public because it contains no real secrets. Enable branch protection, secret scanning, push protection, CodeQL and required CI checks. Configure a protected `production` environment.

## Vercel

Create a separate project named `wersee-mail-bridge`, use Node.js 24 and region `dub1`, and set `BRIDGE_MODE=control_plane`. Configure encrypted environment variables from `.env.example`. Attach a private admin domain only after the health route is ready.

## Supabase

The live mail backend is already deployed. Repository migrations are additive disaster-recovery artifacts and must not be blindly pushed into an unrelated or drifted migration history. Use the Supabase plugin or the canonical Wersee backend repository for schema changes, then run security and performance advisors.

## Verification

1. `npm run ci` passes.
2. `/api/health` returns `200` and `mode=control_plane`.
3. `/api/status` returns `backend=supabase_live` with an admin bearer token.
4. `/inbox` challenges with Basic Auth and renders only inert text.
5. Supabase has no unresolved critical mail-bridge health events.
6. Send a test mail and verify STRATO IMAP storage plus Outlook delivery.
