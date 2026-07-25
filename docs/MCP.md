# Wersee Mail MCP

The repository includes a private remote MCP server under `mcp/`.

## Endpoints

```text
GET  /health
POST /mcp
```

The server accepts JSON-RPC MCP requests over HTTPS and requires a bearer token. It reads `mail_bridge_mcp_token` from Supabase Vault through a service-role-only RPC. `MCP_API_TOKEN` can be supplied as an optional environment override.

## Tool groups

- Search and fetch inbound/outbound mail
- Send, reply and create drafts
- List/apply labels and scores
- Create/list/run mail automations
- Queue AI summaries, classifications and reply drafts
- Create/list/trigger email summaries
- Inspect health, queues and provider state

Write tools are marked non-read-only and should only run after explicit user intent.

## Render deployment

`render.yaml` defines the MCP Docker service. Set:

```text
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
MCP_ALLOWED_ORIGINS
```

The bearer token remains in Supabase Vault. Never expose the service-role key to the browser or to MCP clients.

## ChatGPT connection

After Render provides a public HTTPS URL, use:

```text
https://YOUR-MCP-SERVICE.onrender.com/mcp
```

with the bearer token stored as `mail_bridge_mcp_token`. The current implementation is intended as a private authenticated MCP. A public Apps submission would additionally need the submission metadata, privacy/support pages and the authentication flow required for public distribution.
