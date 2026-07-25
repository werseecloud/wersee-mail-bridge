import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import { combineVerdicts, inspectAttachment } from "./attachment-security.js";

const env = (name: string) => { const value = Deno.env.get(name); if (!value) throw new Error(`${name} is not configured`); return value; };
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
if (!serviceKey) throw new Error("Supabase service key is not configured");
const supabaseUrl = env("SUPABASE_URL");
const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
function json(body: unknown, status = 200) { return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } }); }
function same(a: string, b: string) { const x = new TextEncoder().encode(a); const y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function secret(name: string) { const { data, error } = await db.rpc("mail_bridge_get_secret", { p_name: name }); return !error && typeof data === "string" ? data : null; }
async function sha256(bytes: Uint8Array) { const digest = await crypto.subtle.digest("SHA-256", bytes); return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, "0")).join(""); }

async function download(job: any) {
  const path = String(job.storage_path).split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/${encodeURIComponent(job.storage_bucket)}/${path}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw Object.assign(new Error(`Storage returned ${response.status}`), { retryable: response.status >= 500 || response.status === 429 });
  const length = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > Number(job.max_scan_bytes)) throw Object.assign(new Error("Attachment exceeds scan size limit"), { permanent: true });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > Number(job.max_scan_bytes)) throw Object.assign(new Error("Attachment exceeds scan size limit"), { permanent: true });
  return bytes;
}

async function privateScan(bytes: Uint8Array, job: any) {
  const urlValue = Deno.env.get("MAIL_BRIDGE_SCANNER_URL") ?? await secret("mail_bridge_private_scanner_url");
  const token = Deno.env.get("MAIL_BRIDGE_SCANNER_TOKEN") ?? await secret("mail_bridge_private_scanner_token");
  if (!urlValue || !token) return null;
  const url = new URL(urlValue); if (url.protocol !== "https:") throw new Error("Private scanner must use HTTPS");
  const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(String(job.filename ?? "attachment")), "X-Content-Type": String(job.content_type ?? "application/octet-stream") }, body: bytes, signal: AbortSignal.timeout(120_000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(String(body?.error ?? `Private scanner returned ${response.status}`)), { retryable: response.status >= 500 || response.status === 429 });
  const verdict = ["clean", "suspicious", "malicious"].includes(body?.verdict) ? body.verdict : "error";
  return { verdict, threatScore: Math.max(0, Math.min(100, Number(body?.threatScore ?? body?.score ?? 0))), reasons: Array.isArray(body?.reasons) ? body.reasons.map(String) : [], signatures: Array.isArray(body?.signatures) ? body.signatures.map(String) : [], source: String(body?.engine ?? "private-scanner") };
}

async function complete(job: any, result: any) {
  const { error } = await db.rpc("mail_bridge_complete_outbound_attachment_scan", { p_attachment_id: job.attachment_id, p_verdict: result.verdict ?? "error", p_provider: result.provider ?? "heuristic", p_sha256: result.sha256 ?? null, p_threat_score: result.threatScore ?? 0, p_reasons: result.reasons ?? [], p_error: result.error ?? null, p_retryable: result.retryable ?? false, p_retry_after_seconds: result.retryAfterSeconds ?? null });
  if (error) throw new Error(error.message);
}

async function process(job: any) {
  try {
    const bytes = await download(job);
    const hash = await sha256(bytes);
    const heuristic = { ...inspectAttachment({ bytes, filename: job.filename, contentType: job.content_type, policy: { quarantineArchives: job.quarantine_archives, quarantineMacroDocuments: job.quarantine_macro_documents } }), source: "heuristic" };
    const provider = ["private_scanner", "combined"].includes(job.scanner_mode) ? await privateScan(bytes, job) : null;
    const result = combineVerdicts([heuristic, provider]);
    await complete(job, { verdict: result.verdict === "unscanned" ? "clean" : result.verdict, provider: result.sources.join("+") || "heuristic", sha256: hash, threatScore: result.threatScore, reasons: result.reasons });
    return { id: job.attachment_id, status: result.verdict };
  } catch (error) {
    const value = error as { message?: string; retryable?: boolean; permanent?: boolean };
    const retryable = value.retryable ?? !value.permanent;
    await complete(job, { verdict: "error", provider: "scanner-error", threatScore: 70, reasons: ["scanner-error"], error: value.message ?? "Scan failed", retryable, retryAfterSeconds: retryable ? 300 : null });
    return { id: job.attachment_id, status: "error", retryable };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const expected = await secret("mail_bridge_outbound_scanner_token");
    if (!expected || !same(expected, req.headers.get("x-mail-bridge-worker-token") ?? "")) return json({ error: "unauthorized" }, 401);
    const { data, error } = await db.rpc("mail_bridge_claim_outbound_attachment_scans", { p_limit: 8, p_worker: "mail-bridge-outbound-attachment-scanner" });
    if (error) throw new Error(error.message);
    const results = []; for (const job of data ?? []) results.push(await process(job));
    return json({ success: true, claimed: data?.length ?? 0, results });
  } catch (error) { console.error("mail_bridge_outbound_scanner_error", error instanceof Error ? error.message : String(error)); return json({ error: "worker_failed" }, 500); }
});
