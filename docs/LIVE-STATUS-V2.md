# Wersee Mail Bridge v2 — Live status

Status date: 24 July 2026.

## Live in Supabase

- Signed Resend inbound webhook and complete message archive.
- Advanced labels, folders, scores, quarantine and attachment scanning.
- Supabase Realtime publication for inbound mail, labels, delivery jobs, outbound mail, attachment scans, automations, AI jobs and summary runs.
- Outbound message and draft queues with reply threading and lifecycle tracking.
- Resend as the primary outbound provider with authenticated STRATO SMTP fallback.
- Daily mailbox summaries for the configured Outlook destination.
- Event-driven mail automations and integration with Wersee Workflows.
- AI job queue with OpenAI or an allowlisted HTTPS AI webhook as provider.
- Separate workers and schedules for outbound mail, automation, AI, summaries, inbound scanning, outbound scanning and SMTP fallback.

## Verified production tests

- A controlled outbound message was accepted through STRATO SMTP after Resend reported its daily quota was exhausted.
- A full 24-hour mailbox summary was generated and accepted through STRATO SMTP.
- A support-label event completed the support automation, added the `needs-reply` label with score 90 and queued an AI draft job.
- AI jobs remain in `waiting_for_provider` without repeatedly consuming attempts when no AI provider is configured.
- All new worker endpoints returned HTTP 200 during repeated scheduled runs.

## Not yet externally deployed

- The Vercel dashboard is included in this repository, but no new Vercel project was created because the available connector cannot create one safely and the two existing Wersee projects must not be overwritten.
- The MCP server and private ClamAV scanner are defined in `render.yaml`, but no Render account connector is available in the current session.
- GitHub publishing is blocked until the GitHub App is installed for the `werseecloud` organisation and granted access to `wersee-mail-bridge`.
- AI execution requires either `mail_bridge_openai_api_key` in Supabase Vault or the generic AI webhook secrets described in `docs/AI-SERVICES.md`.

Secrets and production credentials are intentionally excluded from this file and from the repository.
