# Disaster-recovery cutover

This document describes an **optional emergency architecture**. It is not the normal production path.

Normal production:

```text
Resend Receiving → Supabase webhook and workers → STRATO IMAP + Outlook delivery
Vercel → control plane only
```

Emergency Vercel cutover is allowed only when the Supabase webhook/worker path has been intentionally disabled and an incident owner has approved the switch.

## Preconditions

- A recent database and configuration backup exists.
- The incident owner has documented why Supabase cannot process inbound mail.
- The Vercel project has all cutover-only secrets and exact allowlisted routes.
- DNS and MX preflight checks pass.
- The active Supabase `email.received` webhook is disabled before the Vercel webhook is enabled.
- A rollback owner and time window are assigned.

## Activation

1. Set `BRIDGE_MODE=cutover`.
2. Keep `BRIDGE_ENABLED=false` and `BRIDGE_DRY_RUN=true` for the first deployment.
3. Register exactly one `email.received` webhook for the Vercel endpoint.
4. Verify signatures, routes, download allowlists and destination MX records.
5. Run a harmless dry-run message.
6. Set `BRIDGE_ENABLED=true` and `BRIDGE_DRY_RUN=false` only after approval.

## Rollback to Supabase

1. Set Vercel back to `BRIDGE_MODE=control_plane`.
2. Disable the temporary Vercel webhook.
3. Re-enable and test the Supabase webhook and delivery worker.
4. Reconcile delivery IDs before replaying any message.
5. Keep audit and idempotency records intact.

Never operate both forwarding paths at the same time.
