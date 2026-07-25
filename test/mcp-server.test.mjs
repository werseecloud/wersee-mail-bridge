import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

function freePort() { return new Promise((resolve, reject) => { const server = net.createServer(); server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); }); server.on('error', reject); }); }
function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

test('MCP server exposes health and token-protected tools/list', async (t) => {
  const port = await freePort();
  const token = 'a'.repeat(64);
  const child = spawn(process.execPath, ['mcp/server.mjs'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(64), MCP_API_TOKEN: token },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGTERM'));
  for (let attempt = 0; attempt < 30; attempt += 1) { try { const response = await fetch(`http://127.0.0.1:${port}/health`); if (response.ok) break; } catch {} await wait(50); }
  const health = await fetch(`http://127.0.0.1:${port}/health`).then((response) => response.json());
  assert.equal(health.ok, true);
  const denied = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(denied.status, 401);
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) });
  assert.equal(response.status, 200);
  const body = await response.json();
  const names = body.result.tools.map((tool) => tool.name);
  for (const name of ['search', 'fetch', 'send_email', 'reply_email', 'create_automation', 'request_ai', 'create_summary']) assert.ok(names.includes(name), name);
  assert.equal(body.result.tools.find((tool) => tool.name === 'send_email').annotations.readOnlyHint, false);
});
