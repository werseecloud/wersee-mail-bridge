import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

function decodeBase64(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return Buffer.from(padded, 'base64');
}

export function verifySvixSignature({ body, headers, secret, toleranceSeconds = 300, nowSeconds = Date.now() / 1000 }) {
  const id = headers.get('svix-id');
  const timestampRaw = headers.get('svix-timestamp');
  const signatureHeader = headers.get('svix-signature');
  if (!id || !timestampRaw || !signatureHeader) throw new Error('Missing Svix signature headers');
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(id)) throw new Error('Invalid Svix message identifier');
  if (!/^\d{1,16}$/.test(timestampRaw)) throw new Error('Invalid Svix timestamp');

  const timestamp = Number(timestampRaw);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    throw new Error('Webhook timestamp outside tolerance');
  }

  const secretBody = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const secretBytes = decodeBase64(secretBody);
  if (secretBytes.length < 16) throw new Error('Invalid webhook signing secret');

  const expected = createHmac('sha256', secretBytes)
    .update(`${id}.${timestampRaw}.${body}`, 'utf8')
    .digest();

  const candidates = [];
  for (const token of signatureHeader.split(/\s+/)) {
    const [version, encoded] = token.split(',', 2);
    if (version === 'v1' && encoded) candidates.push(encoded);
  }

  for (const encoded of candidates) {
    try {
      const actual = decodeBase64(encoded);
      if (actual.length === expected.length && timingSafeEqual(actual, expected)) return { id, timestamp };
    } catch {
      // Ignore malformed candidates and continue checking the remaining signatures.
    }
  }
  throw new Error('Invalid webhook signature');
}

export function stableHash(value, length = 32) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, length);
}

export function constantTimeTokenEquals(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  const actualHash = createHash('sha256').update(actual).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}
