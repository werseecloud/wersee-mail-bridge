import { loadConfig } from '../lib/config.mjs';
import { json, methodNotAllowed, readJsonBody } from '../lib/http.mjs';
import { requireMailAdmin } from '../lib/user-auth.mjs';
import { supabaseRequest } from '../lib/supabase.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;
const TRIGGERS = new Set(['inbound_received', 'label_applied', 'outbound_status', 'schedule', 'manual']);
const ACTIONS = new Set(['set_priority', 'add_label', 'move_folder', 'mark_read', 'ai_summary', 'ai_draft_reply', 'forward', 'send_template', 'webhook', 'wersee_workflow']);

function configForApi() { return loadConfig({ requireWebhook: false, requireAdmin: false, requireInbox: false, requireDatabase: true, requireResend: false }); }
function id(value) { const result = String(value ?? ''); if (!UUID.test(result)) throw Object.assign(new Error('invalid id'), { status: 400 }); return result; }
function validateAutomation(body) {
  const name = String(body.name ?? '').trim().slice(0, 160);
  const description = String(body.description ?? '').trim().slice(0, 2000);
  const triggerType = String(body.triggerType ?? body.trigger_type ?? 'manual');
  if (!name) throw Object.assign(new Error('name is required'), { status: 400 });
  if (!TRIGGERS.has(triggerType)) throw Object.assign(new Error('trigger type is invalid'), { status: 400 });
  const actions = Array.isArray(body.actions) ? body.actions : [];
  if (!actions.length || actions.length > 25 || actions.some((action) => !action || !ACTIONS.has(String(action.type)))) {
    throw Object.assign(new Error('automation actions are invalid'), { status: 400 });
  }
  return {
    name,
    description,
    trigger_type: triggerType,
    trigger_config: body.triggerConfig ?? body.trigger_config ?? {},
    condition_config: body.conditionConfig ?? body.condition_config ?? {},
    actions,
    priority: Math.min(1000, Math.max(1, Math.round(Number(body.priority ?? 100)))),
    enabled: body.enabled !== false,
    next_run_at: triggerType === 'schedule' ? (body.nextRunAt ?? body.next_run_at ?? new Date().toISOString()) : null,
    updated_at: new Date().toISOString(),
  };
}
async function list(config) {
  const [automations, runs] = await Promise.all([
    supabaseRequest(config, '/rest/v1/mail_bridge_automations?select=*&order=priority.asc,created_at.desc&limit=200'),
    supabaseRequest(config, '/rest/v1/mail_bridge_automation_runs?select=id,automation_id,status,error,created_at,completed_at,output&order=created_at.desc&limit=100'),
  ]);
  return { automations: automations ?? [], runs: runs ?? [] };
}
async function manualRun(config, automationId, user) {
  const rows = await supabaseRequest(config, `/rest/v1/mail_bridge_automations?select=id,enabled&id=eq.${automationId}&limit=1`);
  if (!rows?.[0] || !rows[0].enabled) throw Object.assign(new Error('automation unavailable'), { status: 404 });
  const events = await supabaseRequest(config, '/rest/v1/mail_bridge_events?select=id', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: { event_type: 'automation.manual', entity_type: 'automation', entity_id: automationId, payload: { actor: user.email } },
  });
  const eventId = events?.[0]?.id;
  const runs = await supabaseRequest(config, '/rest/v1/mail_bridge_automation_runs?select=id,status', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: { automation_id: automationId, event_id: eventId, status: 'queued', input: { event_type: 'automation.manual', actor: user.email } },
  });
  return runs?.[0] ?? null;
}

export default {
  async fetch(request) {
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method)) return methodNotAllowed('GET, POST, PATCH, DELETE');
    try {
      const config = configForApi();
      const { user } = await requireMailAdmin(request, config);
      if (request.method === 'GET') return json(await list(config));
      const body = await readJsonBody(request, 512_000);
      if (request.method === 'POST' && body.action === 'run') return json({ run: await manualRun(config, id(body.id), user) });
      if (request.method === 'POST') {
        const value = validateAutomation(body);
        const rows = await supabaseRequest(config, '/rest/v1/mail_bridge_automations?select=*', { method: 'POST', headers: { Prefer: 'return=representation' }, body: { ...value, created_by: user.id } });
        return json({ automation: rows?.[0] }, 201);
      }
      if (request.method === 'PATCH') {
        const automationId = id(body.id);
        const value = validateAutomation(body);
        const rows = await supabaseRequest(config, `/rest/v1/mail_bridge_automations?select=*&id=eq.${automationId}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: value });
        if (!rows?.[0]) throw Object.assign(new Error('automation not found'), { status: 404 });
        return json({ automation: rows[0] });
      }
      const automationId = id(new URL(request.url).searchParams.get('id') ?? body.id);
      await supabaseRequest(config, `/rest/v1/mail_bridge_automations?id=eq.${automationId}`, { method: 'PATCH', body: { enabled: false, updated_at: new Date().toISOString() } });
      return json({ id: automationId, enabled: false });
    } catch (error) {
      const status = Number(error?.status ?? 500);
      console.error('mail_bridge_automations_api_error', { status, message: error instanceof Error ? error.message : String(error) });
      return json({ error: status >= 500 ? 'automation_service_unavailable' : String(error.message ?? 'request_failed') }, status >= 400 && status < 600 ? status : 500);
    }
  },
};
