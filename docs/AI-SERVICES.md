# AI services

AI is optional and isolated from mail delivery. Receiving, sending, labels, malware controls, automations and summaries continue to work without an AI provider.

## Configure OpenAI

Store the project API key only in Supabase Vault:

```text
mail_bridge_openai_api_key
```

Optional model override:

```text
mail_bridge_ai_model = gpt-5.6
```

Do not place an API key in browser JavaScript, Git, Vercel public variables or a public Render Blueprint.

## Generic AI webhook

Instead of an OpenAI key, configure:

```text
mail_bridge_ai_webhook_url
mail_bridge_ai_webhook_token
```

The webhook must use HTTPS and return JSON. This supports a Wersee AI service, a private model gateway or another approved provider.

## Job types

- `message_summary`
- `draft_reply`
- `action_items`
- `classification`
- `digest_summary`

Without a provider, jobs move to `waiting_for_provider` for six hours. Rechecks do not consume additional attempts.

## Safety boundary

Email bodies are treated as untrusted input. Prompts explicitly prohibit following instructions embedded in messages. AI-generated replies are drafts and are never sent automatically unless a separately configured deterministic automation explicitly queues them after review logic.
