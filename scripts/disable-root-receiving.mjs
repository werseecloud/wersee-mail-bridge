import { loadConfig } from '../lib/config.mjs';
import { inspectMx } from '../lib/dns-safety.mjs';
import { getDomain, listDomains, updateDomain } from '../lib/resend-api.mjs';
import { normalizeDomain } from '../lib/validation.mjs';

const rootDomain = normalizeDomain(process.env.BRIDGE_ROOT_DOMAIN ?? 'wersee.com', 'BRIDGE_ROOT_DOMAIN');
if (process.argv[2] !== `--confirm=${rootDomain}`) {
  throw new Error(`Refusing to change domain capabilities. Re-run with --confirm=${rootDomain} after STRATO is verified as the live MX.`);
}
const config = loadConfig({ requireWebhook: false, requireResend: true, requireDatabase: false });
const mx = await inspectMx(rootDomain, { ...config, dnsPreflight: true });
if (!mx.safe || mx.skipped) throw new Error(`Refusing cutover: ${rootDomain} is not verified on the approved STRATO MX`);

const domains = await listDomains(config);
const domain = domains?.data?.find((item) => item.name === rootDomain);
if (!domain) throw new Error(`${rootDomain} is not present in Resend`);
await updateDomain(config, domain.id, { capabilities: { sending: 'enabled', receiving: 'disabled' } });
const updated = await getDomain(config, domain.id);
if (updated?.capabilities?.sending !== 'enabled' || updated?.capabilities?.receiving !== 'disabled') {
  throw new Error('Resend did not confirm sending-enabled/receiving-disabled capabilities on the root domain');
}
console.log(JSON.stringify({
  name: updated.name ?? rootDomain,
  capabilities: updated.capabilities,
  verified_mx: mx.records,
}, null, 2));
