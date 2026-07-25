import { domainOf, extractEmailAddress } from './email-address.mjs';
import { isStrictSubdomain, normalizeDomain, parseHttpsBaseUrl } from './validation.mjs';

function optional(name) {
  const value = process.env[name];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function required(name) {
  const value = optional(name);
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

function validateStrongSecret(name, value, minimumLength) {
  if (value.length < minimumLength) {
    throw new Error(`${name} must contain at least ${minimumLength} characters`);
  }
  if (/replace(_with|_me)?|change(_me)?|xxxxxxxx|example/i.test(value)) {
    throw new Error(`${name} must be replaced with a random secret`);
  }
  return value;
}

function strongSecret(name, minimumLength) {
  return validateStrongSecret(name, required(name), minimumLength);
}

function optionalStrongSecret(name, minimumLength) {
  const value = optional(name);
  return value ? validateStrongSecret(name, value, minimumLength) : undefined;
}

function providerCredential(name, { requiredValue = false, prefix = '', minimumLength = 20 } = {}) {
  const value = requiredValue ? required(name) : optional(name);
  if (!value) return undefined;
  if (prefix && !value.startsWith(prefix)) throw new Error(`${name} must start with ${prefix}`);
  if (value.length < minimumLength || /replace(_with|_me)?|xxxxxxxx|example/i.test(value)) {
    throw new Error(`${name} does not contain a valid production credential`);
  }
  return value;
}

function webhookCredential(requiredValue) {
  const value = providerCredential('RESEND_WEBHOOK_SECRET', {
    requiredValue,
    prefix: 'whsec_',
    minimumLength: 24,
  });
  if (!value) return undefined;
  const encoded = value.slice('whsec_'.length).replace(/-/g, '+').replace(/_/g, '/');
  const padded = encoded.padEnd(encoded.length + ((4 - (encoded.length % 4)) % 4), '=');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(padded) || Buffer.from(padded, 'base64').length < 16) {
    throw new Error('RESEND_WEBHOOK_SECRET is malformed');
  }
  return value;
}

function inboxUsername(name, fallback) {
  const value = optional(name) ?? fallback;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
    throw new Error(`${name} must use 1-64 letters, numbers, dots, underscores, or hyphens`);
  }
  return value;
}


function enumValue(name, fallback, allowed) {
  const value = (optional(name) ?? fallback).toLowerCase();
  if (!allowed.includes(value)) throw new Error(`${name} must be one of: ${allowed.join(', ')}`);
  return value;
}

function booleanValue(name, fallback) {
  const value = optional(name);
  if (value === undefined) return fallback;
  if (/^(1|true|yes|on)$/i.test(value)) return true;
  if (/^(0|false|no|off)$/i.test(value)) return false;
  throw new Error(`${name} must be true or false`);
}

function integerValue(name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = optional(name);
  if (raw === undefined) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} through ${max}`);
  }
  return value;
}

function domainList(name, fallback) {
  const raw = optional(name);
  const entries = (raw ?? fallback.join(','))
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (entries.length === 0) throw new Error(`${name} must contain at least one domain suffix`);
  return [...new Set(entries.map((entry) => normalizeDomain(entry, name)))];
}

function httpsBaseUrl(name, fallback) {
  const value = optional(name) ?? fallback;
  if (!value) throw new Error(`${name} is not configured`);
  return parseHttpsBaseUrl(value, name).origin;
}

function routeMap(name, fallback, { allowIdentity = false, rejectRouteChains = false } = {}) {
  const raw = optional(name);
  let parsed;
  try {
    parsed = JSON.parse(raw ?? JSON.stringify(fallback));
  } catch {
    throw new Error(`${name} must be valid JSON`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${name} must be a JSON object`);
  }

  const routes = new Map();
  for (const [sourceRaw, destinationRaw] of Object.entries(parsed)) {
    const source = extractEmailAddress(String(sourceRaw));
    const destination = extractEmailAddress(String(destinationRaw));
    if (!source) throw new Error(`${name} contains an invalid source address: ${sourceRaw}`);
    if (!destination) throw new Error(`${name} contains an invalid destination address for ${sourceRaw}`);
    if (!allowIdentity && source === destination) throw new Error(`${name} may not route an address back to itself`);
    routes.set(source, destination);
  }
  if (routes.size === 0) throw new Error(`${name} must contain at least one route`);

  if (rejectRouteChains) {
    for (const destination of routes.values()) {
      if (routes.has(destination)) {
        throw new Error(`${name} contains a forwarding chain or cycle through ${destination}`);
      }
    }
  }
  return routes;
}

function assertRouteDomains(name, routes, { allowedSourceDomains, destinationDomain }) {
  for (const [source, destination] of routes) {
    const sourceDomain = domainOf(source);
    const targetDomain = domainOf(destination);
    if (!allowedSourceDomains.includes(sourceDomain)) {
      throw new Error(`${name} source ${source} must use one of: ${allowedSourceDomains.join(', ')}`);
    }
    if (targetDomain !== destinationDomain) {
      throw new Error(`${name} destination ${destination} must use ${destinationDomain}`);
    }
  }
}

export function loadConfig({
  requireWebhook = true,
  requireAdmin = false,
  requireInbox = false,
  requireDatabase = true,
  requireResend = requireWebhook || requireInbox,
} = {}) {
  const mode = enumValue('BRIDGE_MODE', 'control_plane', ['control_plane', 'cutover']);
  const rootDomain = normalizeDomain(optional('BRIDGE_ROOT_DOMAIN') ?? 'wersee.com', 'BRIDGE_ROOT_DOMAIN');
  const inboundDomain = normalizeDomain(
    optional('RESEND_INBOUND_DOMAIN') ?? `inbound.${rootDomain}`,
    'RESEND_INBOUND_DOMAIN',
  );
  if (!isStrictSubdomain(inboundDomain, rootDomain)) {
    throw new Error(`RESEND_INBOUND_DOMAIN must be a strict subdomain of ${rootDomain}`);
  }
  const defaultRoutes = {
    [`hello@${inboundDomain}`]: `hello@${rootDomain}`,
    [`support@${inboundDomain}`]: `support@${rootDomain}`,
  };
  const defaultBackfillRoutes = {
    [`hello@${rootDomain}`]: `hello@${rootDomain}`,
    [`support@${rootDomain}`]: `support@${rootDomain}`,
    [`hello@${inboundDomain}`]: `hello@${rootDomain}`,
    [`support@${inboundDomain}`]: `support@${rootDomain}`,
  };

  const enabled = booleanValue('BRIDGE_ENABLED', false);
  const dryRun = booleanValue('BRIDGE_DRY_RUN', true);
  const dnsPreflight = booleanValue('BRIDGE_DNS_PREFLIGHT', true);
  if (enabled && !dryRun && !dnsPreflight) {
    throw new Error('BRIDGE_DNS_PREFLIGHT must remain enabled for production forwarding');
  }

  const forwardFrom = optional('BRIDGE_FORWARD_FROM') ?? `Wersee Mail Bridge <mailbridge@${rootDomain}>`;
  const forwardAddress = extractEmailAddress(forwardFrom);
  if (!forwardAddress) throw new Error('BRIDGE_FORWARD_FROM must contain a valid email address');
  const forwardDomain = domainOf(forwardAddress);
  if (forwardDomain !== rootDomain) {
    throw new Error(`BRIDGE_FORWARD_FROM must use the verified root domain ${rootDomain}`);
  }

  const routes = routeMap('BRIDGE_ROUTES_JSON', defaultRoutes, { allowIdentity: false, rejectRouteChains: true });
  const backfillRoutes = routeMap('BRIDGE_BACKFILL_ROUTES_JSON', defaultBackfillRoutes, { allowIdentity: true });
  assertRouteDomains('BRIDGE_ROUTES_JSON', routes, {
    allowedSourceDomains: [inboundDomain],
    destinationDomain: rootDomain,
  });
  assertRouteDomains('BRIDGE_BACKFILL_ROUTES_JSON', backfillRoutes, {
    allowedSourceDomains: [rootDomain, inboundDomain],
    destinationDomain: rootDomain,
  });

  return {
    mode,
    rootDomain,
    inboundDomain,
    enabled,
    dryRun,
    resendApiKey: providerCredential('RESEND_API_KEY', { requiredValue: requireResend, prefix: 're_', minimumLength: 20 }),
    resendWebhookSecret: webhookCredential(requireWebhook),
    resendApiBase: httpsBaseUrl('RESEND_API_BASE', 'https://api.resend.com'),
    supabaseUrl: requireDatabase
      ? httpsBaseUrl('SUPABASE_URL', '')
      : optional('SUPABASE_URL')
        ? httpsBaseUrl('SUPABASE_URL', '')
        : undefined,
    supabaseServiceRoleKey: providerCredential('SUPABASE_SERVICE_ROLE_KEY', {
      requiredValue: requireDatabase,
      minimumLength: 32,
    }),
    supabasePublishableKey: providerCredential('SUPABASE_PUBLISHABLE_KEY', {
      requiredValue: false,
      minimumLength: 20,
    }) ?? optional('SUPABASE_ANON_KEY'),
    adminToken: requireAdmin ? strongSecret('BRIDGE_ADMIN_TOKEN', 32) : optionalStrongSecret('BRIDGE_ADMIN_TOKEN', 32),
    inboxUser: inboxUsername('BRIDGE_INBOX_USER', 'wersee'),
    inboxPassword: requireInbox ? strongSecret('BRIDGE_INBOX_PASSWORD', 24) : optionalStrongSecret('BRIDGE_INBOX_PASSWORD', 24),
    inboxAllowedRecipientDomains: domainList('BRIDGE_INBOX_ALLOWED_RECIPIENT_DOMAINS', [rootDomain]),
    routes,
    backfillRoutes,
    forwardFrom,
    subjectPrefix: process.env.BRIDGE_SUBJECT_PREFIX ?? '',
    dnsPreflight,
    allowedMxSuffixes: domainList('BRIDGE_ALLOWED_MX_SUFFIXES', ['rzone.de']),
    blockedMxSuffixes: domainList('BRIDGE_BLOCKED_MX_SUFFIXES', ['amazonaws.com', 'amazonses.com', 'resend.com']),
    allowedDownloadHostSuffixes: domainList('BRIDGE_ALLOWED_DOWNLOAD_HOST_SUFFIXES', ['resend.com', 'cloudfront.net']),
    dnsCacheSeconds: integerValue('BRIDGE_DNS_CACHE_SECONDS', 300, { min: 10, max: 3600 }),
    webhookToleranceSeconds: integerValue('BRIDGE_WEBHOOK_TOLERANCE_SECONDS', 300, { min: 30, max: 900 }),
    maxWebhookBytes: integerValue('BRIDGE_MAX_WEBHOOK_BYTES', 1_048_576, { min: 1024, max: 5_000_000 }),
    // Resend limits outgoing messages to 40 MB after Base64 encoding. A raw
    // payload cap of 28 MB leaves room for Base64 expansion plus JSON/headers.
    maxAttachmentBytes: integerValue('BRIDGE_MAX_ATTACHMENT_BYTES', 24_000_000, { min: 0, max: 28_000_000 }),
    maxRawEmailBytes: integerValue('BRIDGE_MAX_RAW_EMAIL_BYTES', 28_000_000, { min: 1024, max: 28_000_000 }),
    maxAttachments: integerValue('BRIDGE_MAX_ATTACHMENTS', 50, { min: 0, max: 100 }),
    maxOutboundPayloadBytes: integerValue('BRIDGE_MAX_OUTBOUND_PAYLOAD_BYTES', 39_000_000, {
      min: 1_000_000,
      max: 39_000_000,
    }),
    resendMinIntervalMs: integerValue('RESEND_MIN_INTERVAL_MS', 550, { min: 0, max: 10_000 }),
    resendMaxRetries: integerValue('RESEND_MAX_RETRIES', 3, { min: 0, max: 8 }),
    resendRequestTimeoutMs: integerValue('RESEND_REQUEST_TIMEOUT_MS', 30_000, { min: 1_000, max: 120_000 }),
    backfillMaxBatch: integerValue('BRIDGE_BACKFILL_MAX_BATCH', 20, { min: 1, max: 100 }),
    inboxMaxBodyCharacters: integerValue('BRIDGE_INBOX_MAX_BODY_CHARACTERS', 200_000, { min: 10_000, max: 1_000_000 }),
    requireCleanAttachmentScan: booleanValue('BRIDGE_REQUIRE_CLEAN_ATTACHMENT_SCAN', true),
  };
}

export function publicConfigSummary(config) {
  return {
    mode: config.mode,
    enabled: config.enabled,
    dry_run: config.dryRun,
    inbound_domain: config.inboundDomain,
    routes: config.routes.size,
    backfill_routes: config.backfillRoutes.size,
    dns_preflight: config.dnsPreflight,
    expected_mx_suffixes: config.allowedMxSuffixes,
    blocked_mx_suffixes: config.blockedMxSuffixes,
    resend_api_configured: Boolean(config.resendApiKey),
    resend_webhook_secret_configured: Boolean(config.resendWebhookSecret),
    supabase_configured: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey),
    admin_token_configured: Boolean(config.adminToken && config.adminToken.length >= 32),
    inbox_auth_configured: Boolean(config.inboxPassword && config.inboxPassword.length >= 24),
  };
}
