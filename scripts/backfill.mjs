import { readFile } from 'node:fs/promises';
import { parseHttpsBaseUrl, validOpaqueId } from '../lib/validation.mjs';

function argument(name) {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length);
}

const publicUrl = parseHttpsBaseUrl(process.env.BRIDGE_PUBLIC_URL, 'BRIDGE_PUBLIC_URL');
let token = process.env.BRIDGE_ADMIN_TOKEN;
if (!token) {
  try {
    const contents = await readFile('.secrets/bridge-credentials.env', 'utf8');
    token = contents.match(/^BRIDGE_ADMIN_TOKEN=(.+)$/m)?.[1]?.trim();
  } catch {
    // The explicit environment variable remains the preferred source.
  }
}
if (!token || token.length < 32) throw new Error('BRIDGE_ADMIN_TOKEN must be configured');

const execute = process.argv.includes('--execute');
const confirmation = argument('confirm');
if (execute && confirmation !== 'FORWARD_TO_STRATO') {
  throw new Error('Execution requires both --execute and --confirm=FORWARD_TO_STRATO');
}
const after = argument('after');
if (after && !validOpaqueId(after)) throw new Error('--after contains an invalid cursor');
const parsedLimit = Number.parseInt(argument('limit') ?? '20', 10);
const limit = Number.isSafeInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 20;

const payload = {
  limit,
  ...(after ? { after } : {}),
  ...(execute ? { execute: true, confirm: 'FORWARD_TO_STRATO' } : {}),
};
const response = await fetch(new URL('/api/backfill', publicUrl), {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(payload),
  redirect: 'error',
  signal: AbortSignal.timeout(300_000),
});
const body = await response.text();
if (!response.ok) throw new Error(`Backfill request failed (${response.status}): ${body.slice(0, 500)}`);
process.stdout.write(`${body}\n`);
