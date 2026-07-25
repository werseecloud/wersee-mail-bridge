
## Outlook fallback

The primary Outlook mirror is delivered through the authenticated STRATO SMTP relay. If STRATO rejects an individual message under its outbound local-policy/spam filter, a database trigger creates an idempotent `outlook-resend-fallback` delivery job. That fallback uses Resend after account quota becomes available; it does not bypass routing, quarantine, or allowlist checks.
