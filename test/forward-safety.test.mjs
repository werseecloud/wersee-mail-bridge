import assert from 'node:assert/strict';
import test from 'node:test';
import { isBridgeLoop } from '../lib/forward.mjs';

const bridgeSender = 'Wersee Mail Bridge <mailbridge@wersee.com>';

test('loop marker is honored only when the message actually came from the bridge sender', () => {
  assert.equal(isBridgeLoop({
    from: 'attacker@example.com',
    headers: { 'x-wersee-mail-bridge': 'v1' },
  }, bridgeSender), false);

  assert.equal(isBridgeLoop({
    from: 'mailbridge@wersee.com',
    headers: { 'x-wersee-mail-bridge': 'v1' },
  }, bridgeSender), true);

  assert.equal(isBridgeLoop({
    from: 'mailbridge@wersee.com',
    headers: {},
  }, bridgeSender), false);
});
