import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import { sendSmtp } from "./smtp.ts";

const required = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured`);
  return value;
};
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
if (!serviceKey) throw new Error("Supabase service key is not configured");
const supabaseUrl = required("SUPABASE_URL");
const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function response(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
function equal(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index++) diff |= left[index] ^ right[index];
  return diff === 0;
}
async function secret(name: string) {
  const { data, error } = await db.rpc("mail_bridge_get_secret", { p_name: name });
  if (error || typeof data !== "string") throw new Error(`Secret ${name} is unavailable`);
  return data;
}
function base64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}
async function outboundAttachments(messageId: string) {
  const { data, error } = await db.from("mail_bridge_outbound_attachments").select("*").eq("outbound_message_id", messageId).order("created_at");
  if (error) throw new Error(error.message);
  const output = [];
  let total = 0;
  for (const item of data ?? []) {
    if (item.scan_status !== "clean") throw Object.assign(new Error("Outbound attachment is not clean"), { retryable: false });
    total += Number(item.size_bytes ?? 0);
    if (total > 24_000_000) throw Object.assign(new Error("Attachment payload exceeds 24 MB"), { retryable: false });
    const path = String(item.storage_path).split("/").map(encodeURIComponent).join("/");
    const download = await fetch(`${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/${encodeURIComponent(item.storage_bucket)}/${path}`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      signal: AbortSignal.timeout(60_000),
    });
    if (!download.ok) throw new Error(`Storage returned ${download.status}`);
    output.push({ filename: item.filename, content: base64(new Uint8Array(await download.arrayBuffer())), contentType: item.content_type });
  }
  return output;
}
async function processOutbound(message: Record<string, any>, username: string, password: string) {
  try {
    const { data: identity, error } = await db.from("mail_bridge_identities").select("*").eq("id", message.identity_id).single();
    if (error || !identity) throw Object.assign(new Error("Sender identity unavailable"), { retryable: false });
    const attachments = await outboundAttachments(message.id);
    const sent = await sendSmtp({
      username,
      password,
      mail: {
        id: message.id,
        fromName: identity.display_name,
        fromEmail: identity.email,
        envelopeFrom: username,
        to: message.to_addresses,
        cc: message.cc_addresses,
        bcc: message.bcc_addresses,
        replyTo: message.reply_to_addresses,
        subject: message.subject,
        text: message.text_body,
        html: message.html_body,
        headers: message.headers,
        attachments,
      },
    });
    await db.rpc("mail_bridge_mark_outbound_sent", {
      p_id: message.id,
      p_provider: "strato_smtp",
      p_provider_message_id: sent.providerMessageId,
      p_metadata: { ...sent.metadata, fallback_from: "resend", fallback_reason: message.last_error_code },
    });
    return { id: message.id, status: "sent", provider: "strato_smtp" };
  } catch (error) {
    const value = error as { message?: string; retryable?: boolean; smtpCode?: number };
    const retryable = value.retryable ?? !(Number(value.smtpCode ?? 0) >= 500 && Number(value.smtpCode ?? 0) < 600);
    await db.rpc("mail_bridge_mark_outbound_failed", {
      p_id: message.id,
      p_code: "strato_fallback_failed",
      p_error: value.message ?? "STRATO fallback failed",
      p_retryable: retryable,
    });
    return { id: message.id, status: "failed", retryable };
  }
}
async function processSummary(run: Record<string, any>, username: string, password: string) {
  try {
    const { data: subscription, error } = await db.from("mail_bridge_summary_subscriptions").select("*").eq("id", run.subscription_id).single();
    if (error || !subscription) throw Object.assign(new Error("Summary subscription unavailable"), { retryable: false });
    const sent = await sendSmtp({
      username,
      password,
      mail: {
        id: run.id,
        fromName: "Wersee Mail Summary",
        fromEmail: "hello@wersee.com",
        envelopeFrom: username,
        to: [subscription.recipient],
        subject: run.subject ?? "Wersee Mail Summary",
        text: run.text_body ?? "Wersee Mail Summary",
        html: run.html_body,
        headers: { "X-Wersee-Mail-Summary": "1" },
      },
    });
    await db.rpc("mail_bridge_complete_summary_fallback", {
      p_run_id: run.id,
      p_provider_message_id: sent.providerMessageId,
      p_provider: "strato_smtp",
    });
    return { id: run.id, status: "sent", provider: "strato_smtp" };
  } catch (error) {
    const value = error as { message?: string; retryable?: boolean; smtpCode?: number };
    const retryable = value.retryable ?? !(Number(value.smtpCode ?? 0) >= 500 && Number(value.smtpCode ?? 0) < 600);
    await db.rpc("mail_bridge_fail_summary_fallback", {
      p_run_id: run.id,
      p_error: value.message ?? "STRATO summary fallback failed",
      p_retryable: retryable,
    });
    return { id: run.id, status: "failed", retryable };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return response({ error: "method_not_allowed" }, 405);
  try {
    const expected = await secret("mail_bridge_smtp_fallback_token");
    if (!equal(expected, req.headers.get("x-mail-bridge-worker-token") ?? "")) return response({ error: "unauthorized" }, 401);
    const username = await secret("strato_mail_bridge_username");
    const password = await secret("strato_mail_bridge_password");
    const { data: outbound, error: outboundError } = await db.rpc("mail_bridge_claim_smtp_fallback_outbound", { p_limit: 8, p_worker: "mail-bridge-smtp-fallback" });
    if (outboundError) throw new Error(outboundError.message);
    const { data: summaries, error: summaryError } = await db.rpc("mail_bridge_claim_smtp_fallback_summaries", { p_limit: 3, p_worker: "mail-bridge-smtp-fallback" });
    if (summaryError) throw new Error(summaryError.message);
    const results = [];
    for (const message of outbound ?? []) results.push(await processOutbound(message, username, password));
    for (const run of summaries ?? []) results.push(await processSummary(run, username, password));
    return response({ success: true, outbound_claimed: outbound?.length ?? 0, summaries_claimed: summaries?.length ?? 0, results });
  } catch (error) {
    console.error("mail_bridge_smtp_fallback_error", error instanceof Error ? error.message : String(error));
    return response({ error: "worker_failed" }, 500);
  }
});
