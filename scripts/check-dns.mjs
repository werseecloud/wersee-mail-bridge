import { loadConfig } from '../lib/config.mjs';
import { inspectMx } from '../lib/dns-safety.mjs';

const config = loadConfig({ requireWebhook: false, requireDatabase: false, requireResend: false });
const result = await inspectMx(config.rootDomain, { ...config, dnsPreflight: true });
console.log(JSON.stringify(result, null, 2));
