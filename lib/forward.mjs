import { assertSafeDestinationMx } from './dns-safety.mjs';
import {
  chooseReplyTo,
  deliveryRecipients,
  extractEmailAddress,
  makeVisibleFrom,
  sanitizeHeaderValue,
  safeThreadMessageId,
} from './email-address.mjs';
import { safeFilename } from './html.mjs';
import { stableHash } from './crypto.mjs';
import {
  ResendApiError,
  downloadToBase64,
  getReceivedEmail,
  listReceivedAttachments,
  sendEmail,
} from './resend-api.mjs';
import { claimJob, markFailed, markForwarded, markSkipped } from './supabase.mjs';

function emailHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return undefined;
  return headers[name] ?? headers[name.toLowerCase()] ?? headers[name.toUpperCase()];
}

function originalSenderHeader(email) {
  return emailHeader(email.headers, 'from') ?? email.from ?? 'Original sender';
}

function buildHeaders(email, emailId) {
  const originalMessageId = sanitizeHeaderValue(email.message_id, 500);
  const threadMessageId = safeThreadMessageId(email.message_id);
  const headers = {
    'X-Wersee-Mail-Bridge': 'v1',
    'X-Wersee-Resend-Email-ID': sanitizeHeaderValue(emailId, 100),
  };
  if (originalMessageId) {
    headers['X-Wersee-Original-Message-ID'] = originalMessageId;
  }
  if (threadMessageId) {
    headers['In-Reply-To'] = threadMessageId;
    headers.References = threadMessageId;
  }
  return headers;
}

function safeSubject(config, subject) {
  const prefix = sanitizeHeaderValue(config.subjectPrefix, 90);
  const base = sanitizeHeaderValue(subject || '(geen onderwerp)', 900);
  return `${prefix}${base}`.slice(0, 998);
}

export function isBridgeLoop(email, bridgeSender) {
  const marker = emailHeader(email.headers, 'x-wersee-mail-bridge');
  if (String(marker ?? '').toLowerCase() !== 'v1') return false;
  const bridgeAddress = extractEmailAddress(bridgeSender);
  const receivedFrom = extractEmailAddress(email?.from) ?? extractEmailAddress(emailHeader(email?.headers, 'from'));
  return Boolean(bridgeAddress && receivedFrom === bridgeAddress);
}

async function buildAttachments(config, metadata) {
  if (metadata.length > config.maxAttachments) {
    throw new Error(`Attachment count ${metadata.length} is above the configured forwarding limit`);
  }
  const totalDeclared = metadata.reduce((sum, item) => sum + Math.max(0, Number(item.size ?? 0)), 0);
  if (totalDeclared > config.maxAttachmentBytes) {
    throw new Error(`Attachments total ${totalDeclared} bytes, above the configured forwarding limit`);
  }

  const attachments = [];
  let downloadedBytes = 0;
  for (const item of metadata) {
    if (!item.download_url) continue;
    const remaining = config.maxAttachmentBytes - downloadedBytes;
    if (remaining <= 0) throw new Error('Attachment forwarding limit is exhausted');
    const downloaded = await downloadToBase64(item.download_url, remaining, config.allowedDownloadHostSuffixes);
    downloadedBytes += downloaded.byteLength;
    const contentId = String(item.content_id ?? '')
      .replace(/[\r\n\0<>]/g, '')
      .slice(0, 127);
    attachments.push({
      filename: safeFilename(item.filename, 'attachment'),
      content: downloaded.content,
      ...(contentId ? { content_id: contentId } : {}),
    });
  }
  return attachments;
}

function assertOutboundPayloadSize(config, payload) {
  const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
  if (bytes > config.maxOutboundPayloadBytes) {
    throw new Error(`Outbound email payload ${bytes} bytes is above the configured provider-safe limit`);
  }
}

async function sendInline(config, email, emailId, destinations) {
  const attachmentMetadata = await listReceivedAttachments(config, emailId);
  const attachments = await buildAttachments(config, attachmentMetadata);
  const replyTo = chooseReplyTo(email, config.forwardFrom);
  const payload = {
    from: makeVisibleFrom(originalSenderHeader(email), config.forwardFrom),
    to: destinations,
    subject: safeSubject(config, email.subject),
    ...(email.html ? { html: email.html } : {}),
    ...(email.text ? { text: email.text } : {}),
    ...(!email.html && !email.text ? { text: 'Dit ontvangen bericht bevatte geen leesbare tekstinhoud.' } : {}),
    ...(replyTo ? { reply_to: replyTo } : {}),
    ...(attachments.length ? { attachments } : {}),
    headers: buildHeaders(email, emailId),
    tags: [
      { name: 'source', value: 'mail_bridge' },
      { name: 'mode', value: 'inline' },
    ],
  };
  assertOutboundPayloadSize(config, payload);
  return sendEmail(config, payload, `mailbridge/${emailId}/${stableHash(destinations.join(','))}/inline`);
}

async function sendAsEml(config, email, emailId, destinations) {
  if (!email.raw?.download_url) throw new Error('Raw email is unavailable for EML fallback');
  const rawDownload = await downloadToBase64(
    email.raw.download_url,
    config.maxRawEmailBytes,
    config.allowedDownloadHostSuffixes,
  );
  const replyTo = chooseReplyTo(email, config.forwardFrom);
  const payload = {
    from: makeVisibleFrom(originalSenderHeader(email), config.forwardFrom),
    to: destinations,
    subject: safeSubject(config, `Fwd: ${email.subject || '(geen onderwerp)'}`),
    text: 'Het oorspronkelijke bericht is als .eml-bestand bijgevoegd zodat inhoud en bijlagen intact blijven.',
    ...(replyTo ? { reply_to: replyTo } : {}),
    attachments: [{ filename: 'forwarded_message.eml', content: rawDownload.content }],
    headers: buildHeaders(email, emailId),
    tags: [
      { name: 'source', value: 'mail_bridge' },
      { name: 'mode', value: 'eml' },
    ],
  };
  assertOutboundPayloadSize(config, payload);
  return sendEmail(config, payload, `mailbridge/${emailId}/${stableHash(destinations.join(','))}/eml`);
}

export async function forwardReceivedEmail({ config, emailId, svixId, sourceRecipients, destinations, trigger }) {
  if (!config.enabled) return { status: 'disabled' };
  if (config.dryRun) return { status: 'dry_run', email_id: emailId, destinations };

  await assertSafeDestinationMx(destinations, config);
  const claim = await claimJob(config, { emailId, svixId, sourceRecipients, destinations, trigger });
  if (claim === 'duplicate' || claim === 'duplicate_event') return { status: claim, email_id: emailId };
  if (claim === 'busy') return { status: 'busy', email_id: emailId };
  if (claim !== 'claimed') throw new Error(`Unexpected job claim result: ${String(claim)}`);

  try {
    const email = await getReceivedEmail(config, emailId);
    if (isBridgeLoop(email, config.forwardFrom)) {
      await markSkipped(config, { emailId, reason: 'Loop marker detected' });
      return { status: 'skipped_loop', email_id: emailId };
    }

    // The signed webhook envelope is authoritative for live delivery. Forwarding
    // providers can preserve the original visible To header, so retrieved headers
    // can legitimately differ. Backfill has no signed envelope and stays strict.
    if (trigger === 'backfill') {
      const actualRecipients = deliveryRecipients(email);
      if (!sourceRecipients.some((recipient) => actualRecipients.includes(recipient))) {
        await markSkipped(config, { emailId, reason: 'Retrieved email recipients do not match the backfill listing' });
        return { status: 'skipped_recipient_mismatch', email_id: emailId };
      }
    }

    let result;
    let deliveryMode = 'inline';
    try {
      result = await sendInline(config, email, emailId, destinations);
    } catch (error) {
      const shouldFallback = error instanceof ResendApiError
        ? !error.transient && [400, 422].includes(error.status) && Boolean(email.raw?.download_url)
        : Boolean(email.raw?.download_url);
      if (!shouldFallback) throw error;
      result = await sendAsEml(config, email, emailId, destinations);
      deliveryMode = 'eml';
    }

    const forwardedEmailId = result?.id;
    if (!forwardedEmailId) throw new Error('Resend did not return a forwarded email ID');
    await markForwarded(config, { emailId, forwardedEmailId, deliveryMode });
    return {
      status: 'forwarded',
      email_id: emailId,
      forwarded_email_id: forwardedEmailId,
      delivery_mode: deliveryMode,
    };
  } catch (error) {
    await markFailed(config, { emailId, error: error instanceof Error ? error.message : String(error) }).catch(() => {});
    throw error;
  }
}
