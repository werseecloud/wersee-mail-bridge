import { loadConfig } from '../lib/config.mjs';
import { json, methodNotAllowed, readJsonBody } from '../lib/http.mjs';
import { requireMailAdmin } from '../lib/user-auth.mjs';
import { supabaseRequest } from '../lib/supabase.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;
const EMAIL = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const FREQUENCIES = new Set(['daily', 'weekdays', 'weekly']);
function configForApi() { return loadConfig({ requireWebhook: false, requireAdmin: false, requireInbox: false, requireDatabase: true, requireResend: false }); }
function id(value) { const result = String(value ?? ''); if (!UUID.test(result)) throw Object.assign(new Error('invalid id'), { status: 400 }); return result; }
function validate(body) {
  const recipient = String(body.recipient ?? '').trim().toLowerCase();
  const frequency = String(body.frequency ?? 'daily');
  const time = String(body.localTime ?? body.local_time ?? '08:00');
  const timezone = String(body.timezone ?? 'Europe/Amsterdam').trim().slice(0, 80);
  if (!EMAIL.test(recipient)) throw Object.assign(new Error('recipient is invalid'), { status: 400 });
  if (!FREQUENCIES.has(frequency)) throw Object.assign(new Error('frequency is invalid'), { status: 400 });
  if (!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) throw Object.assign(new Error('local time is invalid'), { status: 400 });
  return {
    recipient,
    frequency,
    timezone,
    local_time: time,
    weekday: Math.min(6, Math.max(0, Math.round(Number(body.weekday ?? 1)))),
    include_folders: Array.isArray(body.includeFolders) ? body.includeFolders.map(String).slice(0, 20) : [],
    include_labels: Array.isArray(body.includeLabels) ? body.includeLabels.map(String).slice(0, 30) : [],
    include_unread: body.includeUnread !== false,
    include_quarantine: body.includeQuarantine !== false,
    include_delivery_failures: body.includeDeliveryFailures !== false,
    ai_enabled: body.aiEnabled !== false,
    enabled: body.enabled !== false,
    next_run_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}
async function list(config) {
  const [subscriptions, runs] = await Promise.all([
    supabaseRequest(config, '/rest/v1/mail_bridge_summary_subscriptions?select=*&order=created_at.desc'),
    supabaseRequest(config, '/rest/v1/mail_bridge_summary_runs?select=id,subscription_id,status,period_start,period_end,subject,provider_message_id,error,sent_at,created_at&order=created_at.desc&limit=100'),
  ]);
  return { subscriptions: subscriptions ?? [], runs: runs ?? [] };
}
async function trigger(config, subscriptionId) {
  const subscriptions = await supabaseRequest(config, `/rest/v1/mail_bridge_summary_subscriptions?select=*&id=eq.${subscriptionId}&limit=1`);
  const subscription = subscriptions?.[0];
  if (!subscription) throw Object.assign(new Error('subscription not found'), { status: 404 });
  const end = new Date();
  const start = new Date(end.getTime() - (subscription.frequency === 'weekly' ? 7 : 1) * 86_400_000);
  const rows = await supabaseRequest(config, '/rest/v1/mail_bridge_summary_runs?select=*', {
    method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' },
    body: { subscription_id: subscriptionId, period_start: start.toISOString(), period_end: end.toISOString(), status: 'queued' },
  });
  return rows?.[0] ?? null;
}

export default {
  async fetch(request) {
    if (!['GET', 'POST', 'PATCH'].includes(request.method)) return methodNotAllowed('GET, POST, PATCH');
    try {
      const config = configForApi();
      const { user } = await requireMailAdmin(request, config);
      if (request.method === 'GET') return json(await list(config));
      const body = await readJsonBody(request, 256_000);
      if (body.action === 'trigger') return json({ run: await trigger(config, id(body.id)) });
      const value = validate(body);
      if (request.method === 'POST') {
        const rows = await supabaseRequest(config, '/rest/v1/mail_bridge_summary_subscriptions?select=*', { method: 'POST', headers: { Prefer: 'return=representation' }, body: { ...value, created_by: user.id } });
        return json({ subscription: rows?.[0] }, 201);
      }
      const subscriptionId = id(body.id);
      const rows = await supabaseRequest(config, `/rest/v1/mail_bridge_summary_subscriptions?select=*&id=eq.${subscriptionId}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: value });
      if (!rows?.[0]) throw Object.assign(new Error('subscription not found'), { status: 404 });
      return json({ subscription: rows[0] });
    } catch (error) {
      const status = Number(error?.status ?? 500);
      console.error('mail_bridge_summaries_api_error', { status, message: error instanceof Error ? error.message : String(error) });
      return json({ error: status >= 500 ? 'summary_service_unavailable' : String(error.message ?? 'request_failed') }, status >= 400 && status < 600 ? status : 500);
    }
  },
};
