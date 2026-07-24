# Delivery status — 24 July 2026

## Live backend

- Resend inbound events are processed by a signed Supabase webhook.
- Messages are archived and routed through Supabase delivery jobs.
- STRATO Webmail receives messages through authenticated IMAP `APPEND`.
- Outlook receives messages through authenticated STRATO SMTP, with an idempotent Resend fallback.
- Retry, dead-letter, quarantine, reputation, attachment policy, health and metrics components are active.
- Internal worker RPC permissions have been restricted to `service_role`.
- Missing foreign-key indexes identified by the Supabase adviser have been added.

## Repository package

- Vercel control plane defaults to `BRIDGE_MODE=control_plane`.
- The Vercel webhook and backfill routes remain disabled in normal production.
- CI, CodeQL, Dependabot and manual deployment workflows are included.
- Tests and dependency audit pass.
- No real secrets or mailbox exports are included.

## External actions still required

- Grant the connected GitHub App access to the `werseecloud` organization repository.
- Push the source after access is granted.
- Import the repository into a new Vercel project named `wersee-mail-bridge`.
- Add encrypted Vercel and GitHub Environment secrets.
- Rotate the STRATO password that was previously shared in chat and update Supabase Vault.
