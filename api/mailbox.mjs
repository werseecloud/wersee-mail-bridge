import { loadConfig } from '../lib/config.mjs';
import { json, methodNotAllowed, readJsonBody } from '../lib/http.mjs';
import { requireMailAdmin } from '../lib/user-auth.mjs';
import { supabaseRequest } from '../lib/supabase.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const LABEL = /^[a-z0-9][a-z0-9_-]{0,63}$/;

function cleanId(value, name = 'id') {
  const result = String(value ?? '').trim();
  if (!UUID.test(result)) throw Object.assign(new Error(`${name} is invalid`), { status: 400 });
  return result;
}
function cleanLabel(value) {
  const result = String(value ?? '').trim().toLowerCase();
  if (!LABEL.test(result)) throw Object.assign(new Error('label is invalid'), { status: 400 });
  return result;
}
function cleanAddresses(value, { allowEmpty = false } = {}) {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  const result = [...new Set(values.map((item) => String(item).trim().toLowerCase()).filter(Boolean))];
  if (!allowEmpty && result.length === 0) throw Object.assign(new Error('at least one recipient is required'), { status: 400 });
  if (result.length > 50 || result.some((item) => !EMAIL.test(item))) throw Object.assign(new Error('recipient list is invalid'), { status: 400 });
  return result;
}
function safeText(value, max) {
  const text = value == null ? null : String(value).replace(/\0/g, '');
  if (text != null && text.length > max) throw Object.assign(new Error('content is too large'), { status: 413 });
  return text;
}
async function rpc(config, name, args) {
  return supabaseRequest(config, `/rest/v1/rpc/${encodeURIComponent(name)}`, { method: 'POST', body: args });
}
function normalizeRpcScalar(data) {
  if (Array.isArray(data) && data.length === 1 && typeof data[0] === 'object') return Object.values(data[0])[0];
  return data;
}
function configForMailbox() {
  return loadConfig({ requireWebhook: false, requireAdmin: false, requireInbox: false, requireDatabase: true, requireResend: false });
}

async function listInbox(config, url) {
  const limit = Math.min(200, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '80', 10) || 80));
  const params = new URLSearchParams({
    select: 'id,resend_email_id,message_id,sender,recipients,reply_to,subject,received_at,read_at,folder_key,primary_label_key,primary_label_score,label_scores,priority,quarantined,attachment_security_status,has_attachments,ai_summary,ai_reply_draft,category,thread_key',
    order: 'received_at.desc',
    limit: String(limit),
  });
  const folder = url.searchParams.get('folder');
  if (folder && folder !== 'all') params.set('folder_key', `eq.${cleanLabel(folder)}`);
  const unread = url.searchParams.get('unread');
  if (unread === 'true') params.set('read_at', 'is.null');
  const q = String(url.searchParams.get('q') ?? '').trim().slice(0, 120);
  if (q) {
    const safe = q.replace(/[,*()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (safe) params.set('or', `(subject.ilike.*${safe}*,sender.ilike.*${safe}*)`);
  }
  let rows = await supabaseRequest(config, `/rest/v1/resend_inbound_emails?${params}`);
  const label = url.searchParams.get('label');
  if (label) {
    const key = cleanLabel(label);
    const matches = await supabaseRequest(config, `/rest/v1/mail_bridge_email_labels?select=inbound_email_id&label_key=eq.${encodeURIComponent(key)}&limit=1000`);
    const ids = new Set((matches ?? []).map((row) => row.inbound_email_id));
    rows = (rows ?? []).filter((row) => ids.has(row.id));
  }
  return rows ?? [];
}

async function getMessage(config, id) {
  const [messages, labels, scans, replies] = await Promise.all([
    supabaseRequest(config, `/rest/v1/resend_inbound_emails?select=*&id=eq.${id}&limit=1`),
    supabaseRequest(config, `/rest/v1/mail_bridge_email_labels?select=label_key,score,confidence,source,reasons,is_primary,mail_bridge_labels(display_name,color,folder_key)&inbound_email_id=eq.${id}&order=score.desc`),
    supabaseRequest(config, `/rest/v1/mail_bridge_attachment_scans?select=attachment_id,filename,content_type,size_bytes,status,verdict,provider,sha256,threat_score,reasons,signatures,scanned_at,error&inbound_email_id=eq.${id}&order=created_at.asc`),
    supabaseRequest(config, `/rest/v1/mail_bridge_outbound_messages?select=id,to_addresses,cc_addresses,subject,text_body,html_body,status,provider_message_id,scheduled_at,sent_at,delivered_at,created_at,last_error&id=not.is.null&in_reply_to_inbound_id=eq.${id}&order=created_at.asc`),
  ]);
  if (!messages?.[0]) throw Object.assign(new Error('message not found'), { status: 404 });
  return { message: messages[0], labels: labels ?? [], scans: scans ?? [], replies: replies ?? [] };
}

async function listOutbound(config, view) {
  const statusFilter = view === 'drafts' ? '&status=eq.draft' : view === 'outbox' ? '&status=neq.draft' : '';
  return supabaseRequest(config, `/rest/v1/mail_bridge_outbound_messages?select=id,identity_id,thread_key,in_reply_to_inbound_id,to_addresses,cc_addresses,bcc_addresses,subject,text_body,html_body,status,provider,provider_message_id,scheduled_at,sent_at,delivered_at,opened_at,clicked_at,last_error_code,last_error,created_at,mail_bridge_identities(email,display_name)&order=created_at.desc&limit=200${statusFilter}`);
}

async function getMeta(config) {
  const [folders, labels, identities] = await Promise.all([
    supabaseRequest(config, '/rest/v1/mail_bridge_folders?select=key,display_name,description,color,sort_order&enabled=eq.true&order=sort_order.asc'),
    supabaseRequest(config, '/rest/v1/mail_bridge_labels?select=key,display_name,description,color,folder_key,sort_order&enabled=eq.true&order=sort_order.asc'),
    supabaseRequest(config, '/rest/v1/mail_bridge_identities?select=id,email,display_name,provider,is_default,enabled&enabled=eq.true&order=is_default.desc,created_at.asc'),
  ]);
  return { folders: folders ?? [], labels: labels ?? [], identities: identities ?? [] };
}

async function handleGet(config, url) {
  const view = url.searchParams.get('view') ?? 'inbox';
  if (view === 'inbox') return { messages: await listInbox(config, url), meta: await getMeta(config) };
  if (view === 'message') return getMessage(config, cleanId(url.searchParams.get('id')));
  if (view === 'outbox' || view === 'drafts') return { messages: await listOutbound(config, view), meta: await getMeta(config) };
  if (view === 'meta') return getMeta(config);
  throw Object.assign(new Error('unknown mailbox view'), { status: 400 });
}

async function handlePost(config, body, user) {
  const action = String(body.action ?? '');
  if (action === 'queue_send' || action === 'save_draft') {
    const value = await rpc(config, 'mail_bridge_queue_outbound', {
      p_identity_email: String(body.identity ?? 'hello@wersee.com').toLowerCase(),
      p_to: cleanAddresses(body.to, { allowEmpty: action === 'save_draft' }),
      p_subject: safeText(body.subject ?? '', 998),
      p_text: safeText(body.text ?? null, 2_000_000),
      p_html: safeText(body.html ?? null, 4_000_000),
      p_cc: cleanAddresses(body.cc, { allowEmpty: true }),
      p_bcc: cleanAddresses(body.bcc, { allowEmpty: true }),
      p_reply_to: cleanAddresses(body.replyTo, { allowEmpty: true }),
      p_headers: {},
      p_in_reply_to_inbound_id: body.inReplyToInboundId ? cleanId(body.inReplyToInboundId, 'inReplyToInboundId') : null,
      p_thread_key: body.threadKey ? String(body.threadKey).slice(0, 128) : null,
      p_scheduled_at: body.scheduledAt ? new Date(body.scheduledAt).toISOString() : new Date().toISOString(),
      p_idempotency_key: body.idempotencyKey ? String(body.idempotencyKey).slice(0, 240) : null,
      p_as_draft: action === 'save_draft',
    });
    return { id: normalizeRpcScalar(value), status: action === 'save_draft' ? 'draft' : 'queued' };
  }
  if (action === 'queue_reply' || action === 'save_reply_draft') {
    const value = await rpc(config, 'mail_bridge_queue_reply', {
      p_inbound_id: cleanId(body.inboundId, 'inboundId'),
      p_identity_email: String(body.identity ?? 'hello@wersee.com').toLowerCase(),
      p_text: safeText(body.text ?? '', 2_000_000),
      p_html: safeText(body.html ?? null, 4_000_000),
      p_subject: safeText(body.subject ?? null, 998),
      p_reply_all: Boolean(body.replyAll),
      p_idempotency_key: body.idempotencyKey ? String(body.idempotencyKey).slice(0, 240) : null,
      p_as_draft: action === 'save_reply_draft',
    });
    return { id: normalizeRpcScalar(value), status: action === 'save_reply_draft' ? 'draft' : 'queued' };
  }
  if (action === 'send_draft') {
    const id = cleanId(body.id);
    const rows = await supabaseRequest(config, `/rest/v1/mail_bridge_outbound_messages?select=id,status,to_addresses&id=eq.${id}&limit=1`);
    if (!rows?.[0] || rows[0].status !== 'draft') throw Object.assign(new Error('draft not found'), { status: 404 });
    cleanAddresses(rows[0].to_addresses);
    await supabaseRequest(config, `/rest/v1/mail_bridge_outbound_messages?id=eq.${id}&status=eq.draft`, { method: 'PATCH', body: { status: 'queued', next_attempt_at: new Date().toISOString(), scheduled_at: new Date().toISOString(), updated_at: new Date().toISOString() } });
    await supabaseRequest(config, '/rest/v1/mail_bridge_events', { method: 'POST', body: { event_type: 'outbound.queued', entity_type: 'outbound', entity_id: id, outbound_message_id: id, payload: { source: 'dashboard', actor: user.email } } });
    return { id, status: 'queued' };
  }
  if (action === 'cancel_outbound') {
    const id = cleanId(body.id);
    await supabaseRequest(config, `/rest/v1/mail_bridge_outbound_messages?id=eq.${id}&status=in.(draft,queued,failed)`, { method: 'PATCH', body: { status: 'cancelled', updated_at: new Date().toISOString() } });
    return { id, status: 'cancelled' };
  }
  if (action === 'mark_read') {
    const id = cleanId(body.id);
    await supabaseRequest(config, `/rest/v1/resend_inbound_emails?id=eq.${id}`, { method: 'PATCH', body: { read_at: body.read === false ? null : new Date().toISOString(), updated_at: new Date().toISOString() } });
    return { id, read: body.read !== false };
  }
  if (action === 'move_folder') {
    const id = cleanId(body.id);
    const folder = cleanLabel(body.folder);
    const valid = await supabaseRequest(config, `/rest/v1/mail_bridge_folders?select=key&key=eq.${encodeURIComponent(folder)}&enabled=eq.true&limit=1`);
    if (!valid?.length) throw Object.assign(new Error('folder not found'), { status: 400 });
    await supabaseRequest(config, `/rest/v1/resend_inbound_emails?id=eq.${id}`, { method: 'PATCH', body: { folder_key: folder, updated_at: new Date().toISOString() } });
    return { id, folder };
  }
  if (action === 'apply_label') {
    const id = cleanId(body.id);
    const label = cleanLabel(body.label);
    const score = Math.min(100, Math.max(1, Math.round(Number(body.score ?? 80))));
    const valid = await supabaseRequest(config, `/rest/v1/mail_bridge_labels?select=key&key=eq.${encodeURIComponent(label)}&enabled=eq.true&limit=1`);
    if (!valid?.length) throw Object.assign(new Error('label not found'), { status: 400 });
    await supabaseRequest(config, '/rest/v1/mail_bridge_email_labels?on_conflict=inbound_email_id,label_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { inbound_email_id: id, label_key: label, score, confidence: 1, source: 'dashboard', reasons: [{ signal: 'manual', actor: user.email }], is_primary: Boolean(body.primary) } });
    return { id, label, score };
  }
  if (action === 'queue_ai') {
    const id = cleanId(body.id);
    const type = String(body.jobType ?? 'message_summary');
    if (!['message_summary', 'draft_reply', 'action_items', 'classification'].includes(type)) throw Object.assign(new Error('job type is invalid'), { status: 400 });
    const result = await rpc(config, 'mail_bridge_enqueue_ai_job', { p_job_type: type, p_inbound_id: id, p_outbound_id: null, p_input: {}, p_model: String(body.model ?? 'gpt-5.6') });
    return { id: normalizeRpcScalar(result), status: 'queued' };
  }
  throw Object.assign(new Error('unknown mailbox action'), { status: 400 });
}

export default {
  async fetch(request) {
    if (!['GET', 'POST'].includes(request.method)) return methodNotAllowed('GET, POST');
    try {
      const config = configForMailbox();
      const { user } = await requireMailAdmin(request, config);
      if (request.method === 'GET') return json(await handleGet(config, new URL(request.url)));
      const body = await readJsonBody(request, 4_500_000);
      return json(await handlePost(config, body, user));
    } catch (error) {
      const status = Number(error?.status ?? 500);
      console.error('mail_bridge_mailbox_api_error', { status, message: error instanceof Error ? error.message : String(error) });
      return json({ error: status >= 500 ? 'mailbox_unavailable' : String(error.message ?? 'request_failed') }, status >= 400 && status < 600 ? status : 500);
    }
  },
};
