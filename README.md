# Wersee Mail Bridge

Wersee Mail Bridge is a production mail platform for inbound receiving, outbound sending, Supabase Realtime, advanced labels, attachment security, summaries, automations, optional AI services and private MCP tools.

## Architecture

```text
Resend Receiving → signed Supabase webhook → archive, labels and scanning
                 → STRATO IMAP / Outlook / Gmail routing

Vercel dashboard → authenticated mailbox, compose, reply, drafts and live status
Supabase queues  → Resend outbound → STRATO SMTP fallback
Supabase Realtime → live inbox, labels, deliveries, AI and automation runs
Render           → private MCP server and optional ClamAV service
```

## Production features

- Receive and archive mail from Resend
- Send, reply, reply-all, schedule and save drafts
- Private outbound attachment storage and fail-closed scanning
- Resend lifecycle tracking: sent, delivered, opened, clicked, bounced and failed
- STRATO SMTP fallback when Resend reaches quota or has a temporary outage
- Realtime inbox, outbox, drafts, labels, scans, automations and summaries
- Scored folders and labels such as Important, Support, Invoice, Creator and Security
- Daily, weekday or weekly summary emails
- Deterministic automation actions and optional AI jobs
- Private token-authenticated MCP tools for mail and automations
- Render Blueprint for MCP and malware scanner services

## Verification

```bash
npm ci --ignore-scripts
npm run ci
npm audit --omit=dev
```

## Vercel

Deploy as a separate project named `wersee-mail-bridge` with:

```text
SUPABASE_URL
SUPABASE_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY
BRIDGE_MODE=control_plane
```

The browser receives only the publishable key and must authenticate with Supabase Auth. The service-role key remains server-side.

## AI

AI is optional. Store `mail_bridge_openai_api_key` in Supabase Vault or configure the generic AI webhook secrets. Without a provider, AI jobs safely wait while the rest of the mail platform continues to operate.

## Documentation

- `docs/MAIL-PLATFORM-V2.md`
- `docs/DEPLOYMENT-V2.md`
- `docs/AI-SERVICES.md`
- `docs/MCP.md`
- `docs/ADVANCED-LABELS-AND-MALWARE.md`
- `SECURITY.md`
