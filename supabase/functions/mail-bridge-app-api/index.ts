import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type User } from "@supabase/supabase-js";

const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured`);
  return value;
};

const supabaseUrl = env("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
if (!serviceKey) throw new Error("Supabase service key unavailable");

const db = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const LABEL = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const allowedOrigins = (Deno.env.get("MAIL_APP_ALLOWED_ORIGINS") ??
  "https://mail.wersee.com,https://wersee-mail-bridge.vercel.app,http://localhost:4173,http://localhost:5173")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

interface UserContext {
  user: User;
  isPlatformAdmin: boolean;
}

function originAllowed(origin: string) {
  return allowedOrigins.includes(origin) || /^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin);
}

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": originAllowed(origin) ? origin : allowedOrigins[0],
    "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  };
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), "Content-Type": "application/json" },
  });
}

function httpError(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

function cleanId(value: unknown) {
  const id = String(value ?? "");
  if (!UUID.test(id)) throw httpError("invalid_id", 400);
  return id;
}

function cleanEmail(value: unknown) {
  const email = String(value ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) throw httpError("invalid_email", 400);
  return email;
}

function addresses(value: unknown, required = false) {
  const input = Array.isArray(value) ? value : String(value ?? "").split(/[;,]/);
  const result = [...new Set(input.map((item) => String(item).trim().toLowerCase()).filter(Boolean))];
  if (required && result.length === 0) throw httpError("recipient_required", 400);
  if (result.length > 50 || result.some((item) => !EMAIL.test(item))) throw httpError("invalid_recipients", 400);
  return result;
}

function safe(value: unknown, max: number) {
  const text = value == null ? null : String(value).replace(/\0/g, "");
  if (text && text.length > max) throw httpError("content_too_large", 413);
  return text;
}

function randomBase64Url(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function challenge(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function secret(name: string, optional = false) {
  const { data, error } = await db.rpc("mail_bridge_get_secret", { p_name: name });
  if (error || typeof data !== "string") {
    if (optional) return null;
    throw httpError(`provider_not_configured:${name}`, 503);
  }
  return data;
}

async function currentUser(req: Request): Promise<UserContext> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw httpError("authentication_required", 401);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw httpError("invalid_session", 401);
  const { data: admin } = await db.from("resend_inbox_admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return { user: data.user, isPlatformAdmin: Boolean(admin) };
}

async function requestBody(req: Request) {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > 5_000_000) throw httpError("payload_too_large", 413);
  return await req.json().catch(() => ({})) as Record<string, unknown>;
}

function validateRedirect(value: unknown) {
  const fallback = "https://mail.wersee.com/auth/callback";
  const target = new URL(String(value ?? fallback));
  if (!originAllowed(target.origin) || target.pathname !== "/auth/callback") throw httpError("invalid_redirect_uri", 400);
  target.search = "";
  target.hash = "";
  return target.toString();
}

async function ownsInbound(userId: string, id: string) {
  const { data } = await db.from("resend_inbound_emails").select("id").eq("id", id).eq("owner_user_id", userId).maybeSingle();
  return Boolean(data);
}

async function ownsOutbound(userId: string, id: string) {
  const { data } = await db.from("mail_bridge_outbound_messages").select("id,status").eq("id", id).eq("created_by", userId).maybeSingle();
  return data;
}

async function bootstrap(context: UserContext) {
  const userId = context.user.id;
  const [folders, labels, identities, accounts, inbound, unread, quarantine, queued, accountErrors] = await Promise.all([
    db.from("mail_bridge_folders").select("key,display_name,description,icon,color,sort_order").eq("enabled", true).order("sort_order"),
    db.from("mail_bridge_labels").select("key,display_name,description,color,folder_key,minimum_score,severity,sort_order").eq("enabled", true).order("sort_order"),
    db.from("mail_bridge_identities").select("id,email,display_name,provider,is_default,enabled").eq("owner_user_id", userId).eq("enabled", true).order("is_default", { ascending: false }),
    db.from("mail_bridge_connected_accounts").select("id,provider,email,display_name,status,sync_enabled,send_enabled,last_synced_at,last_error,created_at,provider_config").eq("user_id", userId).order("created_at"),
    db.from("resend_inbound_emails").select("id", { count: "exact", head: true }).eq("owner_user_id", userId),
    db.from("resend_inbound_emails").select("id", { count: "exact", head: true }).eq("owner_user_id", userId).is("read_at", null),
    db.from("resend_inbound_emails").select("id", { count: "exact", head: true }).eq("owner_user_id", userId).eq("quarantined", true),
    db.from("mail_bridge_outbound_messages").select("id", { count: "exact", head: true }).eq("created_by", userId).in("status", ["queued", "processing", "failed"]),
    db.from("mail_bridge_connected_accounts").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "error"),
  ]);

  const error = folders.error || labels.error || identities.error || accounts.error || inbound.error || unread.error || quarantine.error || queued.error || accountErrors.error;
  if (error) throw error;

  return {
    user: { id: context.user.id, email: context.user.email, isPlatformAdmin: context.isPlatformAdmin },
    meta: { folders: folders.data ?? [], labels: labels.data ?? [], identities: identities.data ?? [] },
    accounts: accounts.data ?? [],
    status: {
      inboundTotal: inbound.count ?? 0,
      unread: unread.count ?? 0,
      quarantined: quarantine.count ?? 0,
      outboundQueued: queued.count ?? 0,
      connectedAccounts: (accounts.data ?? []).filter((account) => account.status === "connected").length,
      openHealth: accountErrors.count ?? 0,
    },
  };
}

async function inbox(userId: string, input: Record<string, unknown>) {
  let query = db.from("resend_inbound_emails")
    .select("id,resend_email_id,sender,recipients,reply_to,subject,received_at,read_at,folder_key,primary_label_key,primary_label_score,priority,quarantined,attachment_security_status,has_attachments,ai_summary,ai_reply_draft,category,thread_key,source_provider,source_account_id")
    .eq("owner_user_id", userId)
    .order("received_at", { ascending: false })
    .limit(Math.min(200, Math.max(1, Number(input.limit ?? 100))));
  const folder = String(input.folder ?? "all");
  if (folder !== "all") query = query.eq("folder_key", folder);
  const q = String(input.q ?? "").replace(/[%(),]/g, " ").trim();
  if (q) query = query.or(`subject.ilike.%${q}%,sender.ilike.%${q}%`);
  const { data, error } = await query;
  if (error) throw error;
  return { messages: data ?? [] };
}

async function message(userId: string, input: Record<string, unknown>) {
  const id = cleanId(input.id);
  const { data: email, error } = await db.from("resend_inbound_emails").select("*").eq("id", id).eq("owner_user_id", userId).single();
  if (error || !email) throw httpError("message_not_found", 404);
  const [{ data: labels }, { data: scans }, { data: replies }] = await Promise.all([
    db.from("mail_bridge_email_labels").select("*").eq("inbound_email_id", id).order("score", { ascending: false }),
    db.from("mail_bridge_attachment_scans").select("*").eq("inbound_email_id", id).order("created_at"),
    db.from("mail_bridge_outbound_messages").select("*").eq("in_reply_to_inbound_id", id).eq("created_by", userId).order("created_at"),
  ]);
  return { message: email, labels: labels ?? [], scans: scans ?? [], replies: replies ?? [] };
}

async function outbound(userId: string, input: Record<string, unknown>) {
  const view = String(input.view ?? "sent");
  let query = db.from("mail_bridge_outbound_messages")
    .select("id,identity_id,thread_key,in_reply_to_inbound_id,to_addresses,cc_addresses,bcc_addresses,subject,text_body,html_body,status,provider,provider_message_id,scheduled_at,sent_at,delivered_at,opened_at,clicked_at,last_error_code,last_error,created_at")
    .eq("created_by", userId)
    .order("created_at", { ascending: false })
    .limit(200);
  query = view === "drafts" ? query.eq("status", "draft") : query.neq("status", "draft");
  const { data, error } = await query;
  if (error) throw error;
  return { messages: data ?? [] };
}

async function messageAction(userId: string, input: Record<string, unknown>) {
  const id = cleanId(input.id);
  if (!await ownsInbound(userId, id)) throw httpError("message_not_found", 404);
  const operation = String(input.operation ?? "");
  if (operation === "mark_read" || operation === "mark_unread") {
    const { error } = await db.from("resend_inbound_emails").update({ read_at: operation === "mark_read" ? new Date().toISOString() : null }).eq("id", id).eq("owner_user_id", userId);
    if (error) throw error;
    return { ok: true };
  }
  if (operation === "move_folder") {
    const folder = String(input.folder ?? "");
    if (!LABEL.test(folder)) throw httpError("invalid_folder", 400);
    const { data: known } = await db.from("mail_bridge_folders").select("key").eq("key", folder).eq("enabled", true).maybeSingle();
    if (!known) throw httpError("unknown_folder", 400);
    const { error } = await db.from("resend_inbound_emails").update({ folder_key: folder }).eq("id", id).eq("owner_user_id", userId);
    if (error) throw error;
    return { ok: true };
  }
  if (operation === "add_label") {
    const label = String(input.label ?? "");
    if (!LABEL.test(label)) throw httpError("invalid_label", 400);
    const { data: known } = await db.from("mail_bridge_labels").select("key").eq("key", label).eq("enabled", true).maybeSingle();
    if (!known) throw httpError("unknown_label", 400);
    const { error } = await db.from("mail_bridge_email_labels").upsert({ inbound_email_id: id, label_key: label, score: 90, confidence: .99, source: "manual", reasons: ["manual-user-action"], is_primary: false }, { onConflict: "inbound_email_id,label_key" });
    if (error) throw error;
    return { ok: true };
  }
  throw httpError("unknown_operation", 400);
}

async function outboundAction(userId: string, input: Record<string, unknown>) {
  const operation = String(input.operation ?? "");
  const reply = operation.includes("reply");
  const draft = operation.includes("draft");
  const identityEmail = cleanEmail(input.identity);
  const { data: identity } = await db.from("mail_bridge_identities").select("id").eq("owner_user_id", userId).eq("email", identityEmail).eq("enabled", true).maybeSingle();
  if (!identity) throw httpError("sender_identity_unavailable", 403);
  const idempotencyKey = String(input.idempotencyKey ?? crypto.randomUUID()).slice(0, 240);
  const rpcName = reply ? "mail_bridge_queue_reply_for_user" : "mail_bridge_queue_outbound_for_user";
  const args = reply
    ? {
      p_owner_user_id: userId,
      p_inbound_id: cleanId(input.inboundId),
      p_identity_email: identityEmail,
      p_text: safe(input.text ?? "", 2_000_000),
      p_html: safe(input.html, 4_000_000),
      p_subject: safe(input.subject, 998),
      p_reply_all: Boolean(input.replyAll),
      p_idempotency_key: idempotencyKey,
      p_as_draft: draft,
    }
    : {
      p_owner_user_id: userId,
      p_identity_email: identityEmail,
      p_to: addresses(input.to, !draft),
      p_subject: safe(input.subject ?? "", 998),
      p_text: safe(input.text, 2_000_000),
      p_html: safe(input.html, 4_000_000),
      p_cc: addresses(input.cc),
      p_bcc: addresses(input.bcc),
      p_reply_to: addresses(input.replyTo),
      p_headers: {},
      p_in_reply_to_inbound_id: null,
      p_thread_key: null,
      p_scheduled_at: new Date().toISOString(),
      p_idempotency_key: idempotencyKey,
      p_as_draft: draft,
    };
  const { data, error } = await db.rpc(rpcName, args);
  if (error) throw error;
  return { id: typeof data === "string" ? data : Array.isArray(data) ? Object.values(data[0] ?? {})[0] : data, status: draft ? "draft" : "queued" };
}

async function registerAttachment(userId: string, input: Record<string, unknown>) {
  const messageId = cleanId(input.outboundMessageId);
  const storagePath = String(input.storagePath ?? "").slice(0, 1000);
  if (!storagePath.startsWith(`${messageId}/`) || storagePath.includes("..")) throw httpError("invalid_attachment_path", 400);
  const size = Math.max(0, Number(input.sizeBytes ?? 0));
  if (!Number.isFinite(size) || size > 24_000_000) throw httpError("attachment_limit", 413);
  const message = await ownsOutbound(userId, messageId);
  if (!message) throw httpError("outbound_message_not_found", 404);
  if (!["draft", "queued", "failed"].includes(String(message.status))) throw httpError("outbound_message_locked", 409);
  const row = {
    outbound_message_id: messageId,
    filename: String(input.filename ?? "attachment").slice(0, 255),
    content_type: String(input.contentType ?? "application/octet-stream").slice(0, 160),
    size_bytes: size,
    storage_bucket: "mail-bridge-outbound-attachments",
    storage_path: storagePath,
    scan_status: "pending",
  };
  const { data, error } = await db.from("mail_bridge_outbound_attachments").insert(row).select("id").single();
  if (error) throw error;
  await db.from("mail_bridge_outbound_messages").update({ attachment_security_status: "pending" }).eq("id", messageId).eq("created_by", userId);
  return { attachment: data };
}

async function aiRequest(userId: string, input: Record<string, unknown>) {
  const inboundId = cleanId(input.inboundId);
  if (!await ownsInbound(userId, inboundId)) throw httpError("message_not_found", 404);
  const requested = String(input.jobType ?? "summary");
  const map: Record<string, string> = {
    summary: "message_summary",
    message_summary: "message_summary",
    draft_reply: "draft_reply",
    classify: "classification",
    classification: "classification",
    extract_actions: "action_items",
    action_items: "action_items",
  };
  const jobType = map[requested];
  if (!jobType) throw httpError("invalid_ai_job", 400);
  const { data, error } = await db.rpc("mail_bridge_enqueue_ai_job", { p_job_type: jobType, p_inbound_id: inboundId, p_outbound_id: null, p_input: { requested_by: "mail-app" }, p_model: "gpt-5.6" });
  if (error) throw error;
  return { job: { id: data, status: "queued" } };
}

async function accounts(userId: string) {
  const { data, error } = await db.from("mail_bridge_connected_accounts")
    .select("id,provider,email,display_name,status,sync_enabled,send_enabled,last_synced_at,last_error,created_at,provider_config")
    .eq("user_id", userId)
    .order("created_at");
  if (error) throw error;
  return { accounts: data ?? [] };
}

async function startOauth(userId: string, input: Record<string, unknown>, existingId?: string) {
  const provider = String(input.provider ?? "");
  if (!["gmail", "microsoft"].includes(provider)) throw httpError("invalid_provider", 400);
  const email = cleanEmail(input.email);
  let accountId = existingId;
  if (accountId) {
    const { data } = await db.from("mail_bridge_connected_accounts").select("id").eq("id", accountId).eq("user_id", userId).eq("provider", provider).maybeSingle();
    if (!data) throw httpError("account_not_found", 404);
  } else {
    const { data, error } = await db.from("mail_bridge_connected_accounts")
      .upsert({ user_id: userId, provider, email, display_name: provider === "gmail" ? "Gmail" : "Microsoft 365", status: "authorization_required", auth_type: "oauth2" }, { onConflict: "user_id,provider,email" })
      .select("id")
      .single();
    if (error) throw error;
    accountId = data.id;
  }
  const clientId = await secret(provider === "gmail" ? "mail_bridge_google_client_id" : "mail_bridge_microsoft_client_id");
  const state = randomBase64Url(32);
  const verifier = randomBase64Url(48);
  const stateHash = await sha256(state);
  const codeChallenge = await challenge(verifier);
  const appRedirect = validateRedirect(input.redirectUri);
  const { error: stateError } = await db.rpc("mail_bridge_create_oauth_state", {
    p_account_id: accountId,
    p_provider: provider,
    p_state_hash: stateHash,
    p_verifier: verifier,
    p_redirect_uri: appRedirect,
    p_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  if (stateError) throw stateError;
  const callback = `${supabaseUrl.replace(/\/$/, "")}/functions/v1/mail-bridge-oauth-callback`;
  const authorization = new URL(provider === "gmail" ? "https://accounts.google.com/o/oauth2/v2/auth" : "https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
  authorization.searchParams.set("client_id", clientId ?? "");
  authorization.searchParams.set("redirect_uri", callback);
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("code_challenge", codeChallenge);
  authorization.searchParams.set("code_challenge_method", "S256");
  authorization.searchParams.set("login_hint", email);
  if (provider === "gmail") {
    authorization.searchParams.set("scope", "openid email profile https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.modify");
    authorization.searchParams.set("access_type", "offline");
    authorization.searchParams.set("prompt", "consent");
  } else {
    authorization.searchParams.set("scope", "openid profile email offline_access User.Read Mail.ReadWrite Mail.Send");
    authorization.searchParams.set("response_mode", "query");
  }
  return { authorizationUrl: authorization.toString(), accountId };
}

class LineClient {
  private buffer = "";
  private decoder = new TextDecoder();
  private encoder = new TextEncoder();
  constructor(private conn: Deno.TlsConn) {}
  async line() {
    while (!this.buffer.includes("\r\n")) {
      const bytes = new Uint8Array(4096);
      const count = await this.conn.read(bytes);
      if (count === null) throw new Error("connection_closed");
      this.buffer += this.decoder.decode(bytes.subarray(0, count), { stream: true });
      if (this.buffer.length > 1_000_000) throw new Error("server_response_too_large");
    }
    const index = this.buffer.indexOf("\r\n");
    const line = this.buffer.slice(0, index);
    this.buffer = this.buffer.slice(index + 2);
    return line;
  }
  async write(value: string) { await this.conn.write(this.encoder.encode(value)); }
  close() { try { this.conn.close(); } catch { /* ignore */ } }
}

function validateMailHost(value: unknown) {
  const hostname = String(value ?? "").trim().toLowerCase();
  if (!HOST.test(hostname) || hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".lan")) throw httpError("invalid_mail_server_host", 400);
  return hostname;
}

async function testImap(hostname: string, username: string, password: string) {
  const client = new LineClient(await Deno.connectTls({ hostname, port: 993 }));
  try {
    const greeting = await client.line();
    if (!/^\* (?:OK|PREAUTH)/i.test(greeting)) throw new Error("imap_greeting_failed");
    await client.write(`A1 LOGIN ${JSON.stringify(username)} ${JSON.stringify(password)}\r\n`);
    let accepted = false;
    for (let index = 0; index < 30; index++) {
      const line = await client.line();
      if (line.startsWith("A1 ")) { accepted = /^A1 OK/i.test(line); break; }
    }
    if (!accepted) throw new Error("imap_login_failed");
    await client.write("A2 LOGOUT\r\n");
  } finally { client.close(); }
}

async function testSmtp(hostname: string, username: string, password: string) {
  const client = new LineClient(await Deno.connectTls({ hostname, port: 465 }));
  const response = async (expected: number[]) => {
    const lines: string[] = [];
    let code = 0;
    while (true) {
      const line = await client.line();
      lines.push(line);
      const match = line.match(/^(\d{3})([ -])/);
      if (!match) continue;
      code = Number(match[1]);
      if (match[2] === " ") break;
    }
    if (!expected.includes(code)) throw new Error(`smtp_auth_failed:${lines.join(" | ").slice(0, 300)}`);
  };
  const command = async (value: string, expected: number[]) => { await client.write(`${value}\r\n`); await response(expected); };
  try {
    await response([220]);
    await command("EHLO mailbridge.wersee.com", [250]);
    await command("AUTH LOGIN", [334]);
    await command(btoa(username), [334]);
    await command(btoa(password), [235]);
    await command("QUIT", [221]);
  } finally { client.close(); }
}

async function accountConnect(userId: string, input: Record<string, unknown>) {
  if (input.provider !== "imap") return startOauth(userId, input);
  const email = cleanEmail(input.email);
  const username = String(input.username ?? email).trim();
  const password = String(input.password ?? "");
  const imapHost = validateMailHost(input.imapHost);
  const smtpHost = validateMailHost(input.smtpHost);
  const imapPort = Number(input.imapPort ?? 993);
  const smtpPort = Number(input.smtpPort ?? 465);
  if (imapPort !== 993 || smtpPort !== 465 || username.length < 1 || password.length < 8) throw httpError("invalid_mail_server_configuration", 400);
  await testImap(imapHost, username, password);
  await testSmtp(smtpHost, username, password);
  const { data, error } = await db.from("mail_bridge_connected_accounts")
    .upsert({ user_id: userId, provider: "imap", email, display_name: email, status: "pending_verification", auth_type: "password", provider_config: { imap_host: imapHost, imap_port: 993, smtp_host: smtpHost, smtp_port: 465, username }, sync_enabled: true, send_enabled: true }, { onConflict: "user_id,provider,email" })
    .select("id")
    .single();
  if (error) throw error;
  const { error: completeError } = await db.rpc("mail_bridge_complete_connected_account", {
    p_account_id: data.id,
    p_email: email,
    p_display_name: email,
    p_secret: JSON.stringify({ username, password }),
    p_scopes: ["imap", "smtp"],
    p_expires_at: null,
    p_provider_config: { imap_host: imapHost, imap_port: 993, smtp_host: smtpHost, smtp_port: 465, username },
  });
  if (completeError) throw completeError;
  return { accountId: data.id, status: "connected" };
}

async function automationList(userId: string) {
  const { data, error } = await db.from("mail_bridge_automations").select("*").eq("created_by", userId).order("created_at", { ascending: false });
  if (error) throw error;
  return { automations: data ?? [] };
}

function sanitizeAutomationActions(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 10) throw httpError("invalid_automation_actions", 400);
  const allowed = new Set(["set_priority", "add_label", "move_folder", "mark_read", "ai_summary", "ai_draft_reply"]);
  return value.map((raw) => {
    const action = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const type = String(action.type ?? "");
    if (!allowed.has(type)) throw httpError("unsupported_automation_action", 400);
    if (type === "add_label") return { type, label: String(action.label ?? "important").slice(0, 64), score: Math.min(100, Math.max(1, Number(action.score ?? 80))) };
    if (type === "move_folder") return { type, folder: String(action.folder ?? "general").slice(0, 64) };
    if (type === "set_priority") return { type, priority: Math.min(5, Math.max(1, Number(action.priority ?? 3))) };
    return { type };
  });
}

async function automationCreate(userId: string, input: Record<string, unknown>) {
  const name = String(input.name ?? "").trim().slice(0, 160);
  if (!name) throw httpError("automation_name_required", 400);
  const triggerType = String(input.triggerType ?? "inbound_received");
  if (!["inbound_received", "label_applied", "outbound_status", "schedule", "manual"].includes(triggerType)) throw httpError("invalid_automation_trigger", 400);
  const rawConditions = input.conditions && typeof input.conditions === "object" ? input.conditions as Record<string, unknown> : {};
  const conditionConfig = rawConditions.label ? { labels_any: [String(rawConditions.label)], minimum_label_score: 1 } : rawConditions;
  const { data, error } = await db.from("mail_bridge_automations").insert({
    name,
    trigger_type: triggerType,
    condition_config: conditionConfig,
    actions: sanitizeAutomationActions(input.actions),
    enabled: true,
    created_by: userId,
    next_run_at: triggerType === "schedule" ? new Date().toISOString() : null,
  }).select("*").single();
  if (error) throw error;
  return { automation: data };
}

async function summaryList(userId: string) {
  const { data, error } = await db.from("mail_bridge_summary_subscriptions").select("*").eq("created_by", userId).order("created_at", { ascending: false });
  if (error) throw error;
  return { subscriptions: data ?? [] };
}

async function summaryCreate(userId: string, input: Record<string, unknown>) {
  const recipient = cleanEmail(input.recipient);
  const frequency = String(input.frequency ?? "daily");
  const localTime = String(input.localTime ?? "08:00");
  const timezone = String(input.timezone ?? "Europe/Amsterdam").slice(0, 80);
  if (!["daily", "weekdays", "weekly"].includes(frequency) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(localTime) || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+$/.test(timezone)) throw httpError("invalid_summary_schedule", 400);
  const { data, error } = await db.from("mail_bridge_summary_subscriptions")
    .upsert({ recipient, frequency, local_time: localTime, timezone, ai_enabled: input.aiEnabled !== false, enabled: true, created_by: userId, next_run_at: new Date().toISOString() }, { onConflict: "created_by,recipient,frequency" })
    .select("*")
    .single();
  if (error) throw error;
  return { subscription: data };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  try {
    const context = await currentUser(req);
    const userId = context.user.id;
    const input = req.method === "POST" ? await requestBody(req) : {};
    const action = new URL(req.url).searchParams.get("action") ?? "bootstrap";
    let result: unknown;
    switch (action) {
      case "bootstrap": result = await bootstrap(context); break;
      case "inbox": result = await inbox(userId, input); break;
      case "message": result = await message(userId, input); break;
      case "outbound": result = await outbound(userId, input); break;
      case "message_action": result = await messageAction(userId, input); break;
      case "outbound_action": result = await outboundAction(userId, input); break;
      case "register_attachment": result = await registerAttachment(userId, input); break;
      case "ai_request": result = await aiRequest(userId, input); break;
      case "accounts": result = await accounts(userId); break;
      case "account_connect": result = await accountConnect(userId, input); break;
      case "account_authorize": {
        const id = cleanId(input.id);
        const { data: account, error } = await db.from("mail_bridge_connected_accounts").select("provider,email").eq("id", id).eq("user_id", userId).single();
        if (error || !account) throw httpError("account_not_found", 404);
        result = await startOauth(userId, { ...input, provider: account.provider, email: account.email }, id);
        break;
      }
      case "automations": result = await automationList(userId); break;
      case "automation_create": result = await automationCreate(userId, input); break;
      case "automation_toggle": {
        const { error } = await db.from("mail_bridge_automations").update({ enabled: Boolean(input.enabled), updated_at: new Date().toISOString() }).eq("id", cleanId(input.id)).eq("created_by", userId);
        if (error) throw error;
        result = { ok: true };
        break;
      }
      case "summaries": result = await summaryList(userId); break;
      case "summary_create": result = await summaryCreate(userId, input); break;
      default: throw httpError("unknown_action", 400);
    }
    return json(req, result);
  } catch (error) {
    const typed = error as { message?: string; status?: number };
    console.error("mail_bridge_app_api", typed.message ?? String(error));
    return json(req, { error: typed.message ?? "request_failed" }, typed.status ?? 500);
  }
});
