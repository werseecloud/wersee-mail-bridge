import { isInboxRequest } from '../lib/admin-auth.mjs';
import { loadConfig } from '../lib/config.mjs';
import { isInboxEmailAllowed } from '../lib/email-address.mjs';
import { contentDisposition } from '../lib/html.mjs';
import { getMailSecuritySummary, rawMessageDownloadDecision } from '../lib/mail-security.mjs';
import { json, methodNotAllowed, securityHeaders } from '../lib/http.mjs';
import { getReceivedEmail, openDownloadStream } from '../lib/resend-api.mjs';
import { validOpaqueId } from '../lib/validation.mjs';

function unauthorized() {
  return json({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Basic realm="Wersee Resend Inbox", charset="UTF-8"' });
}

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');

    let config;
    try {
      config = loadConfig({ requireWebhook: false, requireInbox: true, requireDatabase: true, requireResend: true });
    } catch {
      return json({ error: 'service_not_configured' }, 503);
    }
    if (!isInboxRequest(request, config)) return unauthorized();

    const emailId = new URL(request.url).searchParams.get('email_id');
    if (!validOpaqueId(emailId)) return json({ error: 'invalid_identifier' }, 400);

    try {
      const email = await getReceivedEmail(config, emailId);
      if (!isInboxEmailAllowed(email, config.inboxAllowedRecipientDomains)) {
        return json({ error: 'raw_email_not_found' }, 404);
      }
      const security = await getMailSecuritySummary(config, emailId);
      const decision = rawMessageDownloadDecision(security, { requireClean: config.requireCleanAttachmentScan });
      if (!decision.allowed) return json({ error: 'raw_email_quarantined', reason: decision.reason }, 423);
      if (!email.raw?.download_url) return json({ error: 'raw_email_not_found' }, 404);
      const baseHeaders = {
        'Content-Type': 'message/rfc822',
        'Content-Disposition': contentDisposition(`resend-${emailId}.eml`),
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'X-Download-Options': 'noopen',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      };
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: securityHeaders(baseHeaders) });
      }
      const downloaded = await openDownloadStream(
        email.raw.download_url,
        config.maxRawEmailBytes,
        config.allowedDownloadHostSuffixes,
        { signal: request.signal },
      );
      return new Response(downloaded.body, {
        status: 200,
        headers: securityHeaders({
          ...baseHeaders,
        }),
      });
    } catch (error) {
      console.error('mail_bridge_raw_email_error', {
        email_id: emailId,
        message: error instanceof Error ? error.message : String(error),
      });
      const status = error?.status === 404 ? 404 : 502;
      return json({ error: status === 404 ? 'raw_email_not_found' : 'raw_email_unavailable' }, status);
    }
  },
};
