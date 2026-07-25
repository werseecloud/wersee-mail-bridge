export class ResendApiError extends Error {
  constructor(message, { status = 0, code, body, retryAfterMs = 0, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ResendApiError';
    this.status = status;
    this.code = code;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
    this.transient = status === 0 || [408, 409, 425, 429, 500, 502, 503, 504].includes(status);
  }
}

let requestGate = Promise.resolve();
let nextRequestAt = 0;

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function parseRetryAfter(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : 0;
}

async function throttle(minimumIntervalMs) {
  if (!minimumIntervalMs) return;
  const turn = requestGate.then(async () => {
    const wait = Math.max(0, nextRequestAt - Date.now());
    if (wait) await sleep(wait);
    nextRequestAt = Date.now() + minimumIntervalMs;
  });
  requestGate = turn.catch(() => {});
  await turn;
}

async function parseResponse(response) {
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const message = data?.message ?? data?.error?.message ?? `Resend API request failed with status ${response.status}`;
    let body;
    try {
      body = typeof data === 'string' ? data.slice(0, 1000) : JSON.stringify(data).slice(0, 1000);
    } catch {
      body = undefined;
    }
    throw new ResendApiError(message, {
      status: response.status,
      code: data?.name ?? data?.code,
      body,
      retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
    });
  }
  return data;
}

function retryDelay(error, attempt) {
  const exponential = Math.min(10_000, 500 * (2 ** attempt));
  const jitter = Math.floor(Math.random() * 250);
  return Math.max(error.retryAfterMs ?? 0, exponential + jitter);
}

export async function resendRequest(
  config,
  path,
  { method = 'GET', body, idempotencyKey, retryable = method === 'GET' || method === 'PATCH' } = {},
) {
  const configuredRetries = retryable ? (config.resendMaxRetries ?? 0) : 0;
  const attempts = Math.max(1, configuredRetries + 1);
  let lastError;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await throttle(config.resendMinIntervalMs ?? 550);
    try {
      const response = await fetch(new URL(path, `${config.resendApiBase.replace(/\/$/, '')}/`), {
        method,
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey.slice(0, 256) } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(config.resendRequestTimeoutMs ?? 30_000),
      });
      return await parseResponse(response);
    } catch (error) {
      lastError = error instanceof ResendApiError
        ? error
        : new ResendApiError('Resend API network request failed', { status: 0, cause: error });
      if (!lastError.transient || attempt === attempts - 1) throw lastError;
      await sleep(retryDelay(lastError, attempt));
    }
  }

  throw lastError;
}

export function getReceivedEmail(config, emailId) {
  return resendRequest(config, `/emails/receiving/${encodeURIComponent(emailId)}?html_format=cid`);
}

export async function listReceivedAttachments(config, emailId) {
  const all = [];
  const seenCursors = new Set();
  let after;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const query = new URLSearchParams({ limit: '100' });
    if (after) query.set('after', after);
    const page = await resendRequest(config, `/emails/receiving/${encodeURIComponent(emailId)}/attachments?${query}`);
    const entries = Array.isArray(page?.data) ? page.data : Array.isArray(page) ? page : [];
    all.push(...entries);
    const next = page?.has_more && entries.length ? entries.at(-1).id : undefined;
    if (!next) return all;
    if (seenCursors.has(next)) throw new Error('Resend attachment pagination cursor repeated');
    seenCursors.add(next);
    after = next;
  }
  throw new Error('Resend attachment pagination exceeded 100 pages');
}

export function getReceivedAttachment(config, emailId, attachmentId) {
  return resendRequest(
    config,
    `/emails/receiving/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(attachmentId)}`,
  );
}

function hostMatches(hostname, suffix) {
  const host = String(hostname).toLowerCase().replace(/\.$/, '');
  const normalizedSuffix = String(suffix).toLowerCase().replace(/^\.+/, '').replace(/\.+$/, '');
  return host === normalizedSuffix || host.endsWith(`.${normalizedSuffix}`);
}

export function assertTrustedDownloadUrl(url, allowedHostSuffixes = ['resend.com']) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Download URL is invalid');
  }
  if (parsed.protocol !== 'https:') throw new Error('Download URL must use HTTPS');
  if (parsed.username || parsed.password) throw new Error('Download URL may not contain credentials');
  if (!allowedHostSuffixes.some((suffix) => hostMatches(parsed.hostname, suffix))) {
    throw new Error(`Download host is not approved: ${parsed.hostname}`);
  }
  if (hostMatches(parsed.hostname, 'cloudfront.net')) {
    const signature = parsed.searchParams.get('Signature') ?? '';
    const keyPair = parsed.searchParams.get('Key-Pair-Id') ?? '';
    const expires = parsed.searchParams.get('Expires');
    const policy = parsed.searchParams.get('Policy') ?? '';
    const hasSignature = signature.length >= 8;
    const hasKeyPair = keyPair.length >= 3;
    const hasExpiry = Boolean(policy) || Boolean(expires);
    if (!hasSignature || !hasKeyPair || !hasExpiry) {
      throw new Error('CloudFront download URL is missing signed URL parameters');
    }
    if (expires !== null) {
      const expirySeconds = Number(expires);
      if (!Number.isSafeInteger(expirySeconds) || expirySeconds <= Math.floor(Date.now() / 1000) - 60) {
        throw new Error('CloudFront download URL is expired or has an invalid expiry');
      }
    }
  }
  return parsed;
}

export async function openDownloadStream(
  url,
  maxBytes,
  allowedHostSuffixes = ['resend.com'],
  { signal } = {},
) {
  const parsed = assertTrustedDownloadUrl(url, allowedHostSuffixes);
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('Download size limit is exhausted');

  const timeoutSignal = AbortSignal.timeout(90_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const response = await fetch(parsed, {
    redirect: 'error',
    signal: requestSignal,
  });
  if (!response.ok) {
    await response.body?.cancel('Download request failed').catch(() => {});
    throw new Error(`Download failed with status ${response.status}`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  const contentEncoding = response.headers.get('content-encoding');
  let declaredByteLength = null;
  if (contentLengthHeader !== null && (!contentEncoding || contentEncoding.toLowerCase() === 'identity')) {
    const declared = Number(contentLengthHeader);
    if (Number.isSafeInteger(declared) && declared >= 0) {
      declaredByteLength = declared;
      if (declared > maxBytes) {
        await response.body?.cancel('Download exceeds configured size limit').catch(() => {});
        throw new Error('Download exceeds configured size limit');
      }
    }
  }
  if (!response.body) throw new Error('Download returned an empty body');

  const reader = response.body.getReader();
  let byteLength = 0;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    reader.releaseLock();
  };
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          release();
          controller.close();
          return;
        }
        byteLength += value.byteLength;
        if (byteLength > maxBytes) {
          await reader.cancel('Download exceeds configured size limit').catch(() => {});
          release();
          controller.error(new Error('Download exceeds configured size limit'));
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        release();
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => {});
      release();
    },
  });

  return {
    body,
    declaredByteLength,
    contentType: response.headers.get('content-type') ?? undefined,
  };
}

export async function downloadToBuffer(url, maxBytes, allowedHostSuffixes = ['resend.com']) {
  const opened = await openDownloadStream(url, maxBytes, allowedHostSuffixes);
  const reader = opened.body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return {
    bytes: Buffer.concat(chunks, byteLength),
    byteLength,
    contentType: opened.contentType,
  };
}

export async function downloadToBase64(url, maxBytes, allowedHostSuffixes = ['resend.com']) {
  const downloaded = await downloadToBuffer(url, maxBytes, allowedHostSuffixes);
  return { content: downloaded.bytes.toString('base64'), byteLength: downloaded.byteLength };
}

export function sendEmail(config, payload, idempotencyKey) {
  return resendRequest(config, '/emails', {
    method: 'POST',
    body: payload,
    idempotencyKey,
    retryable: true,
  });
}

export async function listReceivedEmails(config, { limit = 20, after, before } = {}) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (after) query.set('after', after);
  if (before) query.set('before', before);
  return resendRequest(config, `/emails/receiving?${query}`);
}

export function listDomains(config) {
  return resendRequest(config, '/domains?limit=100');
}

export function createDomain(config, body) {
  return resendRequest(config, '/domains', { method: 'POST', body, retryable: false });
}

export function updateDomain(config, domainId, body) {
  return resendRequest(config, `/domains/${encodeURIComponent(domainId)}`, { method: 'PATCH', body });
}

export function verifyDomain(config, domainId) {
  return resendRequest(config, `/domains/${encodeURIComponent(domainId)}/verify`, {
    method: 'POST',
    body: {},
    retryable: true,
  });
}

export function getDomain(config, domainId) {
  return resendRequest(config, `/domains/${encodeURIComponent(domainId)}`);
}

export function listWebhooks(config) {
  return resendRequest(config, '/webhooks?limit=100');
}

export function getWebhook(config, webhookId) {
  return resendRequest(config, `/webhooks/${encodeURIComponent(webhookId)}`);
}

export function createWebhook(config, body) {
  return resendRequest(config, '/webhooks', { method: 'POST', body, retryable: false });
}

export function updateWebhook(config, webhookId, body) {
  return resendRequest(config, `/webhooks/${encodeURIComponent(webhookId)}`, { method: 'PATCH', body });
}
