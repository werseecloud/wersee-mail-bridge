import assert from 'node:assert/strict';
import test from 'node:test';
import { renderInboxMessage } from '../lib/inbox-view.mjs';
import { validOpaqueId } from '../lib/validation.mjs';

test('validates Resend identifiers conservatively', () => {
  assert.equal(validOpaqueId('6fe5e712-fb6e-4089-ae52-84ed5b8a3abe'), true);
  assert.equal(validOpaqueId('../secret'), false);
  assert.equal(validOpaqueId('x?redirect=https://evil.test'), false);
});

test('message page never renders active inbound HTML', () => {
  const page = renderInboxMessage({
    email: {
      id: 'mail_123',
      created_at: '2026-07-24T15:30:36.743Z',
      from: '<img src=x onerror=alert(1)>',
      to: ['hello@wersee.com'],
      subject: '<script>alert(1)</script>',
      html: '<p>Hello</p><img src="https://tracker.test/pixel"><script>alert(2)</script>',
      headers: { '<bad>': '<script>' },
    },
    attachments: [],
    maxBodyCharacters: 200_000,
  });
  assert.doesNotMatch(page, /<script>alert/);
  assert.doesNotMatch(page, /https:\/\/tracker\.test/);
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(page, /Hello/);
});


test('technical headers are escaped and bounded', () => {
  const page = renderInboxMessage({
    email: {
      id: 'mail_123',
      created_at: '2026-07-24T15:30:36.743Z',
      from: 'sender@example.com',
      to: ['hello@wersee.com'],
      subject: 'Header test',
      text: 'Body',
      headers: { hostile: `<img src=x onerror=alert(1)>${'x'.repeat(60_000)}` },
    },
    attachments: [],
    maxBodyCharacters: 200_000,
  });
  assert.match(page, /headerweergave is afgekapt/i);
  assert.doesNotMatch(page, /<img src=x/);
  assert.match(page, /&lt;img src=x onerror=alert\(1\)&gt;/);
});
