import { loadConfig } from '../lib/config.mjs';
import { isAdminRequest } from '../lib/admin-auth.mjs';
import { getBridgeStatus } from '../lib/supabase.mjs';
import { json, methodNotAllowed } from '../lib/http.mjs';

export default {
  async fetch(request) {
    if (request.method !== 'GET') return methodNotAllowed('GET');
    let config;
    try {
      config = loadConfig({ requireWebhook: false, requireAdmin: true, requireResend: false, requireDatabase: true });
    } catch {
      return json({ error: 'service_not_configured' }, 503);
    }
    if (!isAdminRequest(request, config)) return json({ error: 'unauthorized' }, 401);
    try {
      return json({ status: await getBridgeStatus(config) });
    } catch (error) {
      console.error('mail_bridge_status_error', {
        message: error instanceof Error ? error.message : String(error),
      });
      return json({ error: 'status_unavailable' }, 503);
    }
  },
};
