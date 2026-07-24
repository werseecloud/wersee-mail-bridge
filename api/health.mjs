import { loadConfig, publicConfigSummary } from '../lib/config.mjs';
import { assertSafeDestinationMx } from '../lib/dns-safety.mjs';
import { json, methodNotAllowed } from '../lib/http.mjs';
import { getBridgeStatus } from '../lib/supabase.mjs';

export function healthReady(summary, dns, database) {
  if (summary.mode === 'control_plane') {
    return database.safe && summary.resend_api_configured && summary.supabase_configured && summary.admin_token_configured && summary.inbox_auth_configured;
  }
  return summary.enabled && !summary.dry_run && summary.dns_preflight && dns.safe && database.safe && summary.resend_api_configured && summary.supabase_configured && summary.resend_webhook_secret_configured && summary.admin_token_configured && summary.inbox_auth_configured;
}

export default {
  async fetch(request) {
    if (request.method !== 'GET') return methodNotAllowed('GET');
    let config;
    try { config = loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }); }
    catch (error) { console.error('mail_bridge_health_configuration_error', { message: error instanceof Error ? error.message : String(error) }); return json({ ok: false, error: 'invalid_configuration' }, 503); }

    let dns = { safe: true, checks: [], skipped: config.mode === 'control_plane' };
    if (config.mode === 'cutover') {
      const destinations = [...new Set([...config.routes.values(), ...config.backfillRoutes.values()])];
      try { dns = { safe: true, checks: await assertSafeDestinationMx(destinations, config), skipped: false }; }
      catch (error) { dns = { safe: false, error: error.message, skipped: false }; }
    }

    let database = { safe: false, configured: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey) };
    if (database.configured) {
      try { database = { safe: true, configured: true, status: await getBridgeStatus(config) }; }
      catch (error) { console.error('mail_bridge_health_database_error', { message: error instanceof Error ? error.message : String(error) }); database = { safe: false, configured: true, error: 'database_unavailable' }; }
    }
    const summary = publicConfigSummary(config);
    const ok = healthReady(summary, dns, database);
    return json({ ok, service: 'wersee-mail-bridge', version: '1.1.0', mode: config.mode, configuration: summary, destination_mx: dns, database }, ok ? 200 : 503);
  },
};
