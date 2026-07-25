import { loadConfig } from '../lib/config.mjs';
import { json, methodNotAllowed } from '../lib/http.mjs';

export default {
  async fetch(request) {
    if (request.method !== 'GET') return methodNotAllowed('GET');
    try {
      const config = loadConfig({ requireWebhook: false, requireAdmin: false, requireInbox: false, requireDatabase: true, requireResend: false });
      if (!config.supabasePublishableKey) return json({ error: 'publishable_key_not_configured' }, 503);
      return json({
        supabaseUrl: config.supabaseUrl,
        supabasePublishableKey: config.supabasePublishableKey,
        realtime: true,
        features: {
          sending: true,
          replies: true,
          drafts: true,
          automations: true,
          summaries: true,
          ai: true,
          attachments: true,
        },
      });
    } catch (error) {
      console.error('mail_bridge_runtime_config_error', error instanceof Error ? error.message : String(error));
      return json({ error: 'service_not_configured' }, 503);
    }
  },
};
