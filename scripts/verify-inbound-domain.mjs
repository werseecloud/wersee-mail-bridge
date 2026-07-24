import { loadConfig } from '../lib/config.mjs';
import { getDomain, listDomains, verifyDomain } from '../lib/resend-api.mjs';
import { isStrictSubdomain, normalizeDomain } from '../lib/validation.mjs';

const rootDomain = normalizeDomain(process.env.BRIDGE_ROOT_DOMAIN ?? 'wersee.com', 'BRIDGE_ROOT_DOMAIN');
const inboundDomain = normalizeDomain(process.env.RESEND_INBOUND_DOMAIN ?? `inbound.${rootDomain}`, 'RESEND_INBOUND_DOMAIN');
if (!isStrictSubdomain(inboundDomain, rootDomain)) {
  throw new Error(`RESEND_INBOUND_DOMAIN must be a strict subdomain of ${rootDomain}`);
}
const config = loadConfig({ requireWebhook: false, requireResend: true, requireDatabase: false });
const domains = await listDomains(config);
const domain = domains?.data?.find((item) => item.name === inboundDomain);
if (!domain) throw new Error(`${inboundDomain} is not present in Resend`);
await verifyDomain(config, domain.id);
console.log(`Verification started for ${inboundDomain}.`);
const details = await getDomain(config, domain.id);
console.log(JSON.stringify({ name: details.name, status: details.status, capabilities: details.capabilities, records: details.records }, null, 2));
