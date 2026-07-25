import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";

const env = (name: string) => { const value = Deno.env.get(name); if (!value) throw new Error(`${name} is not configured`); return value; };
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
if (!serviceKey) throw new Error("Supabase service key is not configured");
const db = createClient(env("SUPABASE_URL"), serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
function json(body: unknown, status = 200) { return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } }); }
function same(a: string, b: string) { const x = new TextEncoder().encode(a); const y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function secret(name: string) { const { data, error } = await db.rpc("mail_bridge_get_secret", { p_name: name }); if (error || typeof data !== "string") return null; return data; }

async function enqueueScheduled() {
  const now = new Date().toISOString();
  const { data: automations } = await db.from("mail_bridge_automations").select("*").eq("enabled", true).eq("trigger_type", "schedule").lte("next_run_at", now).limit(20);
  for (const automation of automations ?? []) {
    const intervalMinutes = Math.min(10080, Math.max(5, Number(automation.trigger_config?.interval_minutes ?? 1440)));
    const { data: event } = await db.from("mail_bridge_events").insert({ owner_user_id: automation.created_by, event_type: "automation.schedule", entity_type: "automation", entity_id: automation.id, payload: { scheduled_at: now } }).select("id").single();
    if (event?.id) await db.from("mail_bridge_automation_runs").insert({ owner_user_id: automation.created_by, automation_id: automation.id, event_id: event.id, input: { event_type: "automation.schedule" } });
    await db.from("mail_bridge_automations").update({ next_run_at: new Date(Date.now() + intervalMinutes * 60_000).toISOString(), updated_at: now }).eq("id", automation.id).eq("created_by", automation.created_by);
  }
}

async function loadInbound(id: string | null) {
  if (!id) return null;
  const { data, error } = await db.from("resend_inbound_emails").select("*").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
}
async function labelsFor(id: string | null) {
  if (!id) return [];
  const { data } = await db.from("mail_bridge_email_labels").select("label_key,score").eq("inbound_email_id", id);
  return data ?? [];
}
function conditionMatches(condition: Record<string, any>, inbound: any, labels: any[], run: any) {
  if (!condition || Object.keys(condition).length === 0) return true;
  const labelMap = new Map(labels.map((x) => [String(x.label_key), Number(x.score ?? 0)]));
  if (Array.isArray(condition.labels_any) && !condition.labels_any.some((x: string) => labelMap.has(x))) return false;
  if (Array.isArray(condition.labels_all) && !condition.labels_all.every((x: string) => labelMap.has(x))) return false;
  if (condition.minimum_label_score != null && Array.isArray(condition.labels_any) && !condition.labels_any.some((x: string) => (labelMap.get(x) ?? 0) >= Number(condition.minimum_label_score))) return false;
  if (condition.folder && inbound?.folder_key !== condition.folder) return false;
  if (condition.category && inbound?.category !== condition.category) return false;
  if (condition.sender_domain && !String(inbound?.source_domain ?? "").endsWith(String(condition.sender_domain).toLowerCase())) return false;
  if (condition.subject_contains && !String(inbound?.subject ?? "").toLowerCase().includes(String(condition.subject_contains).toLowerCase())) return false;
  if (condition.event_type && String(run.input?.event_type ?? "") !== condition.event_type) return false;
  return true;
}

async function addLabel(inboundId: string, label: string, score: number) {
  const safeScore = Math.min(100, Math.max(1, Math.round(score)));
  const { error } = await db.from("mail_bridge_email_labels").upsert({ inbound_email_id: inboundId, label_key: label, score: safeScore, confidence: 1, source: "automation", reasons: [{ signal: "automation", weight: safeScore }], is_primary: false }, { onConflict: "inbound_email_id,label_key" });
  if (error) throw new Error(error.message);
}
async function queueForward(ownerUserId: string, inbound: any, action: any) {
  const to = Array.isArray(action.to) ? action.to : [action.to];
  const subject = action.subject ?? `Fwd: ${inbound.subject ?? ""}`;
  const text = `${action.intro ?? "Forwarded by Wersee Mail Bridge."}\n\nFrom: ${inbound.sender}\n\n${inbound.text_body ?? String(inbound.html_body ?? "").replace(/<[^>]+>/g, " ")}`;
  const { data, error } = await db.rpc("mail_bridge_queue_outbound_for_user", { p_owner_user_id: ownerUserId, p_identity_email: action.identity ?? "hello@wersee.com", p_to: to, p_subject: subject, p_text: text, p_html: null, p_cc: [], p_bcc: [], p_reply_to: [], p_headers: { "X-Wersee-Automation": "forward" }, p_in_reply_to_inbound_id: inbound.id, p_thread_key: inbound.thread_key, p_scheduled_at: new Date().toISOString(), p_idempotency_key: action.idempotency_key ?? `automation-forward:${inbound.id}:${to.join(",")}`, p_as_draft: false });
  if (error) throw new Error(error.message);
  return data;
}
async function postWebhook(action: any, payload: any) {
  const url = new URL(String(action.url));
  if (url.protocol !== "https:") throw new Error("Webhook must use HTTPS");
  const rawAllow = await secret("mail_bridge_webhook_allowlist");
  const allow = (rawAllow ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!allow.some((suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`))) throw new Error("Webhook host is not allowlisted");
  const token = action.token_secret ? await secret(String(action.token_secret)) : null;
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(payload), signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Webhook returned ${response.status}`);
}

async function executeAction(action: any, inbound: any, run: any) {
  switch (action.type) {
    case "set_priority":
      if (!inbound) throw new Error("set_priority requires inbound email");
      await db.from("resend_inbound_emails").update({ priority: Math.min(5, Math.max(1, Number(action.priority ?? 3))), updated_at: new Date().toISOString() }).eq("id", inbound.id).eq("owner_user_id", run.owner_user_id);
      return { type: action.type, success: true };
    case "add_label":
      if (!inbound) throw new Error("add_label requires inbound email");
      await addLabel(inbound.id, String(action.label), Number(action.score ?? 80));
      return { type: action.type, label: action.label };
    case "move_folder":
      if (!inbound) throw new Error("move_folder requires inbound email");
      await db.from("resend_inbound_emails").update({ folder_key: String(action.folder), updated_at: new Date().toISOString() }).eq("id", inbound.id).eq("owner_user_id", run.owner_user_id);
      return { type: action.type, folder: action.folder };
    case "mark_read":
      if (!inbound) throw new Error("mark_read requires inbound email");
      await db.from("resend_inbound_emails").update({ read_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", inbound.id).eq("owner_user_id", run.owner_user_id);
      return { type: action.type };
    case "ai_summary":
      if (!inbound) throw new Error("ai_summary requires inbound email");
      await db.rpc("mail_bridge_enqueue_ai_job", { p_job_type: "message_summary", p_inbound_id: inbound.id, p_outbound_id: null, p_input: {}, p_model: action.model ?? "gpt-5.6" });
      return { type: action.type, queued: true };
    case "ai_draft_reply":
      if (!inbound) throw new Error("ai_draft_reply requires inbound email");
      await db.rpc("mail_bridge_enqueue_ai_job", { p_job_type: "draft_reply", p_inbound_id: inbound.id, p_outbound_id: null, p_input: {}, p_model: action.model ?? "gpt-5.6" });
      return { type: action.type, queued: true };
    case "forward":
      if (!inbound) throw new Error("forward requires inbound email");
      return { type: action.type, outbound_id: await queueForward(run.owner_user_id, inbound, action) };
    case "send_template": {
      const vars = { ...(action.variables ?? {}), subject: inbound?.subject ?? "", sender: inbound?.sender ?? "" };
      const render = (value: string) => String(value ?? "").replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_m, key) => String(vars[key] ?? ""));
      const { data, error } = await db.rpc("mail_bridge_queue_outbound_for_user", { p_owner_user_id: run.owner_user_id, p_identity_email: action.identity ?? "hello@wersee.com", p_to: Array.isArray(action.to) ? action.to : [action.to], p_subject: render(action.subject), p_text: render(action.text), p_html: action.html ? render(action.html) : null, p_cc: [], p_bcc: [], p_reply_to: [], p_headers: { "X-Wersee-Automation": "template" }, p_in_reply_to_inbound_id: inbound?.id ?? null, p_thread_key: inbound?.thread_key ?? null, p_scheduled_at: new Date().toISOString(), p_idempotency_key: `automation-template:${run.id}:${action.key ?? "default"}`, p_as_draft: false });
      if (error) throw new Error(error.message);
      return { type: action.type, outbound_id: data };
    }
    case "webhook":
      await postWebhook(action, { automation_run_id: run.id, inbound, event: run.input });
      return { type: action.type, delivered: true };
    case "wersee_workflow": {
      const workflowId = String(action.workflow_id ?? "");
      const { data: workflow, error } = await db.from("workflows").select("id,published_version_id,status").eq("id", workflowId).eq("owner_id", run.owner_user_id).single();
      if (error || !workflow || workflow.status !== "active") throw new Error("Wersee workflow is unavailable");
      await db.from("workflow_runs").insert({ workflow_id: workflow.id, version_id: workflow.published_version_id, initiated_by: run.owner_user_id, status: "queued", trigger_type: "mail_bridge", input: { inbound_email_id: inbound?.id ?? null, automation_run_id: run.id }, idempotency_key: `mail-bridge:${run.id}:${workflow.id}` });
      return { type: action.type, workflow_id: workflow.id };
    }
    default: throw new Error(`Unsupported automation action: ${action.type}`);
  }
}

async function processRun(run: any) {
  const { data: automation, error } = await db.from("mail_bridge_automations").select("*").eq("id", run.automation_id).eq("created_by", run.owner_user_id).single();
  if (error || !automation || !automation.enabled) {
    await db.from("mail_bridge_automation_runs").update({ status: "skipped", error: "Automation disabled or missing", completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", run.id);
    return { id: run.id, status: "skipped" };
  }
  const inbound = await loadInbound(run.inbound_email_id);
  if (inbound && inbound.owner_user_id !== run.owner_user_id) throw new Error("Inbound mailbox ownership mismatch");
  const labels = await labelsFor(run.inbound_email_id);
  if (!conditionMatches(automation.condition_config ?? {}, inbound, labels, run)) {
    await db.from("mail_bridge_automation_runs").update({ status: "skipped", output: { reason: "conditions_not_met" }, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", run.id);
    return { id: run.id, status: "skipped" };
  }
  try {
    const output = [];
    for (const action of automation.actions ?? []) output.push(await executeAction(action, inbound, run));
    await db.from("mail_bridge_automation_runs").update({ status: "completed", output: { actions: output }, error: null, completed_at: new Date().toISOString(), locked_at: null, locked_by: null, updated_at: new Date().toISOString() }).eq("id", run.id);
    await db.from("mail_bridge_automations").update({ last_run_at: new Date().toISOString(), run_count: Number(automation.run_count ?? 0) + 1, success_count: Number(automation.success_count ?? 0) + 1, updated_at: new Date().toISOString() }).eq("id", automation.id).eq("created_by", run.owner_user_id);
    return { id: run.id, status: "completed", actions: output.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const retry = run.attempt_count < run.max_attempts;
    await db.from("mail_bridge_automation_runs").update({ status: retry ? "failed" : "cancelled", error: message.slice(0, 2000), next_attempt_at: new Date(Date.now() + Math.min(21_600_000, 60_000 * 2 ** Math.max(0, run.attempt_count - 1))).toISOString(), locked_at: null, locked_by: null, updated_at: new Date().toISOString() }).eq("id", run.id);
    await db.from("mail_bridge_automations").update({ last_run_at: new Date().toISOString(), run_count: Number(automation.run_count ?? 0) + 1, failure_count: Number(automation.failure_count ?? 0) + 1, updated_at: new Date().toISOString() }).eq("id", automation.id).eq("created_by", run.owner_user_id);
    return { id: run.id, status: retry ? "failed" : "cancelled", error: message.slice(0, 100) };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const expected = await secret("mail_bridge_automation_worker_token");
    if (!expected || !same(expected, req.headers.get("x-mail-bridge-worker-token") ?? "")) return json({ error: "unauthorized" }, 401);
    await enqueueScheduled();
    const { data, error } = await db.rpc("mail_bridge_claim_automation_runs", { p_limit: 12, p_worker: "mail-bridge-automation-worker" });
    if (error) throw new Error(error.message);
    const results = [];
    for (const run of data ?? []) results.push(await processRun(run));
    return json({ success: true, claimed: data?.length ?? 0, results });
  } catch (error) {
    console.error("mail_bridge_automation_worker_error", error instanceof Error ? error.message : String(error));
    return json({ error: "worker_failed" }, 500);
  }
});
