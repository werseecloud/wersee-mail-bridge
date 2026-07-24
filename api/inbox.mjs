import { isInboxRequest } from '../lib/admin-auth.mjs';
import { loadConfig } from '../lib/config.mjs';
import { isInboxEmailAllowed } from '../lib/email-address.mjs';
import { html, methodNotAllowed } from '../lib/http.mjs';
import { renderInboxError, renderInboxList, renderInboxMessage } from '../lib/inbox-view.mjs';
import { getMailSecuritySummaries, getMailSecuritySummary } from '../lib/mail-security.mjs';
import { getReceivedEmail, listReceivedAttachments, listReceivedEmails } from '../lib/resend-api.mjs';
import { validOpaqueId } from '../lib/validation.mjs';

function unauthorized() {
  return html(
    '<!doctype html><html lang="nl"><meta charset="utf-8"><title>Authenticatie vereist</title><body><h1>Authenticatie vereist</h1></body></html>',
    401,
    { 'WWW-Authenticate': 'Basic realm="Wersee Resend Inbox", charset="UTF-8"' },
  );
}

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');

    let config;
    try {
      config = loadConfig({
        requireWebhook: false,
        requireAdmin: false,
        requireInbox: true,
        requireDatabase: true,
        requireResend: true,
      });
    } catch (error) {
      console.error('mail_bridge_inbox_configuration_error', { message: error.message });
      return html(renderInboxError('Niet geconfigureerd', 'De privé-inbox is nog niet volledig geconfigureerd.'), 503);
    }
    if (!isInboxRequest(request, config)) return unauthorized();
    if (request.method === 'HEAD') return html('', 200);

    const url = new URL(request.url);
    const emailId = url.searchParams.get('id');
    try {
      if (emailId) {
        if (!validOpaqueId(emailId)) return html(renderInboxError('Ongeldig bericht', 'Het bericht-ID is ongeldig.'), 400);
        const email = await getReceivedEmail(config, emailId);
        if (!isInboxEmailAllowed(email, config.inboxAllowedRecipientDomains)) {
          return html(renderInboxError('Bericht niet gevonden', 'Het bericht is niet beschikbaar in deze privé-inbox.'), 404);
        }
        const [attachments, security] = await Promise.all([
          listReceivedAttachments(config, emailId),
          getMailSecuritySummary(config, emailId),
        ]);
        return html(renderInboxMessage({ email, attachments, security, maxBodyCharacters: config.inboxMaxBodyCharacters }));
      }

      const parsedLimit = Number.parseInt(url.searchParams.get('limit') ?? '25', 10);
      const limit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 25, 1), 100);
      const after = url.searchParams.get('after') || undefined;
      if (after && !validOpaqueId(after)) return html(renderInboxError('Ongeldige pagina', 'De paginacursor is ongeldig.'), 400);

      const page = await listReceivedEmails(config, { limit, after });
      const unfiltered = Array.isArray(page?.data) ? page.data : Array.isArray(page) ? page : [];
      const emails = unfiltered.filter((email) => isInboxEmailAllowed(email, config.inboxAllowedRecipientDomains));
      const nextAfter = page?.has_more && unfiltered.length ? unfiltered.at(-1).id : null;
      const securitySummaries = await getMailSecuritySummaries(config, emails.map((email) => email.id));
      return html(renderInboxList({
        emails,
        securitySummaries,
        filteredOut: unfiltered.length - emails.length,
        hasMore: Boolean(page?.has_more),
        nextAfter,
        limit,
      }));
    } catch (error) {
      console.error('mail_bridge_inbox_error', {
        email_id: emailId || undefined,
        status: error?.status,
        message: error instanceof Error ? error.message : String(error),
      });
      const status = error?.status === 404 ? 404 : 502;
      const message = status === 404 ? 'Het bericht bestaat niet meer in Resend.' : 'De Resend-inbox kon niet worden opgehaald.';
      return html(renderInboxError(status === 404 ? 'Bericht niet gevonden' : 'Inboxfout', message), status);
    }
  },
};
