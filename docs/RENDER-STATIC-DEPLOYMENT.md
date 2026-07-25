# Render Static Deployment

Wersee Mail uses Render only to serve compiled static files. Supabase is the complete backend and server layer.

## Render settings

```text
Service type: Static Site
Repository: werseecloud/wersee-mail-bridge
Branch: main
Build command: npm install --no-save typescript@5.9.2 && npm run build:frontend
Publish directory: dist
```

Environment variables:

```text
VITE_SUPABASE_URL=https://pkgwzusngqwnmdfpifnd.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<Supabase publishable key>
```

Add a rewrite from `/*` to `/index.html`. The repository `render.yaml` already describes this static configuration.

## Domain

Use `mail.wersee.com` as the Render custom domain. Vercel may remain the DNS-management/fallback layer, but it does not proxy application secrets and is not required for application requests.

After Render supplies the DNS target, create the DNS record in the domain-management layer and add these exact Supabase Auth redirects:

```text
https://mail.wersee.com/auth/callback
https://mail.wersee.com/**
```

Keep the Supabase Auth Site URL as:

```text
https://wersee.com
```

## Security boundary

The static site receives only the Supabase URL and publishable key. Every protected operation calls `mail-bridge-app-api` with the current Supabase user JWT. RLS and an explicit Wersee Mail admin check protect mailbox data.
