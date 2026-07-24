import { loadConfig } from '../lib/config.mjs';
import { verifySvixSignature } from '../lib/crypto.mjs';
import { routeRecipients } from '../lib/email-address.mjs';
import { forwardReceivedEmail } from '../lib/forward.mjs';
import { BodyTooLargeError, json, methodNotAllowed, readTextBody } from '../lib/http.mjs';
import { ResendApiError } from '../lib/resend-api.mjs';
import { validOpaqueId } from '../lib/validation.mjs';

export function isRetriableForwardError(error) {
  if (!(error instanceof ResendApiError)) return true;
  return error.transient || [401, 403, 404].includes(error.status);
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') return methodNotAllowed('POST');

    if ((process.env.BRIDGE_MODE ?? 'control_plane').toLowerCase() !== 'cutover') {
      return json({ error: 'endpoint_disabled', mode: 'control_plane', note: 'Supabase owns production inbound routing.' }, 410);
    }

    let config;
    try {
      config = loadConfig({ requireWebhook: true, requireResend: true, requireDatabase: true });
    } catch (error) {
      console.error('mail_bridge_configuration_error', { message: error.message });
      return json({ error: 'service_not_configured' }, 503);
    }

    let body;
    try {
      body = await readTextBody(request, config.maxWebhookBytes);
    } catch (error) {
      if (error instanceof BodyTooLargeError) return json({ error: 'payload_too_large' }, 413);
      console.error('mail_bridge_webhook_body_error', { message: error instanceof Error ? error.message : String(error) });
      return json({ error: 'invalid_request_body' }, 400);
    }

    let signature;
    try {
      signature = verifySvixSignature({
        body,
        headers: request.headers,
        secret: config.resendWebhookSecret,
        toleranceSeconds: config.webhookToleranceSeconds,
      });
    } catch (error) {
      console.warn('mail_bridge_invalid_webhook', { message: error.message });
      return json({ error: 'invalid_signature' }, 401);
    }

    let event;
    try {
      event = JSON.parse(body);
    } catch {
      return json({ error: 'invalid_json' }, 400);
    }

    if (event?.type !== 'email.received') return json({ status: 'ignored_event' });
    const emailId = String(event?.data?.email_id ?? '');
    if (!emailId) return json({ error: 'missing_email_id' }, 400);
    if (!validOpaqueId(emailId)) return json({ error: 'invalid_email_id' }, 400);

    const routed = routeRecipients(event?.data?.to, config.routes);
    if (routed.destinations.length === 0) {
      return json({ status: 'ignored_unmapped_recipient', email_id: emailId });
    }

    try {
      const result = await forwardReceivedEmail({
        config,
        emailId,
        svixId: signature.id,
        sourceRecipients: routed.sourceRecipients,
        destinations: routed.destinations,
        trigger: 'webhook',
      });
      if (result.status === 'busy') {
        return json({ ...result, error: 'job_is_still_processing' }, 503, { 'Retry-After': '30' });
      }
      return json(result);
    } catch (error) {
      const transient = isRetriableForwardError(error);
      console.error('mail_bridge_forward_error', {
        email_id: emailId,
        status: error?.status,
        transient,
        message: error instanceof Error ? error.message : String(error),
      });
      return json(
        { error: transient ? 'temporary_forwarding_failure' : 'permanent_forwarding_failure', email_id: emailId },
        transient ? 503 : 200,
        transient ? { 'Retry-After': '30' } : {},
      );
    }
  },
};
