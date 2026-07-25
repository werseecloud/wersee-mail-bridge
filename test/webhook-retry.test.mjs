import assert from 'node:assert/strict';
import test from 'node:test';
import { isRetriableForwardError } from '../api/resend-webhook.mjs';
import { ResendApiError } from '../lib/resend-api.mjs';

test('retries network, rate-limit, eventual-consistency, and provider-auth failures', () => {
  assert.equal(isRetriableForwardError(new Error('network')), true);
  assert.equal(isRetriableForwardError(new ResendApiError('network', { status: 0 })), true);
  assert.equal(isRetriableForwardError(new ResendApiError('rate limited', { status: 429 })), true);
  assert.equal(isRetriableForwardError(new ResendApiError('not visible yet', { status: 404 })), true);
  assert.equal(isRetriableForwardError(new ResendApiError('invalid key', { status: 401 })), true);
  assert.equal(isRetriableForwardError(new ResendApiError('forbidden', { status: 403 })), true);
});

test('does not request endless webhook retries for known permanent provider rejection', () => {
  assert.equal(isRetriableForwardError(new ResendApiError('invalid payload', { status: 400 })), false);
  assert.equal(isRetriableForwardError(new ResendApiError('unprocessable', { status: 422 })), false);
});
