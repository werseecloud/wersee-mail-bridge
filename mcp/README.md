# Wersee Mail MCP

Private remote MCP server for Wersee Mail.

```text
GET /health
POST /mcp
```

Required Render variables:

```text
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
MCP_ALLOWED_ORIGINS=https://chatgpt.com,https://chat.openai.com
```

Authentication uses `mail_bridge_mcp_token` from Supabase Vault. `MCP_API_TOKEN` is an optional environment override for local testing or an isolated deployment.

The server exposes tools for search, fetch, sending, replies, drafts, labels, automations, AI jobs, summary schedules and health. Write tools require explicit user intent at the client layer.
