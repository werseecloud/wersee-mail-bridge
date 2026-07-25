import { escapeHtml, htmlToPlainText, truncateText } from './html.mjs';

function formatDate(value) {
  const date = new Date(String(value ?? ''));
  if (Number.isNaN(date.getTime())) return String(value ?? 'Onbekend');
  return new Intl.DateTimeFormat('nl-NL', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Amsterdam',
  }).format(date);
}

function addressList(value) {
  const entries = Array.isArray(value) ? value : value ? [value] : [];
  return entries.map((entry) => escapeHtml(entry)).join(', ') || '—';
}

function safeMessageBody(email, maxBodyCharacters) {
  const text = String(email?.text ?? '');
  if (text) return truncateText(text, maxBodyCharacters);
  const sourceHtml = String(email?.html ?? '');
  if (sourceHtml) {
    const conversionInputLimit = Math.min(Math.max(maxBodyCharacters * 4, maxBodyCharacters), 4_000_000);
    const sourceWasTrimmed = sourceHtml.length > conversionInputLimit;
    const plain = htmlToPlainText(sourceHtml.slice(0, conversionInputLimit)) || 'Dit bericht bevat geen leesbare tekstinhoud.';
    const result = truncateText(plain, maxBodyCharacters);
    return { ...result, truncated: sourceWasTrimmed || result.truncated };
  }
  return { text: 'Dit bericht bevat geen leesbare tekstinhoud.', truncated: false };
}

function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value ?? '')) ? String(value) : '#737373';
}

function humanize(value) {
  return String(value ?? 'onbekend').replaceAll('_', ' ').replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function labelPill(label) {
  const score = Math.max(0, Math.min(100, Number(label?.score ?? 0)));
  const color = safeColor(label?.color);
  return `<span class="label" style="--label-color:${color}" title="Confidence ${Math.round(Number(label?.confidence ?? 0) * 100)}%">${escapeHtml(label?.name ?? label?.key ?? 'Label')}<strong>${score}</strong></span>`;
}

function scanStatusClass(status) {
  if (status === 'clean' || status === 'not_applicable') return 'ok';
  if (status === 'malicious' || status === 'quarantined') return 'danger';
  if (status === 'suspicious' || status === 'error') return 'warn';
  return 'pending';
}

function securityBadge(summary) {
  if (!summary) return '<span class="status pending">Niet gesynchroniseerd</span>';
  const status = summary.attachmentStatus ?? 'not_applicable';
  const score = Number(summary.attachmentThreatScore ?? 0);
  const suffix = status === 'not_applicable' ? '' : ` · ${score}/100`;
  return `<span class="status ${scanStatusClass(status)}">${escapeHtml(humanize(status))}${suffix}</span>`;
}

function layout(title, content) {
  return `<!doctype html>
<html lang="nl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <title>${escapeHtml(title)} · Wersee Mail Bridge</title>
  <style>
    :root{color-scheme:dark;--bg:#070707;--panel:#111;--line:#2b2b2b;--muted:#aaa;--text:#f2f2f2;--accent:#fff}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55}
    main{max-width:1240px;margin:0 auto;padding:28px 18px 64px}header{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:22px}
    h1{font-size:27px;line-height:1.15;margin:0}h2{font-size:18px;margin:0 0 14px}h3{font-size:15px;margin:18px 0 8px}p{margin:8px 0}a{color:var(--accent);text-underline-offset:3px}
    .muted{color:var(--muted)}.panel{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:18px;margin:0 0 16px;overflow:hidden}
    .table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:1040px}th,td{text-align:left;vertical-align:top;padding:11px 10px;border-bottom:1px solid var(--line)}th{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}tr:last-child td{border-bottom:0}
    .subject{font-weight:700}.meta{display:grid;grid-template-columns:minmax(110px,180px) 1fr;gap:7px 18px}.meta dt{color:var(--muted)}.meta dd{margin:0;overflow-wrap:anywhere}
    pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;background:#090909;border:1px solid var(--line);border-radius:8px;padding:16px;font:14px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;max-height:70vh;overflow:auto}
    .nav{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.badge{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:2px 8px;color:var(--muted);font-size:12px}
    .labels{display:flex;gap:6px;flex-wrap:wrap}.label{--label-color:#737373;display:inline-flex;align-items:center;gap:6px;border:1px solid color-mix(in srgb,var(--label-color) 65%,#333);background:color-mix(in srgb,var(--label-color) 18%,#111);border-radius:999px;padding:3px 8px;font-size:12px}.label strong{font-size:11px;color:#fff;background:#0008;border-radius:999px;padding:0 5px}
    .status{display:inline-block;border-radius:999px;padding:3px 8px;font-size:12px;border:1px solid #444}.status.ok{border-color:#166534;background:#052e16;color:#bbf7d0}.status.warn{border-color:#a16207;background:#422006;color:#fde68a}.status.danger{border-color:#991b1b;background:#450a0a;color:#fecaca}.status.pending{border-color:#475569;background:#0f172a;color:#cbd5e1}
    .security-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}.metric{border:1px solid var(--line);border-radius:8px;padding:12px}.metric span{display:block;color:var(--muted);font-size:12px}.metric strong{display:block;font-size:19px;margin-top:3px}
    .scan-table{min-width:820px}.blocked{color:#fca5a5}.clean{color:#86efac}ul{padding-left:22px}.warning{border-left:3px solid #e2b714;padding-left:12px;color:#ddd}
    @media(max-width:680px){header{display:block}.meta{grid-template-columns:1fr}.meta dt{margin-top:8px}main{padding-top:20px}}
  </style>
</head>
<body><main>
<header><div><h1>Wersee Mail Bridge</h1><p class="muted">Veilige inbox met labelscores, mappen en bijlagecontrole.</p></div><nav class="nav"><a href="/inbox">Inbox</a></nav></header>
${content}
</main></body></html>`;
}

export function renderInboxList({ emails, securitySummaries = new Map(), hasMore, nextAfter, limit, filteredOut = 0 }) {
  const rows = emails.map((email) => {
    const security = securitySummaries.get?.(email.id) ?? null;
    const labels = (security?.labels ?? []).slice(0, 4).map(labelPill).join('');
    return `<tr>
      <td>${escapeHtml(formatDate(email.created_at))}</td>
      <td>${escapeHtml(email.from ?? 'Onbekende afzender')}</td>
      <td><a class="subject" href="/inbox?id=${encodeURIComponent(email.id)}">${escapeHtml(email.subject || '(geen onderwerp)')}</a><br><span class="muted">Aan: ${addressList(email.to)}</span></td>
      <td>${escapeHtml(humanize(security?.folder ?? 'general'))}</td>
      <td><div class="labels">${labels || '<span class="muted">Nog geen labels</span>'}</div></td>
      <td>${securityBadge(security)}</td>
    </tr>`;
  }).join('');

  const pagination = hasMore && nextAfter
    ? `<p><a href="/inbox?limit=${limit}&after=${encodeURIComponent(nextAfter)}">Volgende pagina →</a></p>`
    : '<p class="muted">Einde van deze lijst.</p>';
  const filterNotice = filteredOut > 0
    ? `<p class="muted">${filteredOut} bericht(en) buiten de toegestane Wersee-domeinen zijn verborgen.</p>`
    : '';

  return layout('Inbox', `<section class="panel"><h2>Ontvangen berichten</h2>
    <p class="muted">Labels hebben een score van 0–100. Een hogere score betekent een sterkere match. Bijlagen worden geblokkeerd totdat de beveiligingscontrole ze vrijgeeft.</p>
    ${filterNotice}
    <div class="table-wrap"><table><thead><tr><th>Ontvangen</th><th>Van</th><th>Bericht</th><th>Map</th><th>Labels</th><th>Bijlagen</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Geen ontvangen berichten gevonden.</td></tr>'}</tbody></table></div>
    ${pagination}
  </section>`);
}

export function renderInboxMessage({ email, attachments, security = null, maxBodyCharacters }) {
  const body = safeMessageBody(email, maxBodyCharacters);
  const scans = security?.scans ?? [];
  const scanById = new Map(scans.map((scan) => [String(scan.attachment_id), scan]));
  const scanByFilename = new Map(scans.map((scan) => [String(scan.filename), scan]));
  const attachmentItems = attachments.map((attachment) => {
    const size = Number(attachment.size ?? 0);
    const sizeLabel = Number.isFinite(size) && size > 0 ? ` · ${new Intl.NumberFormat('nl-NL').format(size)} bytes` : '';
    const scan = scanById.get(String(attachment.id)) ?? scanByFilename.get(String(attachment.filename));
    const clean = scan?.status === 'clean' && scan?.verdict === 'clean' && !security?.quarantined;
    const name = escapeHtml(attachment.filename || 'bijlage');
    const file = clean
      ? `<a href="/api/attachment?email_id=${encodeURIComponent(email.id)}&attachment_id=${encodeURIComponent(attachment.id)}">${name}</a>`
      : `<span class="blocked">${name} — downloaden geblokkeerd</span>`;
    return `<li>${file}<span class="muted"> · ${escapeHtml(attachment.content_type || 'application/octet-stream')}${sizeLabel}</span> ${scan ? `<span class="status ${scanStatusClass(scan.status)}">${escapeHtml(humanize(scan.status))} · ${Number(scan.threat_score ?? 0)}/100</span>` : '<span class="status pending">Scan ontbreekt</span>'}</li>`;
  }).join('');

  const rawAllowed = !security || security.attachmentStatus === 'not_applicable' || security.attachmentStatus === 'clean';
  const rawLink = email.raw?.download_url && rawAllowed
    ? `<a href="/api/raw-email?email_id=${encodeURIComponent(email.id)}">Originele e-mail (.eml) downloaden</a>`
    : '<span class="muted">Originele .eml is geblokkeerd totdat alle bijlagen veilig zijn.</span>';

  const rawHeaders = email.headers && typeof email.headers === 'object' ? JSON.stringify(email.headers, null, 2) : 'Geen headers beschikbaar.';
  const headers = truncateText(rawHeaders, Math.min(maxBodyCharacters, 50_000));
  const labels = (security?.labels ?? []).map(labelPill).join('');
  const scanRows = scans.map((scan) => `<tr>
    <td>${escapeHtml(scan.filename ?? 'attachment')}</td>
    <td><span class="status ${scanStatusClass(scan.status)}">${escapeHtml(humanize(scan.status))}</span></td>
    <td>${Number(scan.threat_score ?? 0)}/100</td>
    <td>${escapeHtml(scan.provider ?? 'onbekend')}</td>
    <td>${escapeHtml((Array.isArray(scan.reasons) ? scan.reasons : []).join(', ') || '—')}</td>
    <td>${scan.sha256 ? `<code>${escapeHtml(String(scan.sha256).slice(0, 16))}…</code>` : '—'}</td>
  </tr>`).join('');

  return layout(email.subject || '(geen onderwerp)', `
    <section class="panel"><div class="nav"><a href="/inbox">← Terug naar inbox</a>${rawLink}</div></section>
    <section class="panel"><h2>${escapeHtml(email.subject || '(geen onderwerp)')}</h2>
      <dl class="meta">
        <dt>Ontvangen</dt><dd>${escapeHtml(formatDate(email.created_at))}</dd>
        <dt>Van</dt><dd>${escapeHtml(email.from ?? 'Onbekend')}</dd>
        <dt>Aan</dt><dd>${addressList(email.to)}</dd>
        <dt>CC</dt><dd>${addressList(email.cc)}</dd>
        <dt>Reply-To</dt><dd>${addressList(email.reply_to)}</dd>
        <dt>Afgeleverd voor</dt><dd>${addressList(email.received_for)}</dd>
        <dt>Message-ID</dt><dd>${escapeHtml(email.message_id ?? '—')}</dd>
        <dt>Resend-ID</dt><dd>${escapeHtml(email.id)}</dd>
      </dl>
    </section>
    <section class="panel"><h2>Labels en map</h2>
      <div class="security-grid">
        <div class="metric"><span>Map</span><strong>${escapeHtml(humanize(security?.folder ?? 'general'))}</strong></div>
        <div class="metric"><span>Primair label</span><strong>${escapeHtml(humanize(security?.primaryLabel ?? 'general'))}</strong></div>
        <div class="metric"><span>Labelscore</span><strong>${Number(security?.primaryScore ?? 0)}/100</strong></div>
        <div class="metric"><span>Bijlagebeveiliging</span><strong>${securityBadge(security)}</strong></div>
      </div>
      <h3>Alle labels</h3><div class="labels">${labels || '<span class="muted">Geen labels beschikbaar.</span>'}</div>
    </section>
    ${attachments.length ? `<section class="panel"><h2>Bijlagen</h2><ul>${attachmentItems}</ul>${scanRows ? `<div class="table-wrap"><table class="scan-table"><thead><tr><th>Bestand</th><th>Status</th><th>Risico</th><th>Scanner</th><th>Signalen</th><th>SHA-256</th></tr></thead><tbody>${scanRows}</tbody></table></div>` : ''}</section>` : ''}
    <section class="panel"><h2>Veilige tekstweergave</h2>${body.truncated ? '<p class="warning">De weergave is afgekapt. Download de originele .eml voor de volledige inhoud.</p>' : ''}<pre>${escapeHtml(body.text)}</pre></section>
    <section class="panel"><details><summary>Technische headers</summary>${headers.truncated ? '<p class="warning">De headerweergave is afgekapt.</p>' : ''}<pre>${escapeHtml(headers.text)}</pre></details></section>
  `);
}

export function renderInboxError(title, message) {
  return layout(title, `<section class="panel"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p><p><a href="/inbox">Terug naar inbox</a></p></section>`);
}
