import assert from 'node:assert/strict';
import test from 'node:test';
import inboxHandler from '../api/inbox.mjs';

const password = 'p'.repeat(32);
const basic = `Basic ${Buffer.from(`wersee:${password}`).toString('base64')}`;

function withEnv(values, fn) {
  const previous = new Map();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });
}

test('browser inbox requires Basic Auth and renders an inert list', async () => {
  await withEnv({
    RESEND_API_KEY: `re_${'a'.repeat(32)}`,
    BRIDGE_INBOX_USER: 'wersee',
    BRIDGE_INBOX_PASSWORD: password,
    RESEND_MIN_INTERVAL_MS: '0',
    RESEND_MAX_RETRIES: '0',
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 's'.repeat(40),
  }, async () => {
    const unauthorized = await inboxHandler.fetch(new Request('https://mail-admin.wersee.com/inbox'));
    assert.equal(unauthorized.status, 401);
    assert.match(unauthorized.headers.get('www-authenticate'), /Basic/);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const value = String(url);
      if (value.includes('api.resend.com/emails/receiving')) {
        return Response.json({
          object: 'list',
          has_more: false,
          data: [{
            id: 'mail_123',
            created_at: '2026-07-24T15:30:36.743Z',
            from: '<img src=x onerror=alert(1)>',
            to: ['hello@wersee.com'],
            subject: '<script>alert(1)</script>',
            attachments: [],
          }],
        });
      }
      if (value.includes('/rest/v1/resend_inbound_emails')) {
        return Response.json([{ id: 'inbound_123', resend_email_id: 'mail_123', folder_key: 'security', primary_label_key: 'security', primary_label_score: 88, label_scores: { security: 88 }, attachment_security_status: 'not_applicable', attachment_threat_score: 0, attachment_scan_coverage: 'none', quarantined: false }]);
      }
      if (value.includes('/rest/v1/mail_bridge_email_labels')) {
        return Response.json([{ inbound_email_id: 'inbound_123', label_key: 'security', score: 88, confidence: 0.88, reasons: [], is_primary: true, mail_bridge_labels: { display_name: 'Security', color: '#EF4444', kind: 'security', folder_key: 'security' } }]);
      }
      throw new Error(`Unexpected request: ${value}`);
    };
    try {
      const response = await inboxHandler.fetch(new Request('https://mail-admin.wersee.com/inbox', {
        headers: { Authorization: basic },
      }));
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
      const body = await response.text();
      assert.doesNotMatch(body, /<script>alert/);
      assert.match(body, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
