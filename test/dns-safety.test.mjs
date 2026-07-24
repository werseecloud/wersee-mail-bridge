import test from 'node:test';
import assert from 'node:assert/strict';
import { clearDnsCache, inspectMx, suffixMatches } from '../lib/dns-safety.mjs';

const config = {
  dnsPreflight: true,
  allowedMxSuffixes: ['rzone.de'],
  blockedMxSuffixes: ['amazonaws.com', 'amazonses.com', 'resend.com'],
  dnsCacheSeconds: 60,
};

test('suffixMatches enforces domain boundaries', () => {
  assert.equal(suffixMatches('smtpin.rzone.de', 'rzone.de'), true);
  assert.equal(suffixMatches('evilrzone.de', 'rzone.de'), false);
});

test('accepts only approved STRATO MX records', async () => {
  clearDnsCache();
  const safe = await inspectMx('wersee.com', config, async () => [{ exchange: 'smtpin.rzone.de', priority: 10 }]);
  assert.equal(safe.safe, true);

  clearDnsCache();
  await assert.rejects(
    inspectMx('wersee.com', config, async () => [{ exchange: 'inbound-smtp.eu-west-1.amazonaws.com', priority: 10 }]),
    /Unsafe MX/,
  );

  clearDnsCache();
  await assert.rejects(
    inspectMx('wersee.com', config, async () => [
      { exchange: 'smtpin.rzone.de', priority: 10 },
      { exchange: 'mx.other-provider.example', priority: 20 },
    ]),
    /unapproved destinations/,
  );
});
