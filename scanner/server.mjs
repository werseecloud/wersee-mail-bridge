import http from 'node:http';
import net from 'node:net';
import { timingSafeEqual } from 'node:crypto';

const port = Number.parseInt(process.env.PORT ?? '8080', 10);
const clamHost = process.env.CLAMD_HOST ?? 'clamav';
const clamPort = Number.parseInt(process.env.CLAMD_PORT ?? '3310', 10);
const maxBytes = Number.parseInt(process.env.SCANNER_MAX_BYTES ?? '25000000', 10);
const token = process.env.SCANNER_TOKEN ?? '';

if (!token || token.length < 32) throw new Error('SCANNER_TOKEN must contain at least 32 characters');
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('PORT is invalid');
if (!Number.isSafeInteger(clamPort) || clamPort < 1 || clamPort > 65535) throw new Error('CLAMD_PORT is invalid');
if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 32_000_000) throw new Error('SCANNER_MAX_BYTES is invalid');

function json(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(JSON.stringify(body));
}

function authorized(request) {
  const supplied = String(request.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const left = Buffer.from(supplied);
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

function clamdCommand(command, payload) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: clamHost, port: clamPort });
    const chunks = [];
    const timer = setTimeout(() => socket.destroy(new Error('ClamAV timeout')), 120_000);
    socket.once('error', reject);
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.once('connect', () => {
      socket.write(`z${command}\0`);
      if (command === 'INSTREAM') {
        for (let offset = 0; offset < payload.length; offset += 64 * 1024) {
          const chunk = payload.subarray(offset, Math.min(offset + 64 * 1024, payload.length));
          const length = Buffer.allocUnsafe(4);
          length.writeUInt32BE(chunk.length, 0);
          socket.write(length);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      }
    });
    socket.once('close', () => {
      clearTimeout(timer);
      const result = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
      if (!result) reject(new Error('ClamAV returned an empty response'));
      else resolve(result);
    });
  });
}

async function readBody(request) {
  const declared = Number(request.headers['content-length'] ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) throw Object.assign(new Error('File exceeds scanner limit'), { status: 413 });
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('File exceeds scanner limit'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

const server = http.createServer(async (request, response) => {
  try {
    if (request.method === 'GET' && request.url === '/health') {
      const pong = await clamdCommand('PING', Buffer.alloc(0));
      return json(response, pong.includes('PONG') ? 200 : 503, { ok: pong.includes('PONG'), engine: 'clamav', response: pong });
    }
    if (request.method !== 'POST' || request.url !== '/scan') return json(response, 404, { error: 'not_found' });
    if (!authorized(request)) return json(response, 401, { error: 'unauthorized' });
    const bytes = await readBody(request);
    const result = await clamdCommand('INSTREAM', bytes);
    const found = result.match(/:\s*(.+?)\s+FOUND$/i);
    const error = /\sERROR$/i.test(result);
    if (found) {
      return json(response, 200, {
        verdict: 'malicious', threatScore: 100, engine: 'clamav', detectionCount: 1, engineCount: 1,
        signatures: [found[1]], reasons: ['clamav-signature'], raw: result,
      });
    }
    if (error) return json(response, 502, { error: 'clamav_scan_error', raw: result });
    return json(response, 200, {
      verdict: 'clean', threatScore: 0, engine: 'clamav', detectionCount: 0, engineCount: 1,
      signatures: [], reasons: ['clamav-clean'], raw: result,
    });
  } catch (error) {
    console.error('scanner_request_failed', error instanceof Error ? error.message : String(error));
    return json(response, Number(error?.status ?? 503), { error: 'scanner_unavailable' });
  }
});

server.listen(port, '0.0.0.0', () => console.log(`Wersee ClamAV scanner listening on ${port}`));
