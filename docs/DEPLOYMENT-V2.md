# Deployment v2

## Supabase

The production schema and Edge Functions are already applied to the Wersee project. For a clean project:

```bash
supabase db push
supabase functions deploy mail-bridge-outbound-worker --no-verify-jwt
supabase functions deploy mail-bridge-outbound-attachment-scanner --no-verify-jwt
supabase functions deploy mail-bridge-automation-worker --no-verify-jwt
supabase functions deploy mail-bridge-ai-worker --no-verify-jwt
supabase functions deploy mail-bridge-summary-worker --no-verify-jwt
supabase functions deploy mail-bridge-smtp-fallback-worker --no-verify-jwt
```

Create random worker tokens and matching function URLs in Supabase Vault. Do not commit them.

## Vercel

Create a separate project named `wersee-mail-bridge`. Do not overwrite the main `wersee` or `wersee-sites` projects.

Required server variables:

```text
SUPABASE_URL
SUPABASE_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY
BRIDGE_MODE=control_plane
```

`SUPABASE_SERVICE_ROLE_KEY` is server-only. The browser receives only the publishable key through `/api/runtime-config` and must authenticate with Supabase Auth.

## Render

Connect the repository as a Blueprint. `render.yaml` creates:

- `wersee-mail-mcp`
- `wersee-mail-attachment-scanner`

After the scanner deploys, copy its URL and token into Supabase Vault as:

```text
mail_bridge_private_scanner_url
mail_bridge_private_scanner_token
```

Then set `scanner_mode` to `private_scanner` or `combined` in `mail_bridge_attachment_policies`.

## Resend

Keep the single active signed webhook pointed at the Supabase `resend-webhook`. The database trigger links lifecycle events such as delivered, opened, clicked and bounced to outbound messages.
