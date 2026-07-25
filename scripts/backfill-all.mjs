import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseHttpsBaseUrl, validOpaqueId } from '../lib/validation.mjs';

function argument(name) {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length);
}

async function readLocalAdminToken() {
  try {
    const contents = await readFile('.secrets/bridge-credentials.env', 'utf8');
    return contents.match(/^BRIDGE_ADMIN_TOKEN=(.+)$/m)?.[1]?.trim();
  } catch {
    return undefined;
  }
}

const publicUrl = parseHttpsBaseUrl(process.env.BRIDGE_PUBLIC_URL, 'BRIDGE_PUBLIC_URL');
const adminToken = process.env.BRIDGE_ADMIN_TOKEN ?? await readLocalAdminToken() ?? '';
const execute = process.argv.includes('--execute');
const confirmation = argument('confirm');
const maxPages = Math.min(Math.max(Number.parseInt(argument('max-pages') ?? '1000', 10) || 1000, 1), 10_000);
const limit = Math.min(Math.max(Number.parseInt(argument('limit') ?? '20', 10) || 20, 1), 100);
let after = argument('after');

if (adminToken.length < 32) throw new Error('BRIDGE_ADMIN_TOKEN must contain at least 32 characters');
if (after && !validOpaqueId(after)) throw new Error('--after contains an invalid pagination cursor');
if (execute && confirmation !== 'FORWARD_TO_STRATO') {
  throw new Error('Execution requires both --execute and --confirm=FORWARD_TO_STRATO');
}

await mkdir('artifacts', { recursive: true, mode: 0o700 });
await chmod('artifacts', 0o700).catch(() => {});

let pageNumber = 0;
const pages = [];
let totalCandidates = 0;
let totalProcessed = 0;
let totalFailed = 0;
let totalInspectionFailures = 0;
const seenCursors = new Set();

while (pageNumber < maxPages) {
  if (after) {
    if (seenCursors.has(after)) throw new Error(`Resend pagination cursor repeated: ${after}`);
    seenCursors.add(after);
  }

  pageNumber += 1;
  const payload = {
    limit,
    ...(after ? { after } : {}),
    ...(execute ? { execute: true, confirm: 'FORWARD_TO_STRATO' } : {}),
  };
  const response = await fetch(new URL('/api/backfill', publicUrl), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(310_000),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Backfill page ${pageNumber} returned invalid JSON`);
  }
  if (!response.ok) {
    throw new Error(`Backfill page ${pageNumber} failed with HTTP ${response.status}: ${data.error ?? 'unknown_error'}`);
  }

  pages.push(data);
  totalCandidates += Number(data.count ?? data.processed ?? 0);
  totalProcessed += execute ? Number(data.processed ?? 0) : 0;
  if (execute && Array.isArray(data.results)) {
    totalFailed += data.results.filter((item) => item?.status === 'failed').length;
  }
  if (Array.isArray(data.inspection_failures)) {
    totalInspectionFailures += data.inspection_failures.length;
  }
  console.log(`${execute ? 'Execution' : 'Dry-run'} page ${pageNumber}: ${data.count ?? data.processed ?? 0} message(s)`);

  if (!data.has_more) break;
  if (!data.next_after) throw new Error(`Backfill page ${pageNumber} reported more data without a next cursor`);
  if (!validOpaqueId(data.next_after)) throw new Error(`Backfill page ${pageNumber} returned an invalid cursor`);
  after = data.next_after;
}

if (pageNumber >= maxPages && pages.at(-1)?.has_more) {
  throw new Error(`Stopped after ${maxPages} pages while more messages remain; raise --max-pages deliberately`);
}

const report = {
  generated_at: new Date().toISOString(),
  mode: execute ? 'execute' : 'dry_run',
  pages: pageNumber,
  total_candidates: totalCandidates,
  total_processed: totalProcessed,
  total_failed: totalFailed,
  total_inspection_failures: totalInspectionFailures,
  results: pages,
};
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const path = `artifacts/backfill-${execute ? 'execution' : 'dry-run'}-${stamp}.json`;
await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
await chmod(path, 0o600).catch(() => {});
console.log(`Completed ${execute ? 'execution' : 'dry-run'}; private report written to ${path}.`);
if (execute && (totalFailed > 0 || totalInspectionFailures > 0)) {
  throw new Error(
    `${totalFailed} forwarding failure(s) and ${totalInspectionFailures} inspection failure(s) occurred; inspect the private report before retrying`,
  );
}
