# Private ClamAV scanner

This optional service performs private attachment scanning before the mail bridge releases a message for delivery.

Run it on a private VM or container platform with at least 4 GB RAM. Do not expose ClamAV port 3310 publicly. Place an HTTPS reverse proxy in front of the scanner API and restrict access to `POST /scan` with `SCANNER_TOKEN`.

```bash
export SCANNER_TOKEN="$(openssl rand -hex 32)"
docker compose up -d
curl http://127.0.0.1:8080/health
```

Configure the Supabase Edge Function secrets:

```text
MAIL_BRIDGE_SCANNER_URL=https://scanner.example.com/scan
MAIL_BRIDGE_SCANNER_TOKEN=<same secret>
```

The scanner streams the file to `clamd` using `INSTREAM`. Signature databases are persisted in the `clamav-db` volume and refreshed by the official ClamAV container.
