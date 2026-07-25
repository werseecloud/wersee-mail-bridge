import assert from 'node:assert/strict';
import test from 'node:test';
import { healthReady } from '../api/health.mjs';

test('cutover readiness requires every forwarding safety gate', () => {
  const ready = { mode: 'cutover', enabled: true, dry_run: false, dns_preflight: true, resend_api_configured: true, supabase_configured: true, resend_webhook_secret_configured: true, admin_token_configured: true, inbox_auth_configured: true };
  assert.equal(healthReady(ready, { safe: true }, { safe: true }), true);
  assert.equal(healthReady({ ...ready, dry_run: true }, { safe: true }, { safe: true }), false);
  assert.equal(healthReady(ready, { safe: false }, { safe: true }), false);
});

test('control-plane readiness does not require a second webhook or MX cutover', () => {
  const ready = { mode: 'control_plane', enabled: false, dry_run: true, dns_preflight: true, resend_api_configured: true, supabase_configured: true, resend_webhook_secret_configured: false, admin_token_configured: true, inbox_auth_configured: true };
  assert.equal(healthReady(ready, { safe: true, skipped: true }, { safe: true }), true);
  assert.equal(healthReady({ ...ready, inbox_auth_configured: false }, { safe: true }, { safe: true }), false);
  assert.equal(healthReady(ready, { safe: true }, { safe: false }), false);
});
