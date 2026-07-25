# Production handoff

## Current ownership

- **Supabase:** production webhook, archive, routing rules, delivery queues, quarantine, retries, audit logs, health events and Vault secrets.
- **STRATO:** authenticated IMAP target for the webmail inbox and SMTP relay used for Outlook delivery.
- **Resend:** inbound receiving, original-message retrieval and controlled fallback delivery.
- **Vercel:** authenticated operational control plane and inert inbox viewer.
- **GitHub:** source, review, CI, CodeQL and manual protected deployment workflows.

## Completed

- Signed Resend webhook processing is live in Supabase.
- STRATO IMAP `APPEND` into `INBOX` has been verified by a read-back search.
- Outlook delivery uses authenticated STRATO SMTP with an idempotent Resend fallback for policy-rejected messages.
- Delivery jobs are locked, retried and deduplicated.
- Dangerous attachments, blocked senders and excessive rates can be quarantined.
- Internal mail-worker RPCs are restricted to `service_role`.
- Foreign-key lookup indexes for threads and dead letters are present.
- Vercel defaults to non-forwarding `control_plane` mode.
- CI, CodeQL, Dependabot and protected deployment workflows are included.

## Repository publication blocker

The repository exists, but the connected GitHub App must be installed for the `werseecloud` organization and granted access to `wersee-mail-bridge` before an automated push can succeed.

## GitHub setup

Enable on `main`:

- pull requests before merge;
- required `CI` and CodeQL checks;
- secret scanning and push protection;
- protected `production` environment with a reviewer.

## Vercel setup

Import this repository as a **new** project named `wersee-mail-bridge`. Keep the existing Wersee projects unchanged. Set `BRIDGE_MODE=control_plane` and the encrypted environment variables documented in `DEPLOY.md`.

## Supabase changes

Use the canonical production project configured through secrets. Review `supabase migration list` and a dry run before applying repository migrations. The repository workflow deliberately refuses an unconfirmed production push.

## Acceptance checklist

- [ ] GitHub App can write to `werseecloud/wersee-mail-bridge`.
- [ ] Source is pushed and branch protection is enabled.
- [ ] Separate Vercel project is imported from the repository.
- [ ] Vercel production variables are encrypted and complete.
- [ ] `/api/health` returns 200 in `control_plane` mode.
- [ ] `/api/status` reaches the live Supabase backend.
- [ ] `/inbox` requires Basic Auth and displays inert text.
- [ ] Supabase security and performance advisors are reviewed.
- [ ] A harmless test message appears in STRATO and reaches the Outlook path.
- [ ] No open critical mail-bridge health event remains.

## Secret rotation

The STRATO password was previously shared in chat. Rotate it in STRATO and replace only the corresponding Supabase Vault secret. Do not add it to GitHub or Vercel.
