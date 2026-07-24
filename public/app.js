const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const state = { client: null, session: null, view: 'inbox', meta: { folders: [], labels: [], identities: [] }, messages: [], automations: [], summaries: [], channel: null };
const titles = {
  inbox: ['Inbox', 'Realtime messages from Resend, STRATO and Outlook routing.'], priority: ['Priority', 'High-priority messages and Important labels.'],
  support: ['Support', 'Support requests, tickets and messages needing a reply.'], finance: ['Finance', 'Invoices, payments, billing and payout messages.'],
  creators: ['Creators', 'Creator, collaboration and partnership messages.'], security: ['Security', 'Security alerts, authentication and quarantined mail.'],
  outbox: ['Sent & queued', 'Outbound delivery status from the secured Resend queue.'], drafts: ['Drafts', 'Messages waiting for review or attachments.'],
  automations: ['Automations', 'Create deterministic and AI-assisted email workflows.'], summaries: ['Summaries', 'Scheduled mailbox digests delivered by email.'],
  settings: ['Settings', 'Provider, realtime and extension status.'],
};
function esc(value) { return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(message) { const node = $('#toast'); node.textContent = message; node.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => { node.hidden = true; }, 3500); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Amsterdam' }).format(date); }
function firstAddress(value) { const text = String(value ?? 'Unknown'); return text.match(/<([^>]+)>/)?.[1] ?? text; }
function initials(value) { return firstAddress(value).split('@')[0].split(/[._ -]/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || '?'; }
function splitAddresses(value) { return [...new Set(String(value ?? '').split(/[;,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean))]; }
function apiHeaders() { return { Authorization: `Bearer ${state.session.access_token}`, 'Content-Type': 'application/json' }; }
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...apiHeaders(), ...(options.headers ?? {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
}
function setConnection(live, label = live ? 'Realtime live' : 'Reconnecting') { $('#connection-dot').classList.toggle('live', live); $('#connection-label').textContent = label; }
function stats(messages = state.messages) {
  const total = messages.length;
  const unread = messages.filter((x) => !x.read_at).length;
  const urgent = messages.filter((x) => Number(x.priority ?? 3) <= 2 || Number(x.primary_label_score ?? 0) >= 70).length;
  const quarantine = messages.filter((x) => x.quarantined).length;
  $('#stats').innerHTML = [['Messages', total], ['Unread', unread], ['Priority', urgent], ['Quarantine', quarantine]].map(([label, value]) => `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`).join('');
  $('#count-inbox').textContent = unread;
}
function labelPill(message) { const key = message.primary_label_key ?? 'general'; const score = Number(message.primary_label_score ?? 0); return `<span class="pill${message.quarantined ? ' danger' : ''}">${esc(key)} <strong>${score}</strong></span>`; }
function mailRows(messages) {
  if (!messages.length) return '<div class="empty">No messages found.</div>';
  return `<div class="mail-list">${messages.map((m) => `<article class="mail-row ${m.read_at ? '' : 'unread'}" data-message-id="${m.id}"><div class="avatar">${esc(initials(m.sender))}</div><div class="sender">${esc(firstAddress(m.sender))}</div><div class="mail-main"><div class="line"><span class="subject">${esc(m.subject || '(no subject)')}</span>${labelPill(m)}${m.has_attachments ? '<span class="pill">attachment</span>' : ''}</div><div class="preview">${esc(m.ai_summary || m.category || m.folder_key || '')}</div></div><div class="mail-meta">${formatDate(m.received_at)}</div></article>`).join('')}</div>`;
}
async function loadMeta() { const data = await api('/api/mailbox?view=meta'); state.meta = data; populateCompose(); populateAutomation(); }
function populateCompose() { $('#compose-identity').innerHTML = state.meta.identities.map((x) => `<option value="${esc(x.email)}">${esc(x.display_name)} &lt;${esc(x.email)}&gt;</option>`).join(''); }
function populateAutomation() { $('#automation-label').innerHTML = '<option value="">Any message</option>' + state.meta.labels.map((x) => `<option value="${esc(x.key)}">${esc(x.display_name)}</option>`).join(''); }
function folderForView(view) { return ['priority', 'support', 'finance', 'creators', 'security'].includes(view) ? view : null; }
async function loadInbox() {
  const folder = folderForView(state.view);
  const q = $('#search').value.trim();
  const params = new URLSearchParams({ view: 'inbox', limit: '150' });
  if (folder) params.set('folder', folder);
  if (q) params.set('q', q);
  const data = await api(`/api/mailbox?${params}`);
  state.messages = data.messages ?? []; state.meta = data.meta ?? state.meta; stats(); $('#content').innerHTML = mailRows(state.messages);
}
async function showMessage(id) {
  const data = await api(`/api/mailbox?view=message&id=${encodeURIComponent(id)}`);
  const m = data.message; await api('/api/mailbox', { method: 'POST', body: JSON.stringify({ action: 'mark_read', id, read: true }) }).catch(() => {});
  const labels = (data.labels ?? []).map((x) => `<span class="pill">${esc(x.mail_bridge_labels?.display_name ?? x.label_key)} <strong>${x.score}</strong></span>`).join('');
  const scans = (data.scans ?? []).map((x) => `<tr><td>${esc(x.filename)}</td><td class="status ${esc(x.status)}">${esc(x.status)}</td><td>${Number(x.threat_score ?? 0)}/100</td><td>${esc(x.provider)}</td></tr>`).join('');
  const body = m.text_body || String(m.html_body ?? '').replace(/<[^>]+>/g, ' ') || 'No displayable content.';
  $('#content').innerHTML = `<article class="message-detail"><header><div><button class="secondary" data-action="back">← Inbox</button><h2>${esc(m.subject || '(no subject)')}</h2><p class="muted">From ${esc(m.sender)} · ${formatDate(m.received_at)}</p><div>${labels}</div></div><div class="detail-actions"><button data-action="reply" data-id="${m.id}">Reply</button><button data-action="ai-summary" data-id="${m.id}">AI summary</button><button data-action="ai-draft" data-id="${m.id}">AI draft</button></div></header>${m.ai_summary ? `<section><h3>AI summary</h3><p>${esc(m.ai_summary)}</p></section>` : ''}${m.ai_reply_draft ? `<section><h3>AI reply draft</h3><p>${esc(m.ai_reply_draft)}</p></section>` : ''}<div class="body">${esc(body)}</div>${scans ? `<h3>Attachment security</h3><table class="data-table"><thead><tr><th>File</th><th>Status</th><th>Risk</th><th>Scanner</th></tr></thead><tbody>${scans}</tbody></table>` : ''}</article>`;
}
async function loadOutbound(view) {
  const data = await api(`/api/mailbox?view=${view}`); state.meta = data.meta ?? state.meta;
  stats([]); const rows = data.messages ?? [];
  $('#content').innerHTML = rows.length ? `<table class="data-table"><thead><tr><th>Created</th><th>To</th><th>Subject</th><th>Status</th><th>Provider</th><th>Error</th></tr></thead><tbody>${rows.map((m) => `<tr><td>${formatDate(m.created_at)}</td><td>${esc((m.to_addresses ?? []).join(', ') || '—')}</td><td>${esc(m.subject || '(no subject)')}</td><td class="status ${esc(m.status)}">${esc(m.status)}</td><td>${esc(m.provider_message_id || m.provider || '—')}</td><td>${esc(m.last_error || '—')}${m.status === 'draft' ? ` <button data-action="send-draft" data-id="${m.id}">Send</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing here.</div>';
}
async function loadAutomations() {
  const data = await api('/api/automations'); state.automations = data.automations ?? []; stats([]);
  $('#content').innerHTML = `<div class="panel-tools"><span>${state.automations.length} automations</span><button data-action="new-automation">New automation</button></div>${state.automations.length ? `<table class="data-table"><thead><tr><th>Name</th><th>Trigger</th><th>Actions</th><th>Runs</th><th>Status</th><th></th></tr></thead><tbody>${state.automations.map((a) => `<tr><td><strong>${esc(a.name)}</strong><br><span class="muted">${esc(a.description)}</span></td><td>${esc(a.trigger_type)}</td><td>${esc((a.actions ?? []).map((x) => x.type).join(', '))}</td><td>${Number(a.run_count ?? 0)} / ${Number(a.success_count ?? 0)} successful</td><td class="status ${a.enabled ? 'completed' : 'cancelled'}">${a.enabled ? 'enabled' : 'disabled'}</td><td><button data-action="run-automation" data-id="${a.id}">Run</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No automations.</div>'}`;
}
async function loadSummaries() {
  const data = await api('/api/summaries'); state.summaries = data.subscriptions ?? []; stats([]);
  $('#content').innerHTML = `<div class="panel-tools"><span>Scheduled email digests</span><button data-action="new-summary">New summary</button></div>${state.summaries.length ? `<table class="data-table"><thead><tr><th>Recipient</th><th>Frequency</th><th>Local time</th><th>AI</th><th>Next run</th><th></th></tr></thead><tbody>${state.summaries.map((s) => `<tr><td>${esc(s.recipient)}</td><td>${esc(s.frequency)}</td><td>${esc(s.local_time)} ${esc(s.timezone)}</td><td>${s.ai_enabled ? 'Enabled' : 'Deterministic'}</td><td>${formatDate(s.next_run_at)}</td><td><button data-action="trigger-summary" data-id="${s.id}">Send now</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No summary subscriptions.</div>'}`;
}
function loadSettings() { stats([]); $('#content').innerHTML = `<div class="settings-grid"><div class="settings-card"><h3>Supabase Realtime</h3><p>Live Postgres changes are enabled for inbound mail, labels, outbound status, AI jobs, automation runs and summaries.</p><span class="status completed">Active</span></div><div class="settings-card"><h3>Sending and receiving</h3><p>Inbound mail arrives through Resend. Outbound messages are queued in Supabase and sent by the secured worker.</p><span class="status completed">Configured</span></div><div class="settings-card"><h3>STRATO and Outlook</h3><p>Incoming messages are mirrored to STRATO IMAP and the approved Outlook address through the existing routing layer.</p><span class="status completed">Active</span></div><div class="settings-card"><h3>AI services</h3><p>OpenAI Responses API or an allowlisted generic AI webhook can process summaries and reply drafts. Jobs wait safely when no provider key is configured.</p><span class="status queued">Provider optional</span></div><div class="settings-card"><h3>MCP and Render</h3><p>The repository contains a token-authenticated remote MCP server and Render Blueprint. Deploy it to obtain a public HTTPS /mcp endpoint.</p><span class="status queued">Deploy on Render</span></div></div>`; }
async function loadView() {
  const [title, subtitle] = titles[state.view] ?? titles.inbox; $('#view-title').textContent = title; $('#view-subtitle').textContent = subtitle;
  $('#content').innerHTML = '<div class="loading">Loading…</div>';
  $$('#nav button[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === state.view));
  if (['inbox', 'priority', 'support', 'finance', 'creators', 'security'].includes(state.view)) return loadInbox();
  if (state.view === 'outbox' || state.view === 'drafts') return loadOutbound(state.view);
  if (state.view === 'automations') return loadAutomations();
  if (state.view === 'summaries') return loadSummaries();
  return loadSettings();
}
function openCompose(message = null) {
  $('#compose-form').reset(); $('#compose-reply-id').value = message?.id ?? ''; $('#compose-title').textContent = message ? 'Reply' : 'New message';
  if (message) { $('#compose-to').value = (message.reply_to?.length ? message.reply_to : [firstAddress(message.sender)]).join(', '); $('#compose-subject').value = /^re:/i.test(message.subject ?? '') ? message.subject : `Re: ${message.subject ?? ''}`; }
  $('#compose-dialog').showModal();
}
async function uploadAttachments(messageId, files) {
  const status = $('#compose-file-status'); let index = 0;
  for (const file of files) {
    index += 1; status.textContent = `Uploading ${index}/${files.length}: ${file.name}`;
    if (file.size > 24_000_000) throw new Error(`${file.name} exceeds 24 MB`);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 160) || 'attachment';
    const path = `${messageId}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await state.client.storage.from('mail-bridge-outbound-attachments').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
    if (uploadError) throw uploadError;
    const { error: rowError } = await state.client.from('mail_bridge_outbound_attachments').insert({ outbound_message_id: messageId, storage_path: path, filename: file.name, content_type: file.type || 'application/octet-stream', size_bytes: file.size, scan_status: 'pending' });
    if (rowError) throw rowError;
  }
  status.textContent = files.length ? 'Uploaded. Security scanning is queued.' : '';
}
async function submitCompose(send = true) {
  const files = [...$('#compose-files').files]; const replyId = $('#compose-reply-id').value;
  const payload = { action: replyId ? 'save_reply_draft' : 'save_draft', inboundId: replyId || undefined, identity: $('#compose-identity').value, to: splitAddresses($('#compose-to').value), cc: splitAddresses($('#compose-cc').value), bcc: splitAddresses($('#compose-bcc').value), subject: $('#compose-subject').value, text: $('#compose-text').value, idempotencyKey: `dashboard:${crypto.randomUUID()}` };
  if (!files.length && send) payload.action = replyId ? 'queue_reply' : 'queue_send';
  const result = await api('/api/mailbox', { method: 'POST', body: JSON.stringify(payload) });
  if (files.length) { await uploadAttachments(result.id, files); if (send) await api('/api/mailbox', { method: 'POST', body: JSON.stringify({ action: 'send_draft', id: result.id }) }); }
  $('#compose-dialog').close(); toast(send ? 'Message queued for delivery.' : 'Draft saved.'); state.view = send ? 'outbox' : 'drafts'; await loadView();
}
async function setupRealtime() {
  if (state.channel) await state.client.removeChannel(state.channel);
  state.channel = state.client.channel('wersee-mail-admin')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'resend_inbound_emails' }, () => loadView().catch(() => {}))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mail_bridge_email_labels' }, () => loadView().catch(() => {}))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mail_bridge_outbound_messages' }, () => ['outbox', 'drafts'].includes(state.view) && loadView().catch(() => {}))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mail_bridge_automation_runs' }, () => state.view === 'automations' && loadView().catch(() => {}))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mail_bridge_summary_runs' }, () => state.view === 'summaries' && loadView().catch(() => {}))
    .subscribe((status) => setConnection(status === 'SUBSCRIBED', status === 'SUBSCRIBED' ? 'Realtime live' : status.toLowerCase()));
}
async function boot() {
  const runtime = await fetch('/api/runtime-config').then((r) => r.json()); if (!runtime.supabaseUrl) throw new Error(runtime.error ?? 'Runtime configuration unavailable');
  state.client = window.supabase.createClient(runtime.supabaseUrl, runtime.supabasePublishableKey, { auth: { persistSession: true, detectSessionInUrl: true, autoRefreshToken: true } });
  const { data } = await state.client.auth.getSession(); state.session = data.session;
  state.client.auth.onAuthStateChange(async (_event, session) => { state.session = session; await renderAuthState(); });
  await renderAuthState();
}
async function renderAuthState() {
  const signedIn = Boolean(state.session); $('#auth').hidden = signedIn; $('#app').hidden = !signedIn;
  if (!signedIn) return;
  try { await loadMeta(); await setupRealtime(); await loadView(); } catch (error) { if (/admin|session|unauthorized|authentication/i.test(error.message)) { await state.client.auth.signOut(); toast('This account does not have mail-admin access.'); } else { toast(error.message); } }
}
$('#login-form').addEventListener('submit', async (event) => { event.preventDefault(); const email = $('#login-email').value.trim(); $('#login-status').textContent = 'Sending…'; const { error } = await state.client.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } }); $('#login-status').textContent = error ? error.message : 'Check your inbox for the secure login link.'; });
$('#sign-out').addEventListener('click', () => state.client.auth.signOut());
$('#nav').addEventListener('click', async (event) => { const button = event.target.closest('[data-view]'); if (!button) return; state.view = button.dataset.view; await loadView(); });
$('#search').addEventListener('input', () => { clearTimeout(state.searchTimer); state.searchTimer = setTimeout(() => ['inbox', 'priority', 'support', 'finance', 'creators', 'security'].includes(state.view) && loadView(), 250); });
document.addEventListener('click', async (event) => {
  const messageRow = event.target.closest('[data-message-id]'); if (messageRow) return showMessage(messageRow.dataset.messageId).catch((e) => toast(e.message));
  const target = event.target.closest('[data-action]'); if (!target) return; const action = target.dataset.action;
  try {
    if (action === 'compose') return openCompose(); if (action === 'refresh') return loadView(); if (action === 'back') return loadView();
    if (action === 'reply') { const data = await api(`/api/mailbox?view=message&id=${target.dataset.id}`); return openCompose(data.message); }
    if (action === 'ai-summary' || action === 'ai-draft') { await api('/api/mailbox', { method: 'POST', body: JSON.stringify({ action: 'queue_ai', id: target.dataset.id, jobType: action === 'ai-summary' ? 'message_summary' : 'draft_reply' }) }); return toast('AI job queued.'); }
    if (action === 'send-draft') { await api('/api/mailbox', { method: 'POST', body: JSON.stringify({ action: 'send_draft', id: target.dataset.id }) }); toast('Draft queued.'); return loadView(); }
    if (action === 'save-draft') return submitCompose(false);
    if (action === 'new-automation') return $('#automation-dialog').showModal();
    if (action === 'run-automation') { await api('/api/automations', { method: 'POST', body: JSON.stringify({ action: 'run', id: target.dataset.id }) }); toast('Automation queued.'); return loadAutomations(); }
    if (action === 'new-summary') { const recipient = prompt('Summary recipient', 'wersee.cloud@outlook.com'); if (!recipient) return; await api('/api/summaries', { method: 'POST', body: JSON.stringify({ recipient, frequency: 'daily', timezone: 'Europe/Amsterdam', localTime: '08:00', aiEnabled: true }) }); toast('Summary scheduled.'); return loadSummaries(); }
    if (action === 'trigger-summary') { await api('/api/summaries', { method: 'POST', body: JSON.stringify({ action: 'trigger', id: target.dataset.id }) }); toast('Summary queued.'); return loadSummaries(); }
  } catch (error) { toast(error.message); }
});
$$('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
$('#compose-form').addEventListener('submit', async (event) => { event.preventDefault(); try { await submitCompose(true); } catch (error) { toast(error.message); } });
$('#automation-form').addEventListener('submit', async (event) => { event.preventDefault(); const label = $('#automation-label').value; const selected = $('#automation-action').value; const action = selected === 'add_label' ? { type: 'add_label', label: 'important', score: 90 } : selected === 'move_folder' ? { type: 'move_folder', folder: 'support' } : { type: selected }; try { await api('/api/automations', { method: 'POST', body: JSON.stringify({ name: $('#automation-name').value, triggerType: $('#automation-trigger').value, conditionConfig: label ? { labels_any: [label], minimum_label_score: 50 } : {}, actions: [action] }) }); $('#automation-dialog').close(); toast('Automation created.'); await loadAutomations(); } catch (error) { toast(error.message); } });
boot().catch((error) => { $('#login-status').textContent = error.message; });
