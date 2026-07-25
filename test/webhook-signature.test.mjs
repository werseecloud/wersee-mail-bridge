import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { verifySvixSignature } from '../lib/crypto.mjs';

function headers(values) {
  return new Headers(values);
}

test('verifies a valid Svix signature and rejects tampering', () => {
  const secretBytes = randomBytes(32);
  const secret = `whsec_${secretBytes.toString('base64')}`;
  const body = JSON.stringify({ type: 'email.received', data: { email_id: 'abc' } });
  const id = 'msg_test';
  const timestamp = '1700000000';
  const signature = createHmac('sha256', secretBytes).update(`${id}.${timestamp}.${body}`).digest('base64');
  const requestHeaders = headers({
    'svix-id': id,
    'svix-timestamp': timestamp,
    'svix-signature': `v1,${signature}`,
  });

  assert.equal(verifySvixSignature({ body, headers: requestHeaders, secret, nowSeconds: 1700000000 }).id, id);
  assert.throws(() => verifySvixSignature({ body: `${body}x`, headers: requestHeaders, secret, nowSeconds: 1700000000 }), /Invalid webhook signature/);
});

test('rejects stale signed payloads', () => {
  const secretBytes = randomBytes(32);
  const secret = `whsec_${secretBytes.toString('base64')}`;
  const body = '{}';
  const id = 'msg_old';
  const timestamp = '1000';
  const signature = createHmac('sha256', secretBytes).update(`${id}.${timestamp}.${body}`).digest('base64');
  assert.throws(() => verifySvixSignature({
    body,
    headers: headers({ 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` }),
    secret,
    nowSeconds: 2000,
    toleranceSeconds: 300,
  }), /outside tolerance/);
});


test('rejects malformed Svix identifiers and non-integer timestamps before verification', () => {
  const secret = `whsec_${randomBytes(32).toString('base64')}`;
  assert.throws(() => verifySvixSignature({
    body: '{}',
    headers: headers({ 'svix-id': 'bad/id', 'svix-timestamp': '1700000000', 'svix-signature': 'v1,abc' }),
    secret,
    nowSeconds: 1700000000,
  }), /Invalid Svix message identifier/);
  assert.throws(() => verifySvixSignature({
    body: '{}',
    headers: headers({ 'svix-id': 'msg_test', 'svix-timestamp': '1e9', 'svix-signature': 'v1,abc' }),
    secret,
    nowSeconds: 1000000000,
  }), /Invalid Svix timestamp/);
});
