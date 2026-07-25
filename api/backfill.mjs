import { loadConfig } from '../lib/config.mjs';
import { deliveryRecipients, routeRecipients } from '../lib/email-address.mjs';
import { forwardReceivedEmail } from '../lib/forward.mjs';
import { isAdminRequest } from '../lib/admin-auth.mjs';
import { BodyTooLargeError, json, methodNotAllowed, readJsonBody } from '../lib/http.mjs';
import { getReceivedEmail, listReceivedEmails } from '../lib/resend-api.mjs';
import { validOpaqueId } from '../lib/validation.mjs';

export default {
  async fetch(request) {
    if (request.method !== 'POST') return methodNotAllowed('POST');

    if ((process.env.BRIDGE_MODE ?? 'control_plane').toLowerCase() !== 'cutover') {
      return json({ error: 'endpoint_disabled', mode: 'control_plane', note: 'Supabase owns production inbound routing.' }, 410);
    }

    let config;
    try {
      config = loadConfig({ requireWebhook: false, requireAdmin: true, requireResend: true, requireDatabase: true });
    } catch (error) {
      console.error('mail_bridge_configuration_error', { message: error.message });
      return json({ error: 'service_not_configured' }, 503);
    }
    if (!isAdminRequest(request, config)) return json({ error: 'unauthorized' }, 401);

    let input;
    try {
      input = await readJsonBody(request);
    } catch (error) {
      if (error instanceof BodyTooLargeError) return json({ error: 'payload_too_large' }, 413);
      return json({ error: 'invalid_request', message: error.message }, 400);
    }

    const after = typeof input.after === 'string' && input.after ? input.after : undefined;
    const before = typeof input.before === 'string' && input.before ? input.before : undefined;
    if (after && before) return json({ error: 'invalid_pagination', message: 'Use after or before, not both.' }, 400);
    if ((after && !validOpaqueId(after)) || (before && !validOpaqueId(before))) {
      return json({ error: 'invalid_pagination_cursor' }, 400);
    }

    const limit = Math.min(Math.max(Number.parseInt(input.limit ?? '20', 10) || 20, 1), config.backfillMaxBatch);
    const execute = input.execute === true;
    if (execute && input.confirm !== 'FORWARD_TO_STRATO') {
      return json({ error: 'confirmation_required', expected: 'FORWARD_TO_STRATO' }, 409);
    }
    if (execute && (!config.enabled || config.dryRun)) {
      return json({
        error: 'bridge_not_enabled',
        note: 'Set BRIDGE_ENABLED=true and BRIDGE_DRY_RUN=false only after the MX cutover is verified.',
      }, 409);
    }

    let page;
    try {
      page = await listReceivedEmails(config, { limit, after, before });
    } catch (error) {
      console.error('mail_bridge_backfill_list_error', {
        status: error?.status,
        message: error instanceof Error ? error.message : String(error),
      });
      return json({ error: 'resend_inbox_unavailable' }, 503, { 'Retry-After': '30' });
    }
    const emails = Array.isArray(page?.data) ? page.data : [];
    const candidates = [];
    const inspectionFailures = [];

    for (const listedEmail of emails) {
      const listedId = String(listedEmail?.id ?? '');
      if (!validOpaqueId(listedId)) {
        inspectionFailures.push({ id: null, error: 'invalid_resend_email_id' });
        continue;
      }
      try {
        // A forwarded message can preserve its original visible To header. The
        // full Receiving record exposes `received_for`, which is the safer source
        // for deciding whether an old message belongs to a configured backfill route.
        const email = await getReceivedEmail(config, listedId);
        const routed = routeRecipients(deliveryRecipients(email), config.backfillRoutes);
        if (routed.destinations.length === 0) continue;
        candidates.push({
          id: email.id,
          from: email.from,
          to: email.to,
          received_for: email.received_for ?? [],
          subject: email.subject,
          received_at: email.created_at,
          source_recipients: routed.sourceRecipients,
          destinations: routed.destinations,
        });
      } catch (error) {
        console.error('mail_bridge_backfill_inspection_error', {
          email_id: listedId,
          status: error?.status,
          message: error instanceof Error ? error.message : String(error),
        });
        inspectionFailures.push({
          id: listedId,
          error: error?.status === 404 ? 'message_not_found' : 'message_inspection_failed',
        });
      }
    }

    const lastListedId = String(emails.at(-1)?.id ?? '');
    const nextAfter = page?.has_more && validOpaqueId(lastListedId) ? lastListedId : null;
    if (!execute) {
      return json({
        dry_run: true,
        count: candidates.length,
        candidates,
        inspection_failures: inspectionFailures,
        has_more: Boolean(page?.has_more),
        next_after: nextAfter,
      });
    }

    const results = [];
    for (const candidate of candidates) {
      try {
        const result = await forwardReceivedEmail({
          config,
          emailId: candidate.id,
          svixId: `backfill:${candidate.id}`,
          sourceRecipients: candidate.source_recipients,
          destinations: candidate.destinations,
          trigger: 'backfill',
        });
        results.push({ id: candidate.id, ...result });
      } catch (error) {
        results.push({ id: candidate.id, status: 'failed', error: error instanceof Error ? error.message : String(error) });
      }
    }

    return json({
      dry_run: false,
      processed: results.length,
      results,
      inspection_failures: inspectionFailures,
      has_more: Boolean(page?.has_more),
      next_after: nextAfter,
    });
  },
};
