import { resolveMx as nodeResolveMx } from 'node:dns/promises';

const cache = new Map();

export function suffixMatches(host, suffix) {
  const normalizedHost = String(host).toLowerCase().replace(/\.$/, '');
  const normalizedSuffix = String(suffix).toLowerCase().replace(/^\.+/, '').replace(/\.$/, '');
  return normalizedHost === normalizedSuffix || normalizedHost.endsWith(`.${normalizedSuffix}`);
}

export async function inspectMx(domain, config, resolver = nodeResolveMx) {
  if (!config.dnsPreflight) return { domain, safe: true, skipped: true, records: [] };
  const now = Date.now();
  const cached = cache.get(domain);
  if (cached && cached.expiresAt > now) return cached.value;

  const records = await resolver(domain);
  if (!Array.isArray(records) || records.length === 0) throw new Error(`No MX records found for ${domain}`);
  const exchanges = records.map((record) => String(record.exchange).toLowerCase().replace(/\.$/, ''));
  const blocked = exchanges.filter((exchange) => config.blockedMxSuffixes.some((suffix) => suffixMatches(exchange, suffix)));
  if (blocked.length > 0) {
    throw new Error(`Unsafe MX for ${domain}: ${blocked.join(', ')} still points at a blocked mail provider`);
  }

  const unapproved = exchanges.filter(
    (exchange) => !config.allowedMxSuffixes.some((suffix) => suffixMatches(exchange, suffix)),
  );
  if (unapproved.length > 0) {
    throw new Error(`MX for ${domain} contains unapproved destinations: ${unapproved.join(', ')}`);
  }

  const value = { domain, safe: true, skipped: false, records };
  cache.set(domain, { expiresAt: now + config.dnsCacheSeconds * 1000, value });
  return value;
}

export async function assertSafeDestinationMx(destinations, config, resolver = nodeResolveMx) {
  const domains = [...new Set(destinations.map((address) => address.slice(address.lastIndexOf('@') + 1).toLowerCase()))];
  return Promise.all(domains.map((domain) => inspectMx(domain, config, resolver)));
}

export function clearDnsCache() {
  cache.clear();
}
