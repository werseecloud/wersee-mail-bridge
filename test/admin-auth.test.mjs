import assert from 'node:assert/strict';
import test from 'node:test';
import { isAdminRequest, isInboxRequest } from '../lib/admin-auth.mjs';

function requestWithAuthorization(value) {
  return new Request('https://mail-admin.wersee.com/test', { headers: value ? { Authorization: value } : {} });
}

const config = {
  adminToken: 'a'.repeat(43),
  inboxUser: 'wersee',
  inboxPassword: 'b'.repeat(32),
};

test('mutation admin authentication accepts bearer only', () => {
  assert.equal(isAdminRequest(requestWithAuthorization(`Bearer ${config.adminToken}`), config), true);
  assert.equal(isAdminRequest(requestWithAuthorization(`Basic ${Buffer.from(`wersee:${config.inboxPassword}`).toString('base64')}`), config), false);
  assert.equal(isAdminRequest(requestWithAuthorization('Bearer wrong'), config), false);
});

test('inbox authentication accepts exact Basic credentials', () => {
  const valid = Buffer.from(`wersee:${config.inboxPassword}`).toString('base64');
  const wrongUser = Buffer.from(`other:${config.inboxPassword}`).toString('base64');
  const wrongPassword = Buffer.from('wersee:wrong').toString('base64');
  assert.equal(isInboxRequest(requestWithAuthorization(`Basic ${valid}`), config), true);
  assert.equal(isInboxRequest(requestWithAuthorization(`Basic ${wrongUser}`), config), false);
  assert.equal(isInboxRequest(requestWithAuthorization(`Basic ${wrongPassword}`), config), false);
  assert.equal(isInboxRequest(requestWithAuthorization(null), config), false);
});
