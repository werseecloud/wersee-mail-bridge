import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../lib/config.mjs';

function withEnvironment(values, callback) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return callback();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('production forwarding cannot disable the DNS safety gate', () => {
  withEnvironment({
    BRIDGE_ENABLED: 'true',
    BRIDGE_DRY_RUN: 'false',
    BRIDGE_DNS_PREFLIGHT: 'false',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /must remain enabled/,
    );
  });
});

test('live route configuration rejects identity and route chains', () => {
  withEnvironment({
    BRIDGE_ENABLED: 'false',
    BRIDGE_DRY_RUN: 'true',
    BRIDGE_DNS_PREFLIGHT: 'true',
    BRIDGE_ROUTES_JSON: JSON.stringify({
      'one@inbound.wersee.com': 'two@inbound.wersee.com',
      'two@inbound.wersee.com': 'hello@wersee.com',
    }),
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /chain or cycle/,
    );
  });
});


test('rejects malformed domain allowlists and non-HTTPS provider endpoints', () => {
  withEnvironment({
    BRIDGE_ALLOWED_MX_SUFFIXES: 'com',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /valid DNS domain/,
    );
  });

  withEnvironment({
    RESEND_API_BASE: 'http://api.resend.com',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /HTTPS/,
    );
  });
});


test('rejects placeholder provider credentials', () => {
  withEnvironment({
    RESEND_API_KEY: 're_replace_me',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: true }),
      /valid production credential/,
    );
  });
});


test('default download allowlist covers Resend attachment and documented raw-email hosts', () => {
  withEnvironment({
    BRIDGE_ALLOWED_DOWNLOAD_HOST_SUFFIXES: undefined,
  }, () => {
    const config = loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false });
    assert.deepEqual(config.allowedDownloadHostSuffixes, ['resend.com', 'cloudfront.net']);
  });
});


test('rejects placeholder admin and inbox secrets', () => {
  withEnvironment({
    BRIDGE_ADMIN_TOKEN: 'replace_with_at_least_32_random_characters',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireAdmin: false, requireDatabase: false, requireResend: false }),
      /random secret/,
    );
  });

  withEnvironment({
    BRIDGE_INBOX_PASSWORD: 'replace_with_at_least_24_random_characters',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireInbox: false, requireDatabase: false, requireResend: false }),
      /random secret/,
    );
  });
});

test('caps raw and attachment forwarding below the provider Base64 limit', () => {
  withEnvironment({
    BRIDGE_MAX_ATTACHMENT_BYTES: '28000001',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /0 through 28000000/,
    );
  });

  withEnvironment({
    BRIDGE_MAX_RAW_EMAIL_BYTES: '28000001',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /1024 through 28000000/,
    );
  });
});

test('binds live and backfill routes to the configured Wersee domains', () => {
  withEnvironment({
    RESEND_INBOUND_DOMAIN: 'mail-in.wersee.com',
    BRIDGE_ROUTES_JSON: undefined,
    BRIDGE_BACKFILL_ROUTES_JSON: undefined,
  }, () => {
    const config = loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false });
    assert.equal(config.inboundDomain, 'mail-in.wersee.com');
    assert.equal(config.routes.get('hello@mail-in.wersee.com'), 'hello@wersee.com');
  });

  withEnvironment({
    BRIDGE_ROUTES_JSON: JSON.stringify({
      'hello@inbound.wersee.com': 'victim@example.com',
    }),
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /destination .* must use wersee\.com/,
    );
  });

  withEnvironment({
    BRIDGE_ROUTES_JSON: JSON.stringify({
      'hello@wersee.com': 'hello@wersee.com',
    }),
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /may not route an address back to itself|source .* must use/,
    );
  });
});

test('caps attachment count and serialized outbound payload size', () => {
  withEnvironment({
    BRIDGE_MAX_ATTACHMENTS: '101',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /0 through 100/,
    );
  });

  withEnvironment({
    BRIDGE_MAX_OUTBOUND_PAYLOAD_BYTES: '39000001',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /1000000 through 39000000/,
    );
  });
});

test('rejects live sources outside the dedicated inbound domain', () => {
  withEnvironment({
    BRIDGE_ROUTES_JSON: JSON.stringify({
      'hello@other.wersee.com': 'hello@wersee.com',
    }),
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /source .* must use/,
    );
  });
});

test('forward sender must use the verified root domain exactly', () => {
  withEnvironment({
    BRIDGE_FORWARD_FROM: 'Wersee Bridge <bridge@sub.wersee.com>',
  }, () => {
    assert.throws(
      () => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }),
      /verified root domain/,
    );
  });
});



test('defaults to a non-forwarding control-plane deployment mode', () => {
  withEnvironment({ BRIDGE_MODE: undefined }, () => {
    const config = loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false });
    assert.equal(config.mode, 'control_plane');
  });
});

test('rejects unknown deployment modes', () => {
  withEnvironment({ BRIDGE_MODE: 'unsafe' }, () => {
    assert.throws(() => loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false }), /must be one of/);
  });
});
