# Wersee Mail Platform v2

Wersee Mail v2 combines inbound receiving, outbound sending, live mailbox state, summaries, deterministic automations, optional AI jobs and a private MCP server.

## Production data path

```text
Inbound
Internet → Resend Receiving → signed Supabase webhook → archive
         → advanced labels and scores → attachment scan → routing
         → STRATO IMAP / Outlook / Gmail mirrors

Outbound
Vercel dashboard or MCP → Supabase queue → attachment clean gate
                        → Resend primary
                        → STRATO SMTP fallback on quota or temporary provider failure

Realtime
Supabase publication → authenticated dashboard subscriptions

Automations
mail event → condition evaluation → deterministic actions
           → optional AI summary or reply-draft job
           → optional allowlisted webhook or Wersee workflow
```

## Live Supabase workers

- `resend-webhook`
- `mail-bridge-worker-f4c2a91e7b6d`
- `mail-bridge-attachment-scanner`
- `mail-bridge-outbound-worker`
- `mail-bridge-outbound-attachment-scanner`
- `mail-bridge-automation-worker`
- `mail-bridge-ai-worker`
- `mail-bridge-summary-worker`
- `mail-bridge-smtp-fallback-worker`

All worker endpoints use custom bearer headers backed by random tokens in Supabase Vault. They are not public mailbox APIs.

## Realtime tables

The authenticated dashboard listens to:

- `resend_inbound_emails`
- `mail_bridge_email_labels`
- `mail_bridge_delivery_jobs`
- `mail_bridge_outbound_messages`
- `mail_bridge_outbound_attachments`
- `mail_bridge_events`
- `mail_bridge_automation_runs`
- `mail_bridge_ai_jobs`
- `mail_bridge_summary_runs`

RLS remains the permission boundary. Only a user in `resend_inbox_admins` can use the dashboard APIs or subscribe to the rows.

## Outbound states

```text
draft → queued → processing → sent → delivered
                     │
                     ├─ Resend temporary failure → STRATO SMTP fallback
                     └─ permanent failure → cancelled / operator review
```

Outbound attachments remain blocked until every attachment has `scan_status=clean`.

## Summary emails

The default production schedule sends a daily digest to `wersee.cloud@outlook.com` at 08:00 Europe/Amsterdam. A summary contains counts, important labels, priority messages, quarantine status and delivery failures. AI is optional; a deterministic summary is always available.

## Extension points

New actions can be added to `mail-bridge-automation-worker` without changing inbound receiving. Supported actions currently include labels, folders, priorities, read state, AI summary, AI draft, forwarding, templated sending, allowlisted HTTPS webhooks and Wersee workflow runs.
