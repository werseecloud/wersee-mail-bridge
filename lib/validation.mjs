export function validOpaqueId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function normalizeDomain(value, name = 'domain') {
  const domain = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\.+|\.+$/g, '');
  if (
    domain.length < 3 ||
    domain.length > 253 ||
    !domain.includes('.') ||
    !domain.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  ) {
    throw new Error(`${name} is not a valid DNS domain`);
  }
  return domain;
}

export function isStrictSubdomain(candidate, parent) {
  const child = normalizeDomain(candidate, 'subdomain');
  const root = normalizeDomain(parent, 'root domain');
  return child !== root && child.endsWith(`.${root}`);
}

export function parseHttpsBaseUrl(value, name = 'URL') {
  let url;
  try {
    url = new URL(String(value ?? ''));
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (url.protocol !== 'https:') throw new Error(`${name} must use HTTPS`);
  if (url.username || url.password) throw new Error(`${name} may not contain credentials`);
  if (url.search || url.hash) throw new Error(`${name} may not contain a query string or fragment`);
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url;
}
