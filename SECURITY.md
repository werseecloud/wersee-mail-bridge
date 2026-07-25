# Security design

## Trust boundaries

- Supabase is the live owner of routing, queues, archive data and provider credentials.
- Vercel is a separate authenticated control plane and is non-forwarding by default.
- Resend webhook bodies are verified against their raw bytes and timestamp.
- STRATO credentials exist only in Supabase Vault.
- Provider keys and control-plane credentials exist only in encrypted runtime variables.

## Access control

- Browser inbox access uses separate HTTP Basic Auth credentials.
- Mutating Vercel APIs use a strong bearer token.
- Supabase admin routes require a valid user JWT and membership of the mail-admin allowlist.
- Internal queue and worker RPCs are executable only by `service_role`.
- RLS is enabled on mail tables exposed through the API.

## Routing and delivery

- Destinations are selected from an allowlist; inbound content cannot choose an arbitrary external address.
- Jobs use idempotency keys, atomic claims, stale-lock recovery and bounded retries.
- Bridge-generated messages carry loop markers.
- STRATO Webmail delivery uses authenticated IMAP `APPEND`.
- Outlook delivery uses authenticated STRATO SMTP with a controlled Resend fallback.
- Vercel disaster-recovery forwarding cannot run in normal `control_plane` mode.

## Untrusted content

Email is hostile input. The control plane:

- never executes inbound HTML;
- renders message content as escaped, bounded text;
- blocks scripts, forms, remote images and tracking pixels;
- requires authentication for attachments and raw `.eml` downloads;
- permits only allowlisted HTTPS provider hosts;
- streams with hard byte limits;
- sanitizes filenames and response headers.

Supabase may retain full message bodies and attachment metadata for the operational inbox. Access is restricted by RLS and the admin API. Raw attachment bytes remain provider-hosted unless explicitly proxied or attached to a delivery.

## Secret handling

Never commit or publish:

- Resend API keys or webhook signing secrets;
- Supabase service-role/secret keys;
- STRATO usernames or passwords;
- Vercel or GitHub tokens;
- admin/inbox passwords;
- exported mail, raw `.eml` files or production logs.

On suspected exposure: disable the affected path, rotate the secret first, update Vault/runtime variables, then review IDs and timestamps without copying message bodies into an issue.


## Attachment security

Messages with attachments are held until the scanner marks every attachment clean. Suspicious, malicious, oversized, unscannable or repeatedly failing files are quarantined. Downloads are fail-closed and return HTTP 423 when no clean scan exists. The private scanner token and cron invocation token must be different secrets.
