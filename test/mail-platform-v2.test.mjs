import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

async function file(name) { return readFile(new URL(name, root), 'utf8'); }

test('v2 migration includes outbound, realtime, summaries, automations and AI queues', async () => {
  const sql = await file('supabase/migrations/20260724210000_mailbox_outbound_realtime_automation_ai.sql');
  for (const phrase of [
    'create table if not exists public.mail_bridge_outbound_messages',
    'create table if not exists public.mail_bridge_automations',
    'create table if not exists public.mail_bridge_ai_jobs',
    'create table if not exists public.mail_bridge_summary_subscriptions',
    'alter publication supabase_realtime add table',
    'mail_bridge_claim_outbound_attachment_scans',
    "scan_status<>'clean'",
    'mail_bridge_event_automation_trigger',
  ]) assert.match(sql, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(sql, /revoke all on function public\.mail_bridge_claim_outbound\(integer,text\) from public,anon,authenticated/i);
  assert.match(sql, /mail_bridge_outbound_storage_admin_insert/);
});

test('Vercel dashboard has Supabase auth, realtime, send, reply and attachment upload paths', async () => {
  const app = await file('public/app.js');
  for (const phrase of ['signInWithOtp', "channel('wersee-mail-admin')", 'queue_send', 'queue_reply', 'mail-bridge-outbound-attachments', "action: 'queue_ai'", '/api/automations', '/api/summaries']) assert.ok(app.includes(phrase), phrase);
  const vercel = JSON.parse(await file('vercel.json'));
  assert.equal(vercel.rewrites[0].destination, '/index.html');
  assert.ok(vercel.headers[0].headers.some((header) => header.key === 'Content-Security-Policy'));
});

test('Render blueprint includes isolated MCP and malware scanner services', async () => {
  const yaml = await file('render.yaml');
  assert.match(yaml, /name: wersee-mail-mcp/);
  assert.match(yaml, /dockerfilePath: \.\/mcp\/Dockerfile/);
  assert.match(yaml, /name: wersee-mail-attachment-scanner/);
  assert.match(yaml, /generateValue: true/);
});

test('AI worker uses server-side providers and waits safely without a configured key', async () => {
  const source = await file('supabase/functions/mail-bridge-ai-worker/index.ts');
  assert.match(source, /mail_bridge_openai_api_key/);
  assert.match(source, /waiting_for_provider/);
  assert.match(source, /api\.openai\.com\/v1\/responses/);
  assert.doesNotMatch(source, /sk-[A-Za-z0-9_-]{20,}/);
});
