export async function supabaseRequest(config, path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(new URL(path, `${config.supabaseUrl.replace(/\/$/, '')}/`), {
    method,
    headers: {
      apikey: config.supabaseServiceRoleKey,
      Authorization: `Bearer ${config.supabaseServiceRoleKey}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const error = new Error(data?.message ?? data?.hint ?? `Supabase request failed with status ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function rpc(config, functionName, args) {
  return supabaseRequest(config, `/rest/v1/rpc/${functionName}`, { method: 'POST', body: args });
}
function scalar(value) { return Array.isArray(value) && value.length === 1 && typeof value[0] === 'object' ? Object.values(value[0])[0] : value; }
function counts(rows, key) { return rows.reduce((result, row) => { const value = String(row[key] ?? 'unknown'); result[value] = (result[value] ?? 0) + 1; return result; }, {}); }

export async function claimJob(config, input) { return scalar(await rpc(config, 'mail_bridge_claim', { p_resend_email_id: input.emailId, p_svix_id: input.svixId ?? null, p_source_recipients: input.sourceRecipients, p_destinations: input.destinations, p_trigger: input.trigger })); }
export function markForwarded(config, input) { return rpc(config, 'mail_bridge_mark_forwarded', { p_resend_email_id: input.emailId, p_forwarded_email_id: input.forwardedEmailId, p_delivery_mode: input.deliveryMode }); }
export function markFailed(config, input) { return rpc(config, 'mail_bridge_mark_failed', { p_resend_email_id: input.emailId, p_error: String(input.error ?? 'Forwarding failed').replace(/[\r\n\0]/g, ' ').slice(0, 1000) }); }
export function markSkipped(config, input) { return rpc(config, 'mail_bridge_mark_skipped', { p_resend_email_id: input.emailId, p_reason: String(input.reason ?? 'Skipped').replace(/[\r\n\0]/g, ' ').slice(0, 1000) }); }

async function liveStatus(config) {
  const [jobs, inbox, health, destinations] = await Promise.all([
    supabaseRequest(config, '/rest/v1/mail_bridge_delivery_jobs?select=status,attempt_count,last_error,last_error_code,updated_at,completed_at&order=updated_at.desc&limit=2000'),
    supabaseRequest(config, '/rest/v1/resend_inbound_emails?select=routing_status,category,priority,quarantined,read_at,received_at&order=received_at.desc&limit=2000'),
    supabaseRequest(config, '/rest/v1/mail_bridge_health_events?select=severity,event_code,message,created_at,resolved&resolved=eq.false&order=created_at.desc&limit=100'),
    supabaseRequest(config, '/rest/v1/mail_bridge_destinations?select=key,delivery_type,enabled,is_default,address,priority&order=priority.asc'),
  ]);
  return {
    backend: 'supabase_live',
    deliveries: { counts: counts(jobs, 'status'), recent_failures: jobs.filter((row) => ['retry', 'dead'].includes(row.status)).slice(0, 10) },
    inbox: { total: inbox.length, unread: inbox.filter((row) => !row.read_at).length, quarantined: inbox.filter((row) => row.quarantined).length, routing: counts(inbox, 'routing_status'), categories: counts(inbox, 'category') },
    health: { open: health.length, critical: health.filter((row) => row.severity === 'critical').length, events: health.slice(0, 20) },
    destinations,
  };
}

export async function getBridgeStatus(config) {
  try { return await liveStatus(config); }
  catch (error) {
    if (![400, 404].includes(error?.status)) throw error;
    return { backend: 'legacy_cutover', ...(scalar(await rpc(config, 'mail_bridge_status', {})) ?? {}) };
  }
}
