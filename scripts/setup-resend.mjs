import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { loadConfig } from '../lib/config.mjs';
import {
  createDomain,
  createWebhook,
  getDomain,
  getWebhook,
  listDomains,
  listWebhooks,
  updateDomain,
  updateWebhook,
} from '../lib/resend-api.mjs';
import { isStrictSubdomain, normalizeDomain, parseHttpsBaseUrl } from '../lib/validation.mjs';

async function secureWrite(path, contents) {
  await writeFile(path, contents, { mode: 0o600 });
  await chmod(path, 0o600);
}

function hasExactReceivedEvent(webhook) {
  return Array.isArray(webhook?.events)
    && webhook.events.length === 1
    && webhook.events[0] === 'email.received';
}

const rootDomain = normalizeDomain(process.env.BRIDGE_ROOT_DOMAIN ?? 'wersee.com', 'BRIDGE_ROOT_DOMAIN');
const inboundDomain = normalizeDomain(process.env.RESEND_INBOUND_DOMAIN ?? `inbound.${rootDomain}`, 'RESEND_INBOUND_DOMAIN');
if (!isStrictSubdomain(inboundDomain, rootDomain)) {
  throw new Error(`RESEND_INBOUND_DOMAIN must be a strict subdomain of ${rootDomain}`);
}
const publicUrl = parseHttpsBaseUrl(process.env.BRIDGE_PUBLIC_URL, 'BRIDGE_PUBLIC_URL');
const endpoint = new URL('/api/resend-webhook', publicUrl).toString();
const confirmedExistingUpdate = process.argv.includes(`--confirm-update=${inboundDomain}`);

const config = loadConfig({ requireWebhook: false, requireResend: true, requireDatabase: false });
await mkdir('artifacts', { recursive: true, mode: 0o700 });
await chmod('artifacts', 0o700).catch(() => {});
await mkdir('.secrets', { recursive: true, mode: 0o700 });
await chmod('.secrets', 0o700);

// Preflight all existing resources before making any network mutation. This
// prevents a partial setup from silently changing an existing sending domain or
// broad webhook owned by another workflow.
const [domainsResponse, webhooksResponse] = await Promise.all([
  listDomains(config),
  listWebhooks(config),
]);
let domain = domainsResponse?.data?.find((item) => item.name === inboundDomain);
let webhook = webhooksResponse?.data?.find((item) => item.endpoint === endpoint);
const domainNeedsUpdate = Boolean(
  domain
  && (domain.capabilities?.receiving !== 'enabled' || domain.capabilities?.sending !== 'disabled'),
);
const webhookNeedsUpdate = Boolean(
  webhook
  && (webhook.status !== 'enabled' || !hasExactReceivedEvent(webhook)),
);
if ((domainNeedsUpdate || webhookNeedsUpdate) && !confirmedExistingUpdate) {
  const resources = [
    ...(domainNeedsUpdate ? [`existing Resend domain ${inboundDomain}`] : []),
    ...(webhookNeedsUpdate ? [`existing webhook ${endpoint}`] : []),
  ].join(' and ');
  throw new Error(
    `Refusing to modify ${resources}. Inspect it first, then re-run with --confirm-update=${inboundDomain}.`,
  );
}

if (!domain) {
  domain = await createDomain(config, {
    name: inboundDomain,
    region: 'eu-west-1',
    capabilities: { sending: 'disabled', receiving: 'enabled' },
  });
  console.log(`Created Resend receiving domain ${inboundDomain}.`);
} else if (domainNeedsUpdate) {
  await updateDomain(config, domain.id, { capabilities: { sending: 'disabled', receiving: 'enabled' } });
  console.log(`Confirmed and enforced receiving-only capabilities on ${inboundDomain}.`);
} else {
  console.log(`Resend receiving domain ${inboundDomain} already exists in receiving-only mode.`);
}

domain = await getDomain(config, domain.id);
if (domain?.capabilities?.receiving !== 'enabled' || domain?.capabilities?.sending !== 'disabled') {
  throw new Error(`Resend did not confirm receiving-only capabilities on ${inboundDomain}`);
}
await secureWrite('artifacts/resend-inbound-domain.json', `${JSON.stringify(domain, null, 2)}\n`);
console.log(`DNS records were written to artifacts/resend-inbound-domain.json. Add only the Receiving MX record for ${inboundDomain} in STRATO DNS.`);

if (!webhook) {
  webhook = await createWebhook(config, { endpoint, events: ['email.received'] });
  console.log(`Created dedicated email.received webhook ${endpoint}.`);
} else if (webhookNeedsUpdate) {
  await updateWebhook(config, webhook.id, { endpoint, events: ['email.received'], status: 'enabled' });
  console.log(`Confirmed, enabled, and restricted webhook ${endpoint} to email.received.`);
  webhook = await getWebhook(config, webhook.id);
} else {
  console.log(`Webhook ${endpoint} already exists and is enabled.`);
  webhook = await getWebhook(config, webhook.id);
}

if (webhook?.status !== 'enabled' || !hasExactReceivedEvent(webhook)) {
  throw new Error(`Resend did not confirm the dedicated email.received webhook at ${endpoint}`);
}
if (!webhook?.signing_secret) throw new Error('Resend did not return a webhook signing secret');
await secureWrite('.secrets/resend-webhook-secret', `${webhook.signing_secret}\n`);
const publicWebhook = {
  id: webhook.id,
  endpoint,
  events: webhook.events,
  status: webhook.status,
};
await secureWrite('artifacts/resend-webhook.json', `${JSON.stringify(publicWebhook, null, 2)}\n`);
console.log('The webhook signing secret was saved to .secrets/resend-webhook-secret with owner-only permissions and was not printed.');
