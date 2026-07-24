import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseReplyTo,
  deliveryRecipients,
  extractEmailAddress,
  isInboxEmailAllowed,
  makeVisibleFrom,
  routeRecipients,
  safeThreadMessageId,
} from '../lib/email-address.mjs';

test('extractEmailAddress handles names and rejects line injection', () => {
  assert.equal(extractEmailAddress('Acme <Person@Example.com>'), 'person@example.com');
  assert.equal(extractEmailAddress('bad\nBcc: x@example.com'), null);
});

test('routeRecipients uses exact routes, supports a scalar recipient, and deduplicates destinations', () => {
  const routes = new Map([
    ['hello@inbound.wersee.com', 'hello@wersee.com'],
    ['support@inbound.wersee.com', 'support@wersee.com'],
  ]);
  assert.deepEqual(routeRecipients([
    'hello@inbound.wersee.com',
    'unknown@inbound.wersee.com',
    'HELLO@INBOUND.WERSEE.COM',
  ], routes), {
    sourceRecipients: ['hello@inbound.wersee.com'],
    destinations: ['hello@wersee.com'],
  });
  assert.deepEqual(routeRecipients('support@inbound.wersee.com', routes).destinations, ['support@wersee.com']);
});



test('delivery routing prefers received_for over a preserved visible To header', () => {
  assert.deepEqual(deliveryRecipients({
    to: ['hello@wersee.com'],
    received_for: ['archive-hello@inbound.wersee.com'],
  }), ['archive-hello@inbound.wersee.com']);
  assert.deepEqual(deliveryRecipients({
    to: ['hello@inbound.wersee.com'],
    cc: ['support@inbound.wersee.com'],
  }), ['hello@inbound.wersee.com', 'support@inbound.wersee.com']);
});

test('private inbox scope is restricted to approved recipient domains', () => {
  assert.equal(isInboxEmailAllowed({ to: ['hello@wersee.com'] }, ['wersee.com']), true);
  assert.equal(isInboxEmailAllowed({ to: ['archive@inbound.wersee.com'] }, ['wersee.com']), true);
  assert.equal(isInboxEmailAllowed({ to: ['user@example.com'] }, ['wersee.com']), false);
  assert.equal(isInboxEmailAllowed({ to: ['user@evilwersee.com'] }, ['wersee.com']), false);
  assert.equal(isInboxEmailAllowed({
    to: ['user@example.com'],
    received_for: ['archive@inbound.wersee.com'],
  }, ['wersee.com']), true);
});

test('reply-to prioritizes the original Reply-To and visible From exposes the real sender address', () => {
  const email = { reply_to: 'reply@example.net', from: 'sender@example.org' };
  assert.equal(chooseReplyTo(email, 'Bridge <mailbridge@wersee.com>'), 'reply@example.net');
  assert.equal(
    makeVisibleFrom('Jane Doe <jane@example.net>', 'Bridge <mailbridge@wersee.com>'),
    '"Jane Doe (jane@example.net) via Wersee" <mailbridge@wersee.com>',
  );
  assert.doesNotMatch(makeVisibleFrom('Bad\r\nBcc: x@example.com', 'Bridge <mailbridge@wersee.com>'), /\r|\n/);
});

test('threading headers accept only a bounded angle-bracket message ID', () => {
  assert.equal(safeThreadMessageId('<message.123@example.net>'), '<message.123@example.net>');
  assert.equal(safeThreadMessageId('message.123@example.net'), undefined);
  assert.equal(safeThreadMessageId('<bad value@example.net>'), undefined);
  assert.equal(safeThreadMessageId('<ok@example.net>\r\nBcc: victim@example.net'), undefined);
});
