import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import { buildMime, sendSmtp } from "./smtp.ts";

const env = (name: string) => { const value = Deno.env.get(name); if (!value) throw new Error(`${name} is not configured`); return value; };
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
if (!serviceKey) throw new Error("Supabase service key is not configured");
const supabaseUrl = env("SUPABASE_URL");
const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const resendKey = env("RESEND_API_KEY");
const encoder = new TextEncoder();

function json(body: unknown, status = 200) { return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } }); }
function safeHeader(value: unknown) { return String(value ?? "").replace(/[\r\n\0]+/g, " ").slice(0, 998); }
function base64(bytes: Uint8Array) { let out = ""; for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(out); }
function same(a: string, b: string) { const x = new TextEncoder().encode(a); const y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function secret(name: string) { const { data, error } = await db.rpc("mail_bridge_get_secret", { p_name: name }); if (error || typeof data !== "string") throw new Error(`Secret ${name} is unavailable`); return data; }


function base64Url(bytes: Uint8Array) { let binary = ""; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
async function providerTokens(account: Record<string, any>) {
  const raw = await secret(String(account.secret_name));
  let tokens = JSON.parse(raw || "{}");
  const expires = account.token_expires_at ? new Date(account.token_expires_at).getTime() : 0;
  if (expires && expires < Date.now() + 120_000 && tokens.refresh_token) {
    const provider = String(account.provider);
    const clientId = await secret(provider === "gmail" ? "mail_bridge_google_client_id" : "mail_bridge_microsoft_client_id");
    const clientSecret = await secret(provider === "gmail" ? "mail_bridge_google_client_secret" : "mail_bridge_microsoft_client_secret");
    const endpoint = provider === "gmail" ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
    const form = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: String(tokens.refresh_token), grant_type: "refresh_token" });
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form, signal: AbortSignal.timeout(30_000) });
    const next = await response.json();
    if (!response.ok || !next.access_token) throw new Error(String(next.error_description ?? next.error ?? "provider_token_refresh_failed"));
    tokens = { ...tokens, ...next, refresh_token: next.refresh_token ?? tokens.refresh_token, obtained_at: new Date().toISOString() };
    await db.rpc("mail_bridge_store_account_secret", { p_account_id: account.id, p_secret: JSON.stringify(tokens), p_description: "Refreshed OAuth tokens for connected mailbox" });
    await db.from("mail_bridge_connected_accounts").update({ token_expires_at: new Date(Date.now() + Number(next.expires_in ?? 3600) * 1000).toISOString(), updated_at: new Date().toISOString() }).eq("id", account.id);
  }
  return tokens;
}
async function sendConnectedAccount(account: Record<string, any>, identity: Record<string, any>, message: Record<string, any>, payload: Record<string, unknown>, attachments: Array<{ filename: string; content: string; contentType?: string }>) {
  const provider = String(account.provider);
  if (provider === "imap") {
    const credentials = JSON.parse(await secret(String(account.secret_name)) || "{}");
    const smtp = await sendSmtp({ username: String(credentials.username ?? account.provider_config?.username ?? account.email), password: String(credentials.password ?? ""), hostname: String(account.provider_config?.smtp_host ?? ""), port: Number(account.provider_config?.smtp_port ?? 465), mail: { id: message.id, fromName: identity.display_name, fromEmail: identity.email, envelopeFrom: identity.email, to: message.to_addresses, cc: message.cc_addresses, bcc: message.bcc_addresses, replyTo: message.reply_to_addresses, subject: message.subject, text: payload.text as string | undefined, html: payload.html as string | undefined, headers: message.headers ?? {}, attachments } });
    return { provider: "imap_smtp", providerMessageId: smtp.providerMessageId.replace("strato-smtp", "imap-smtp"), metadata: smtp.metadata };
  }
  const tokens = await providerTokens(account);
  const accessToken = String(tokens.access_token ?? "");
  if (!accessToken) throw new Error("connected_account_access_token_missing");
  if (provider === "gmail") {
    const mime = buildMime({ id: message.id, fromName: identity.display_name, fromEmail: identity.email, envelopeFrom: identity.email, to: message.to_addresses, cc: message.cc_addresses, bcc: message.bcc_addresses, replyTo: message.reply_to_addresses, subject: message.subject, text: payload.text as string | undefined, html: payload.html as string | undefined, headers: message.headers ?? {}, attachments });
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw: base64Url(encoder.encode(mime)), threadId: message.provider_thread_id ?? undefined }), signal: AbortSignal.timeout(60_000) });
    const result = await response.json();
    if (!response.ok || !result.id) throw new Error(String(result.error?.message ?? "gmail_send_failed"));
    return { provider: "gmail", providerMessageId: String(result.id), metadata: { threadId: result.threadId } };
  }
  const graphAttachments = attachments.map((item) => ({ "@odata.type": "#microsoft.graph.fileAttachment", name: item.filename, contentType: item.contentType ?? "application/octet-stream", contentBytes: item.content }));
  const mail = { message: { subject: message.subject, body: { contentType: payload.html ? "HTML" : "Text", content: String(payload.html ?? payload.text ?? "") }, toRecipients: (message.to_addresses ?? []).map((address: string) => ({ emailAddress: { address } })), ccRecipients: (message.cc_addresses ?? []).map((address: string) => ({ emailAddress: { address } })), bccRecipients: (message.bcc_addresses ?? []).map((address: string) => ({ emailAddress: { address } })), replyTo: (message.reply_to_addresses ?? []).map((address: string) => ({ emailAddress: { address } })), attachments: graphAttachments }, saveToSentItems: true };
  const response = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify(mail), signal: AbortSignal.timeout(60_000) });
  if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(String(result.error?.message ?? "microsoft_send_failed")); }
  return { provider: "microsoft", providerMessageId: `microsoft:${message.id}`, metadata: { accepted: true } };
}

async function loadAttachments(messageId: string) {
  const { data, error } = await db.from("mail_bridge_outbound_attachments").select("*").eq("outbound_message_id", messageId).order("created_at");
  if (error) throw new Error(error.message);
  const attachments = [];
  let total = 0;
  for (const item of data ?? []) {
    if (item.scan_status !== "clean") throw Object.assign(new Error(`Attachment ${item.filename} is not clean`), { retryable: false, code: "attachment_not_clean" });
    total += Number(item.size_bytes ?? 0);
    if (total > 24_000_000) throw Object.assign(new Error("Attachment payload exceeds 24 MB"), { retryable: false, code: "attachment_limit" });
    const url = `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/${encodeURIComponent(item.storage_bucket)}/${String(item.storage_path).split("/").map(encodeURIComponent).join("/")}`;
    const response = await fetch(url, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, signal: AbortSignal.timeout(45_000) });
    if (!response.ok) throw new Error(`Storage download failed with ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    attachments.push({ filename: safeHeader(item.filename), content: base64(bytes), contentType: item.content_type });
  }
  return attachments;
}

async function processMessage(message: Record<string, any>) {
  try {
    const { data: identity, error: identityError } = await db.from("mail_bridge_identities").select("*").eq("id", message.identity_id).single();
    if (identityError || !identity || !identity.enabled) throw Object.assign(new Error("Sender identity unavailable"), { retryable: false, code: "identity_unavailable" });
    const attachments = await loadAttachments(message.id);
    const { data: connectedAccount } = identity.connected_account_id ? await db.from("mail_bridge_connected_accounts").select("*").eq("id", identity.connected_account_id).eq("status", "connected").maybeSingle() : { data: null };
    const signatureText = identity.signature_text ? `\n\n${identity.signature_text}` : "";
    const signatureHtml = identity.signature_html ? `<br><br>${identity.signature_html}` : "";
    const payload: Record<string, unknown> = {
      from: `${safeHeader(identity.display_name)} <${identity.email}>`,
      to: message.to_addresses,
      cc: message.cc_addresses?.length ? message.cc_addresses : undefined,
      bcc: message.bcc_addresses?.length ? message.bcc_addresses : undefined,
      reply_to: message.reply_to_addresses?.length ? message.reply_to_addresses : undefined,
      subject: safeHeader(message.subject),
      text: message.text_body != null ? `${message.text_body}${signatureText}` : undefined,
      html: message.html_body != null ? `${message.html_body}${signatureHtml}` : undefined,
      headers: message.headers ?? {},
      attachments: attachments.length ? attachments : undefined,
      tags: [{ name: "source", value: "wersee_mail_bridge" }, { name: "outbound_id", value: String(message.id).replace(/-/g, "_") }],
    };
    if (!payload.text && !payload.html) payload.text = "";
    let provider = String(identity.provider ?? "resend");
    let providerMessageId = "";
    let providerMetadata: Record<string, unknown> = { attachment_count: attachments.length };
    if (connectedAccount && ["gmail", "microsoft", "imap"].includes(String(connectedAccount.provider))) {
      const connected = await sendConnectedAccount(connectedAccount, identity, message, payload, attachments);
      provider = connected.provider;
      providerMessageId = connected.providerMessageId;
      providerMetadata = { ...providerMetadata, ...connected.metadata, connected_account_id: connectedAccount.id };
    } else if (provider === "strato_smtp") {
      const username = await secret(String(identity.provider_config?.username_secret ?? "strato_mail_bridge_username"));
      const password = await secret(String(identity.provider_config?.password_secret ?? "strato_mail_bridge_password"));
      const smtp = await sendSmtp({ username, password, hostname: String(identity.provider_config?.smtp_host ?? "smtp.strato.de"), port: Number(identity.provider_config?.smtp_port ?? 465), mail: { id: message.id, fromName: identity.display_name, fromEmail: identity.email, envelopeFrom: username, to: message.to_addresses, cc: message.cc_addresses, bcc: message.bcc_addresses, replyTo: message.reply_to_addresses, subject: message.subject, text: payload.text as string | undefined, html: payload.html as string | undefined, headers: message.headers ?? {}, attachments } });
      providerMessageId = smtp.providerMessageId;
      providerMetadata = { ...providerMetadata, ...smtp.metadata };
    } else {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": String(message.idempotency_key).slice(0, 256) },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(60_000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.id) {
        const errorMessage = String(result?.message ?? `Resend returned ${response.status}`);
        const fallbackAllowed = response.status === 429 || response.status >= 500 || /quota|rate limit|temporar/i.test(errorMessage);
        if (!fallbackAllowed) {
          const error = new Error(errorMessage);
          Object.assign(error, { status: response.status, code: result?.name ?? result?.type ?? "resend_error" });
          throw error;
        }
        const username = await secret("strato_mail_bridge_username");
        const password = await secret("strato_mail_bridge_password");
        const smtp = await sendSmtp({ username, password, mail: { id: message.id, fromName: identity.display_name, fromEmail: identity.email, envelopeFrom: username, to: message.to_addresses, cc: message.cc_addresses, bcc: message.bcc_addresses, replyTo: message.reply_to_addresses, subject: message.subject, text: payload.text as string | undefined, html: payload.html as string | undefined, headers: message.headers ?? {}, attachments } });
        provider = "strato_smtp";
        providerMessageId = smtp.providerMessageId;
        providerMetadata = { ...providerMetadata, ...smtp.metadata, fallback_from: "resend", fallback_reason: errorMessage.slice(0, 300) };
      } else {
        providerMessageId = result.id;
      }
    }
    await db.rpc("mail_bridge_mark_outbound_sent", { p_id: message.id, p_provider: provider, p_provider_message_id: providerMessageId, p_metadata: providerMetadata });
    return { id: message.id, status: "sent", provider, provider_message_id: providerMessageId };
  } catch (error) {
    const e = error as { message?: string; status?: number; retryable?: boolean; code?: string };
    const permanent = e.retryable === false || [400, 401, 403, 404, 422].includes(Number(e.status ?? 0));
    const quota = [429].includes(Number(e.status ?? 0)) || /quota|rate limit/i.test(e.message ?? "");
    await db.rpc("mail_bridge_mark_outbound_failed", { p_id: message.id, p_code: e.code ?? (quota ? "provider_quota" : "send_failed"), p_error: e.message ?? "Send failed", p_retryable: !permanent });
    return { id: message.id, status: "failed", error: e.code ?? "send_failed" };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const expected = await secret("mail_bridge_outbound_worker_token");
    const provided = req.headers.get("x-mail-bridge-worker-token") ?? "";
    if (!same(expected, provided)) return json({ error: "unauthorized" }, 401);
    const { data, error } = await db.rpc("mail_bridge_claim_outbound", { p_limit: 10, p_worker: "mail-bridge-outbound-worker" });
    if (error) throw new Error(error.message);
    const results = [];
    for (const message of data ?? []) results.push(await processMessage(message));
    return json({ success: true, claimed: data?.length ?? 0, results });
  } catch (error) {
    console.error("mail_bridge_outbound_worker_error", error instanceof Error ? error.message : String(error));
    return json({ error: "worker_failed" }, 500);
  }
});
