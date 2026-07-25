import { isInboxRequest } from '../lib/admin-auth.mjs';
import { loadConfig } from '../lib/config.mjs';
import { isInboxEmailAllowed } from '../lib/email-address.mjs';
import { contentDisposition, safeFilename, safeMediaType } from '../lib/html.mjs';
import { attachmentDownloadDecision, getMailSecuritySummary } from '../lib/mail-security.mjs';
import { json, methodNotAllowed, securityHeaders } from '../lib/http.mjs';
import { getReceivedAttachment, getReceivedEmail, openDownloadStream } from '../lib/resend-api.mjs';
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

    const url = new URL(request.url);
    const emailId = url.searchParams.get('email_id');
    const attachmentId = url.searchParams.get('attachment_id');
    if (!validOpaqueId(emailId) || !validOpaqueId(attachmentId)) return json({ error: 'invalid_identifier' }, 400);

    try {
      const email = await getReceivedEmail(config, emailId);
      if (!isInboxEmailAllowed(email, config.inboxAllowedRecipientDomains)) {
        return json({ error: 'attachment_not_found' }, 404);
      }
      const security = await getMailSecuritySummary(config, emailId);
      const decision = attachmentDownloadDecision(security, attachmentId, { requireClean: config.requireCleanAttachmentScan });
      if (!decision.allowed) return json({ error: 'attachment_quarantined', reason: decision.reason }, 423);
      const attachment = await getReceivedAttachment(config, emailId, attachmentId);
      if (!attachment?.download_url) return json({ error: 'attachment_not_found' }, 404);

      const filename = safeFilename(attachment.filename, 'attachment');
      const baseHeaders = {
        'Content-Type': safeMediaType(attachment.content_type),
        'Content-Disposition': contentDisposition(filename),
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'X-Download-Options': 'noopen',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      };
      if (request.method === 'HEAD') {
        const declaredSize = Number(attachment.size ?? 0);
        if (Number.isFinite(declaredSize) && declaredSize > config.maxAttachmentBytes) {
          return json({ error: 'attachment_too_large' }, 413);
        }
        return new Response(null, {
          status: 200,
          headers: securityHeaders({
            ...baseHeaders,
            ...(Number.isSafeInteger(declaredSize) && declaredSize >= 0 ? { 'Content-Length': String(declaredSize) } : {}),
          }),
        });
      }

      const downloaded = await openDownloadStream(
        attachment.download_url,
        config.maxAttachmentBytes,
        config.allowedDownloadHostSuffixes,
        { signal: request.signal },
      );
      return new Response(downloaded.body, {
        status: 200,
        headers: securityHeaders({
          ...baseHeaders,
          'Content-Type': safeMediaType(attachment.content_type || downloaded.contentType),
        }),
      });
    } catch (error) {
      console.error('mail_bridge_attachment_error', {
        email_id: emailId,
        attachment_id: attachmentId,
        message: error instanceof Error ? error.message : String(error),
      });
      const status = error?.status === 404 ? 404 : 502;
      return json({ error: status === 404 ? 'attachment_not_found' : 'attachment_unavailable' }, status);
    }
  },
};
