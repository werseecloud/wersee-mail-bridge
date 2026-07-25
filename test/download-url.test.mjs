import assert from 'node:assert/strict';
import test from 'node:test';
import { assertTrustedDownloadUrl } from '../lib/resend-api.mjs';

const allowed = ['resend.com'];

test('allows only HTTPS downloads from explicit provider suffixes', () => {
  assert.equal(assertTrustedDownloadUrl('https://inbound-cdn.resend.com/file', allowed).hostname, 'inbound-cdn.resend.com');
  assert.throws(() => assertTrustedDownloadUrl('https://d111111abcdef8.cloudfront.net/file', allowed), /not approved/);
  assert.throws(() => assertTrustedDownloadUrl('http://inbound-cdn.resend.com/file', allowed), /HTTPS/);
  assert.throws(() => assertTrustedDownloadUrl('https://resend.com.evil.test/file', allowed), /not approved/);
  assert.throws(() => assertTrustedDownloadUrl('https://user:pass@resend.com/file', allowed), /credentials/);
});


test('allows only signed CloudFront URLs when that provider suffix is enabled', () => {
  const allowedWithCloudFront = ['resend.com', 'cloudfront.net'];
  const signed = 'https://d111111abcdef8.cloudfront.net/raw.eml?Expires=4102444800&Signature=abcdefgh&Key-Pair-Id=K123';
  assert.equal(assertTrustedDownloadUrl(signed, allowedWithCloudFront).hostname, 'd111111abcdef8.cloudfront.net');
  assert.throws(
    () => assertTrustedDownloadUrl('https://d111111abcdef8.cloudfront.net/raw.eml', allowedWithCloudFront),
    /signed URL parameters/,
  );
  assert.throws(
    () => assertTrustedDownloadUrl(
      'https://d111111abcdef8.cloudfront.net/raw.eml?Expires=1&Signature=abcdefgh&Key-Pair-Id=K123',
      allowedWithCloudFront,
    ),
    /expired or has an invalid expiry/,
  );
});


import { getReceivedEmail } from '../lib/resend-api.mjs';

test('requests received HTML in CID mode so inline attachments can be forwarded safely', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), 'https://api.resend.com/emails/receiving/mail_123?html_format=cid');
    return Response.json({ id: 'mail_123', html_format: 'cid' });
  };
  try {
    const result = await getReceivedEmail({
      resendApiBase: 'https://api.resend.com',
      resendApiKey: `re_${'a'.repeat(32)}`,
      resendMinIntervalMs: 0,
      resendMaxRetries: 0,
      resendRequestTimeoutMs: 1000,
    }, 'mail_123');
    assert.equal(result.html_format, 'cid');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
