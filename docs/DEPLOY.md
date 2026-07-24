# Production deployment

This repository deploys a **Vercel control plane** for the existing Wersee mail backend. Supabase remains the production owner of inbound routing, archiving, STRATO IMAP delivery, Outlook delivery, retries, quarantine and audit data.

Do not register the Vercel webhook as a second active Resend `email.received` consumer while the Supabase webhook is active.

## 1. Verify the source

```bash
npm ci --ignore-scripts
npm run ci
npm audit --omit=dev
```

The repository must contain no `.env` files, provider keys, mailbox passwords, exported messages or production logs.

## 2. GitHub configuration

The repository can be public because all secrets are external. Enable:

- branch protection for `main`;
- required CI and CodeQL checks;
- secret scanning and push protection;
- Dependabot;
- a protected GitHub Environment named `production`.

The production workflows are manual and fail closed.

## 3. Supabase

Use the existing Wersee Supabase project. Set the project reference only as the protected GitHub secret `SUPABASE_PROJECT_REF`; do not hardcode it in source.

The live schema and Edge Functions are already deployed. New migrations in this repository are additive hardening or recovery artifacts. Before using the workflow:

```bash
supabase link --project-ref "$SUPABASE_PROJECT_REF"
supabase migration list
supabase db push --dry-run
```

Stop on any history mismatch. Do not use `migration repair` to hide drift.

Required GitHub Environment secrets:

```text
SUPABASE_ACCESS_TOKEN
SUPABASE_DB_PASSWORD
SUPABASE_PROJECT_REF
```

Start **Apply Supabase migration** only after entering both confirmations requested by the workflow.

## 4. Vercel

Create a separate Vercel project named `wersee-mail-bridge`. Do not attach this repository to the existing `wersee` or `wersee-sites` projects.

Recommended settings:

```text
Framework preset: Other
Node.js: 24.x
Region: dub1
Build command: npm run build
BRIDGE_MODE: control_plane
```

Configure encrypted environment variables from `.env.example`. Required for the normal control plane:

```text
BRIDGE_MODE=control_plane
RESEND_API_KEY
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
BRIDGE_ADMIN_TOKEN
BRIDGE_INBOX_USER
BRIDGE_INBOX_PASSWORD
```

`RESEND_WEBHOOK_SECRET`, route maps and DNS-cutover settings are only required for the optional disaster-recovery `cutover` mode.

Required GitHub Environment secrets for manual Vercel deployment:

```text
VERCEL_TOKEN
VERCEL_ORG_ID
VERCEL_PROJECT_ID
```

## 5. Production verification

After deployment, verify:

```text
GET /api/health
GET /api/status       Authorization: Bearer <admin token>
GET /inbox            HTTP Basic Auth
```

Expected behavior:

- `/api/health` returns HTTP 200 with `mode=control_plane`;
- `/api/status` reports the live Supabase backend;
- `/inbox` renders inbound content as inert text and never runs remote HTML;
- attachment and raw-message downloads require authentication and remain bounded;
- `/api/resend-webhook` and `/api/backfill` return `410` in control-plane mode.

## 6. Live mail-path check

Send a harmless test message through the active Resend receiving route. Confirm in the Supabase admin data that:

1. the webhook event was verified and archived;
2. a STRATO IMAP delivery job completed;
3. the message appears unread in the STRATO `INBOX`;
4. the Outlook delivery completed or moved to its controlled fallback queue;
5. no critical mail-bridge health event remains open.

Never paste message contents, mailbox passwords or provider tokens into an issue.

## Disaster recovery

The optional Vercel `cutover` implementation is retained for disaster recovery only. It must not be enabled beside the live Supabase webhook. See `STRATO-CUTOVER.md` and `ROLLBACK.md` before changing `BRIDGE_MODE`.
