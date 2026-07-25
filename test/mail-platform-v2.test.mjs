import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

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

test('TypeScript static client has password auth, realtime, send, reply and connected accounts', async () => {
  const app = await file('src/main.ts');
  const api = await file('src/api.ts');
  for (const phrase of [
    'signInWithPassword',
    'resetPasswordForEmail',
    'supabase.channel',
    "api<{ id: string }>('outbound_action'",
    "api('account_connect'",
    'uploadOutboundAttachment',
    'replyAll',
  ]) assert.ok(app.includes(phrase) || api.includes(phrase), phrase);
  const dist = await file('dist/index.html');
  assert.match(dist, /assets\/main\.js/);
  assert.match(dist, /config\.js/);
  const vercel = JSON.parse(await file('vercel.json'));
  assert.equal(vercel.rewrites[0].destination, '/index.html');
  assert.ok(vercel.headers[0].headers.some((header) => header.key === 'Content-Security-Policy'));
});

test('Render blueprint publishes only the TypeScript dist as a static site', async () => {
  const yaml = await file('render.yaml');
  assert.match(yaml, /runtime: static/);
  assert.match(yaml, /staticPublishPath: \.\/dist/);
  assert.match(yaml, /name: wersee-mail/);
  assert.match(yaml, /mail\.wersee\.com/);
  assert.doesNotMatch(yaml, /dockerfilePath:/);
  assert.doesNotMatch(yaml, /wersee-mail-mcp/);
});

test('connected account backend supports OAuth, IMAP, Vault storage and scheduled synchronization', async () => {
  const sql = await file('supabase/migrations/20260724230000_connected_business_accounts.sql');
  for (const phrase of [
    'mail_bridge_connected_accounts',
    'mail_bridge_oauth_states',
    'mail_bridge_provider_messages',
    'mail_bridge_store_account_secret',
    'raevenvoge2@gmail.com',
    'alter table public.mail_bridge_connected_accounts replica identity full',
  ]) assert.ok(sql.includes(phrase), phrase);
  const appApi = await file('supabase/functions/mail-bridge-app-api/index.ts');
  const sync = await file('supabase/functions/mail-bridge-account-sync/index.ts');
  assert.match(appApi, /accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  assert.match(appApi, /login\.microsoftonline\.com/);
  assert.match(appApi, /testImap/);
  assert.match(sync, /gmail\.googleapis\.com/);
  assert.match(sync, /graph\.microsoft\.com/);
  assert.match(sync, /syncImap/);
});

test('frontend produces a complete dist build', async () => {
  for (const path of ['dist/index.html', 'dist/config.js', 'dist/assets/main.js', 'dist/assets/api.js', 'dist/assets/styles.css']) {
    const info = await stat(new URL(path, root));
    assert.ok(info.size > 0, path);
  }
});

test('AI worker uses server-side providers and waits safely without a configured key', async () => {
  const source = await file('supabase/functions/mail-bridge-ai-worker/index.ts');
  assert.match(source, /mail_bridge_openai_api_key/);
  assert.match(source, /waiting_for_provider/);
  assert.match(source, /api\.openai\.com\/v1\/responses/);
  assert.doesNotMatch(source, /sk-[A-Za-z0-9_-]{20,}/);
});

test('mailbox data is isolated per Wersee user and private attachments exclude public access', async () => {
  const isolation = await file('supabase/migrations/20260724230500_mailbox_user_isolation.sql');
  for (const phrase of [
    'owner_user_id uuid references auth.users',
    'owner_user_id=auth.uid()',
    'created_by=auth.uid()',
    'mail_bridge_queue_outbound_for_user',
    'mail_bridge_queue_reply_for_user',
    "bucket_id='mail-bridge-outbound-attachments'",
    "'mail-bridge-outbound-attachments'::text",
  ]) assert.ok(isolation.includes(phrase), phrase);
  assert.match(isolation, /revoke insert,update,delete on public\.resend_inbound_emails from authenticated/i);
  assert.match(isolation, /create policy mail_bridge_outbound_storage_owner_insert/i);
});

test('password recovery and account-less compose states are complete', async () => {
  const app = await file('src/main.ts');
  const api = await file('src/api.ts');
  assert.match(api, /updateUser\(input: \{ password: string \}\)/);
  assert.match(app, /PASSWORD_RECOVERY/);
  assert.match(app, /The passwords do not match/);
  assert.match(app, /Connect an email account first/);
  assert.match(app, /compose-reply-all/);
  assert.doesNotMatch(app, /id="auth-email"[^>]+value="raevenvoge2@gmail.com"/);
});
