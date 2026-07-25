import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { combineVerdicts, inspectAttachment } from "./attachment-security.js";

function requireEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

const supabaseUrl = requireEnv("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
if (!serviceKey) throw new Error("Supabase service key is not configured");
const resendApiKey = requireEnv("RESEND_API_KEY");
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function timingSafeTextEqual(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

async function getVaultSecret(name: string) {
  const { data, error } = await admin.rpc("mail_bridge_get_secret", { p_name: name });
  if (error || typeof data !== "string") throw new Error(`Secret ${name} is unavailable`);
  return data;
}
async function getVaultSecretOptional(name: string) {
  const { data, error } = await admin.rpc("mail_bridge_get_secret", { p_name: name });
  return !error && typeof data === "string" ? data : null;
}

function trustedDownloadUrl(raw: string) {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Unsafe attachment download URL");
  const resendHost = host === "resend.com" || host.endsWith(".resend.com") || host === "resend.app" || host.endsWith(".resend.app");
  const cloudFrontHost = host === "cloudfront.net" || host.endsWith(".cloudfront.net");
  const cloudFrontSigned = url.searchParams.has("Expires") && url.searchParams.has("Key-Pair-Id") && url.searchParams.has("Signature");
  if (!resendHost && !(cloudFrontHost && cloudFrontSigned)) throw new Error(`Unapproved attachment host: ${host}`);
  return url;
}

async function resendRequest(path: string) {
  const response = await fetch(`https://api.resend.com${path}`, {
    headers: { Authorization: `Bearer ${resendApiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw Object.assign(new Error(body?.message ?? `Resend returned ${response.status}`), { status: response.status });
  return body;
}

async function listAttachments(emailId: string) {
  const all: Array<Record<string, unknown>> = [];
  let after: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({ limit: "100" });
    if (after) query.set("after", after);
    const body = await resendRequest(`/emails/receiving/${encodeURIComponent(emailId)}/attachments?${query}`);
    const items = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
    all.push(...items);
    if (!body?.has_more || items.length === 0) return all;
    after = String(items.at(-1)?.id ?? "");
    if (!after) return all;
  }
  throw new Error("Attachment pagination exceeded limit");
}

async function downloadAttachment(urlValue: string, maxBytes: number) {
  const url = trustedDownloadUrl(urlValue);
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`Attachment download failed with ${response.status}`);
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw Object.assign(new Error("Attachment exceeds scan size limit"), { permanent: true, code: "scan_size_limit" });
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Attachment download returned no body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw Object.assign(new Error("Attachment exceeds scan size limit"), { permanent: true, code: "scan_size_limit" });
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function sha256(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function privateScanner(bytes: Uint8Array, job: Record<string, unknown>) {
  const endpoint = Deno.env.get("MAIL_BRIDGE_SCANNER_URL") ?? await getVaultSecretOptional("mail_bridge_private_scanner_url");
  const token = Deno.env.get("MAIL_BRIDGE_SCANNER_TOKEN") ?? await getVaultSecretOptional("mail_bridge_private_scanner_token");
  if (!endpoint || !token) return null;
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error("MAIL_BRIDGE_SCANNER_URL must use HTTPS");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/octet-stream",
      "X-Filename": encodeURIComponent(String(job.filename ?? "attachment")),
      "X-Content-Type": String(job.content_type ?? "application/octet-stream"),
    },
    body: bytes,
    signal: AbortSignal.timeout(120_000),
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) throw Object.assign(new Error(body?.error ?? `Private scanner returned ${response.status}`), { retryable: response.status >= 500 || response.status === 429 });
  const verdict = ["clean", "suspicious", "malicious"].includes(body?.verdict) ? body.verdict : "error";
  return {
    verdict,
    threatScore: Math.max(0, Math.min(100, Number(body?.threatScore ?? body?.score ?? (verdict === "malicious" ? 100 : verdict === "suspicious" ? 70 : 0)))),
    reasons: Array.isArray(body?.reasons) ? body.reasons.map(String) : [],
    signatures: Array.isArray(body?.signatures) ? body.signatures.map(String) : [],
    source: String(body?.engine ?? "clamav-private"),
    detectionCount: Number(body?.detectionCount ?? (verdict === "malicious" ? 1 : 0)),
    engineCount: Number(body?.engineCount ?? 1),
    metadata: body,
  };
}

async function virusTotalHashLookup(hash: string) {
  const key = Deno.env.get("VIRUSTOTAL_API_KEY") ?? await getVaultSecretOptional("mail_bridge_virustotal_api_key");
  if (!key) return null;
  const response = await fetch(`https://www.virustotal.com/api/v3/files/${hash}`, {
    headers: { "x-apikey": key, Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return { verdict: "unscanned", threatScore: 0, reasons: ["virustotal-hash-unknown"], signatures: [], source: "virustotal-hash", detectionCount: 0, engineCount: 0, metadata: { known: false } };
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body?.error?.message ?? `VirusTotal returned ${response.status}`), { retryable: response.status === 429 || response.status >= 500 });
  const stats = body?.data?.attributes?.last_analysis_stats ?? {};
  const malicious = Number(stats.malicious ?? 0);
  const suspicious = Number(stats.suspicious ?? 0);
  const total = Object.values(stats).reduce((sum: number, value) => sum + Number(value ?? 0), 0);
  const verdict = malicious > 0 ? "malicious" : suspicious > 0 ? "suspicious" : "clean";
  const threatScore = malicious > 0 ? Math.min(100, 70 + malicious * 5) : suspicious > 0 ? Math.min(90, 55 + suspicious * 5) : 0;
  return {
    verdict,
    threatScore,
    reasons: verdict === "clean" ? ["virustotal-known-clean"] : ["virustotal-detection"],
    signatures: [],
    source: "virustotal-hash",
    detectionCount: malicious + suspicious,
    engineCount: total,
    metadata: { known: true, stats },
  };
}

type OutboundScanJob = {
  attachment_id: string;
  outbound_message_id: string;
  storage_bucket: string;
  storage_path: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  attempt_count: number;
  max_scan_bytes: number;
  scanner_mode: string;
  quarantine_archives: boolean;
  quarantine_macro_documents: boolean;
  allow_public_malware_uploads: boolean;
};

type ScanJob = {
  scan_id: string;
  inbound_email_id: string;
  resend_email_id: string;
  attachment_id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  attempt_count: number;
  max_scan_bytes: number;
  scanner_mode: string;
  quarantine_archives: boolean;
  quarantine_macro_documents: boolean;
  allow_public_malware_uploads: boolean;
};

async function downloadStorageAttachment(job: OutboundScanJob) {
  const encodedPath = String(job.storage_path).split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/${encodeURIComponent(job.storage_bucket)}/${encodedPath}`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw Object.assign(new Error(`Storage attachment download failed with ${response.status}`), { status: response.status, retryable: response.status >= 500 || response.status === 429 });
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > job.max_scan_bytes) throw Object.assign(new Error("Attachment exceeds scan size limit"), { permanent: true, code: "scan_size_limit" });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > job.max_scan_bytes) throw Object.assign(new Error("Attachment exceeds scan size limit"), { permanent: true, code: "scan_size_limit" });
  return bytes;
}

async function finishOutbound(job: OutboundScanJob, result: Record<string, unknown>) {
  const { error } = await admin.rpc("mail_bridge_complete_outbound_attachment_scan", {
    p_attachment_id: job.attachment_id,
    p_verdict: result.verdict ?? "error",
    p_provider: result.provider ?? "heuristic",
    p_sha256: result.sha256 ?? null,
    p_threat_score: result.threatScore ?? 0,
    p_reasons: result.reasons ?? [],
    p_error: result.error ?? null,
    p_retryable: result.retryable ?? false,
    p_retry_after_seconds: result.retryAfterSeconds ?? null,
  });
  if (error) throw new Error(error.message);
}

async function processOutboundJob(job: OutboundScanJob) {
  try {
    if (job.size_bytes > job.max_scan_bytes) {
      await finishOutbound(job, { verdict: "suspicious", provider: "policy", threatScore: 75, reasons: ["scan-size-limit"] });
      return { attachment_id: job.attachment_id, status: "suspicious" };
    }
    const bytes = await downloadStorageAttachment(job);
    const hash = await sha256(bytes);
    const heuristic = { ...inspectAttachment({ bytes, filename: job.filename, contentType: job.content_type, policy: { quarantineArchives: job.quarantine_archives, quarantineMacroDocuments: job.quarantine_macro_documents } }), source: "heuristic" };
    const privateResult = ["private_scanner", "combined"].includes(job.scanner_mode) ? await privateScanner(bytes, job) : null;
    const vtResult = ["virustotal_hash", "combined"].includes(job.scanner_mode) ? await virusTotalHashLookup(hash) : null;
    const combined = combineVerdicts([heuristic, privateResult, vtResult]);
    await finishOutbound(job, { verdict: combined.verdict === "unscanned" ? "clean" : combined.verdict, provider: combined.sources.join("+") || "heuristic", sha256: hash, threatScore: combined.threatScore, reasons: combined.reasons, metadata: { heuristic, private_scanner: privateResult, virustotal: vtResult, byte_length: bytes.byteLength } });
    return { attachment_id: job.attachment_id, status: combined.verdict };
  } catch (error) {
    const value = error as { message?: string; retryable?: boolean; permanent?: boolean; status?: number };
    const retryable = value.retryable ?? (!value.permanent && value.status !== 404);
    await finishOutbound(job, { verdict: "error", provider: "scanner-error", threatScore: 70, reasons: ["scanner-error"], error: value.message ?? "Scan failed", retryable, retryAfterSeconds: retryable ? 300 : null });
    return { attachment_id: job.attachment_id, status: "error", retryable };
  }
}

async function finish(job: ScanJob, result: Record<string, unknown>) {
  const { error } = await admin.rpc("mail_bridge_complete_attachment_scan", {
    p_scan_id: job.scan_id,
    p_verdict: result.verdict ?? "error",
    p_provider: result.provider ?? "heuristic",
    p_sha256: result.sha256 ?? null,
    p_threat_score: result.threatScore ?? 0,
    p_detection_count: result.detectionCount ?? 0,
    p_engine_count: result.engineCount ?? 0,
    p_signatures: result.signatures ?? [],
    p_reasons: result.reasons ?? [],
    p_metadata: result.metadata ?? {},
    p_error: result.error ?? null,
    p_retryable: result.retryable ?? false,
    p_retry_after_seconds: result.retryAfterSeconds ?? null,
  });
  if (error) throw new Error(error.message);
}

async function processJob(job: ScanJob) {
  try {
    if (job.size_bytes > job.max_scan_bytes) {
      return await finish(job, {
        verdict: "suspicious", provider: "policy", threatScore: 75, reasons: ["scan-size-limit"],
        metadata: { declared_size: job.size_bytes, max_scan_bytes: job.max_scan_bytes },
      });
    }
    const attachments = await listAttachments(job.resend_email_id);
    const attachment = attachments.find((item) => String(item.id ?? item.attachment_id ?? "") === job.attachment_id)
      ?? attachments.find((item) => String(item.filename ?? "") === job.filename);
    if (!attachment || typeof attachment.download_url !== "string") throw Object.assign(new Error("Attachment download URL was not found"), { retryable: true });
    const bytes = await downloadAttachment(attachment.download_url, job.max_scan_bytes);
    const hash = await sha256(bytes);
    const heuristic = { ...inspectAttachment({
      bytes,
      filename: job.filename,
      contentType: job.content_type,
      policy: { quarantineArchives: job.quarantine_archives, quarantineMacroDocuments: job.quarantine_macro_documents },
    }), source: "heuristic" };
    const privateResult = ["private_scanner", "combined"].includes(job.scanner_mode) ? await privateScanner(bytes, job) : null;
    const vtResult = ["virustotal_hash", "combined"].includes(job.scanner_mode) ? await virusTotalHashLookup(hash) : null;
    const combined = combineVerdicts([heuristic, privateResult, vtResult]);
    const provider = combined.sources.join("+") || "heuristic";
    await finish(job, {
      verdict: combined.verdict === "unscanned" ? "clean" : combined.verdict,
      provider,
      sha256: hash,
      threatScore: combined.threatScore,
      reasons: combined.reasons,
      signatures: combined.signatures,
      detectionCount: Number(privateResult?.detectionCount ?? 0) + Number(vtResult?.detectionCount ?? 0),
      engineCount: Number(privateResult?.engineCount ?? 0) + Number(vtResult?.engineCount ?? 0),
      metadata: { heuristic, private_scanner: privateResult, virustotal: vtResult, byte_length: bytes.byteLength },
    });
    return { scan_id: job.scan_id, status: combined.verdict };
  } catch (error) {
    const value = error as { message?: string; retryable?: boolean; permanent?: boolean; status?: number };
    const retryable = value.retryable ?? (!value.permanent && value.status !== 404);
    await finish(job, { verdict: "error", provider: "scanner-error", threatScore: 70, reasons: ["scanner-error"], error: value.message ?? "Scan failed", retryable, retryAfterSeconds: retryable ? 300 : null });
    return { scan_id: job.scan_id, status: "error", retryable };
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const expected = await getVaultSecret("mail_bridge_scanner_token");
    const provided = request.headers.get("x-mail-bridge-scanner-token") ?? "";
    if (!timingSafeTextEqual(expected, provided)) return json({ error: "Unauthorized" }, 401);
    await admin.rpc("mail_bridge_release_stale_attachment_scans", { p_minutes: 15 });
    const [{ data, error }, outbound] = await Promise.all([
      admin.rpc("mail_bridge_claim_attachment_scans", { p_limit: 8, p_worker: "mail-bridge-attachment-scanner" }),
      admin.rpc("mail_bridge_claim_outbound_attachment_scans", { p_limit: 8, p_worker: "mail-bridge-attachment-scanner" }),
    ]);
    if (error) throw new Error(error.message);
    if (outbound.error && !/function .* does not exist/i.test(outbound.error.message ?? "")) throw new Error(outbound.error.message);
    const jobs = (data ?? []) as ScanJob[];
    const outboundJobs = (outbound.data ?? []) as OutboundScanJob[];
    const results = [];
    for (const job of jobs) results.push(await processJob(job));
    for (const job of outboundJobs) results.push(await processOutboundJob(job));
    return json({ success: true, claimed: jobs.length + outboundJobs.length, inbound_claimed: jobs.length, outbound_claimed: outboundJobs.length, results });
  } catch (error) {
    console.error("Attachment scanner failed", error instanceof Error ? error.message : "unknown error");
    return json({ error: "Attachment scanner failed" }, 500);
  }
});
