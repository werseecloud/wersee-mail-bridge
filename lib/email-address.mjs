export function normalizeAddressList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) return [value];
  return [];
}

export function extractEmailAddress(value) {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\r\n\0]/g, ' ').trim();
  const bracket = clean.match(/<([^<>\s]+@[^<>\s]+)>/);
  const candidate = (bracket?.[1] ?? clean).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : null;
}

export function domainOf(address) {
  const email = extractEmailAddress(address);
  return email ? email.slice(email.lastIndexOf('@') + 1) : null;
}

export function domainMatches(domain, allowedDomain) {
  const normalized = String(domain ?? '').toLowerCase().replace(/^\.+|\.+$/g, '');
  const allowed = String(allowedDomain ?? '').toLowerCase().replace(/^\.+|\.+$/g, '');
  return normalized === allowed || normalized.endsWith(`.${allowed}`);
}

export function deliveryRecipients(email) {
  const receivedFor = normalizeAddressList(email?.received_for)
    .map(extractEmailAddress)
    .filter(Boolean);
  if (receivedFor.length > 0) return [...new Set(receivedFor)];

  return [...new Set([
    ...normalizeAddressList(email?.to),
    ...normalizeAddressList(email?.cc),
    ...normalizeAddressList(email?.bcc),
  ].map(extractEmailAddress).filter(Boolean))];
}

export function isInboxEmailAllowed(email, allowedDomains) {
  const recipients = deliveryRecipients(email);
  return recipients.some((recipient) => {
    const domain = domainOf(recipient);
    return domain && allowedDomains.some((allowed) => domainMatches(domain, allowed));
  });
}

export function displayNameFromHeader(value) {
  if (typeof value !== 'string') return 'Original sender';
  const clean = value.replace(/[\r\n\0]/g, ' ').replace(/\s+/g, ' ').trim();
  const match = clean.match(/^\s*([^<]+?)\s*<[^<>]+>\s*$/);
  let name = (match?.[1] ?? '').replace(/^["']|["']$/g, '').trim();
  if (!name) {
    const email = extractEmailAddress(clean);
    name = email ? email.split('@')[0] : 'Original sender';
  }
  return name.replace(/[<>]/g, '').slice(0, 80) || 'Original sender';
}

export function routeRecipients(recipients, routes) {
  const sourceRecipients = [];
  const destinations = [];
  for (const raw of normalizeAddressList(recipients)) {
    const source = extractEmailAddress(raw);
    if (!source) continue;
    const destination = routes.get(source);
    if (!destination) continue;
    sourceRecipients.push(source);
    destinations.push(destination);
  }
  return {
    sourceRecipients: [...new Set(sourceRecipients)],
    destinations: [...new Set(destinations)],
  };
}

export function chooseReplyTo(email, bridgeSender) {
  const candidates = [
    ...normalizeAddressList(email?.reply_to),
    email?.headers?.['reply-to'],
    email?.headers?.['Reply-To'],
    email?.headers?.from,
    email?.headers?.From,
    email?.from,
  ];
  const bridge = extractEmailAddress(bridgeSender);
  for (const candidate of candidates) {
    const address = extractEmailAddress(candidate);
    if (address && address !== bridge) return address;
  }
  return undefined;
}

export function makeVisibleFrom(originalFromHeader, bridgeFrom) {
  const bridgeAddress = extractEmailAddress(bridgeFrom);
  if (!bridgeAddress) throw new Error('BRIDGE_FORWARD_FROM must contain a valid email address');
  const originalAddress = extractEmailAddress(originalFromHeader);
  const originalName = displayNameFromHeader(originalFromHeader);
  const visibleIdentity = originalAddress
    ? `${originalName} (${originalAddress})`
    : originalName;
  const name = `${visibleIdentity} via Wersee`
    .replace(/[\r\n\0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .replace(/([\\"])/g, '\\$1');
  return `"${name}" <${bridgeAddress}>`;
}

export function safeThreadMessageId(value) {
  const clean = sanitizeHeaderValue(value, 500);
  return /^<[^<>\s]{1,496}>$/.test(clean) ? clean : undefined;
}

export function sanitizeHeaderValue(value, maxLength = 500) {
  return String(value ?? '')
    .replace(/[\r\n\0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}
