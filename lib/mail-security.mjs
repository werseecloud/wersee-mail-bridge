import { supabaseRequest } from './supabase.mjs';

function inFilter(values) {
  const safe = [...new Set(values.map(String).filter((value) => /^[A-Za-z0-9._:-]{1,200}$/.test(value)))];
  if (safe.length === 0) return null;
  return `in.(${safe.map((value) => `"${value.replaceAll('"', '')}"`).join(',')})`;
}

function mapLabels(rows) {
  const grouped = new Map();
  for (const row of rows ?? []) {
    const entry = grouped.get(row.inbound_email_id) ?? [];
    entry.push({
      key: row.label_key,
      name: row.mail_bridge_labels?.display_name ?? row.label_key,
      color: row.mail_bridge_labels?.color ?? '#737373',
      kind: row.mail_bridge_labels?.kind ?? 'classification',
      folder: row.mail_bridge_labels?.folder_key ?? null,
      score: Number(row.score ?? 0),
      confidence: Number(row.confidence ?? 0),
      primary: Boolean(row.is_primary),
      reasons: Array.isArray(row.reasons) ? row.reasons : [],
    });
    grouped.set(row.inbound_email_id, entry);
  }
  for (const labels of grouped.values()) labels.sort((a, b) => Number(b.primary) - Number(a.primary) || b.score - a.score || a.key.localeCompare(b.key));
  return grouped;
}

export async function getMailSecuritySummaries(config, emailIds) {
  const filter = inFilter(emailIds);
  if (!filter) return new Map();
  const emails = await supabaseRequest(
    config,
    `/rest/v1/resend_inbound_emails?select=id,resend_email_id,folder_key,primary_label_key,primary_label_score,label_scores,attachment_security_status,attachment_threat_score,attachment_scan_coverage,quarantined&resend_email_id=${encodeURIComponent(filter)}`,
  );
  const inboundIds = (emails ?? []).map((row) => row.id);
  const inboundFilter = inFilter(inboundIds);
  const labels = inboundFilter
    ? await supabaseRequest(
      config,
      `/rest/v1/mail_bridge_email_labels?select=inbound_email_id,label_key,score,confidence,reasons,is_primary,mail_bridge_labels(display_name,color,kind,folder_key)&inbound_email_id=${encodeURIComponent(inboundFilter)}&order=score.desc`,
    )
    : [];
  const labelMap = mapLabels(labels);
  const output = new Map();
  for (const email of emails ?? []) {
    output.set(email.resend_email_id, {
      inboundEmailId: email.id,
      folder: email.folder_key,
      primaryLabel: email.primary_label_key,
      primaryScore: Number(email.primary_label_score ?? 0),
      scores: email.label_scores ?? {},
      attachmentStatus: email.attachment_security_status ?? 'not_applicable',
      attachmentThreatScore: Number(email.attachment_threat_score ?? 0),
      attachmentCoverage: email.attachment_scan_coverage ?? 'none',
      quarantined: Boolean(email.quarantined),
      labels: labelMap.get(email.id) ?? [],
    });
  }
  return output;
}

export async function getMailSecuritySummary(config, emailId) {
  const summaries = await getMailSecuritySummaries(config, [emailId]);
  const summary = summaries.get(emailId) ?? null;
  if (!summary?.inboundEmailId) return summary;
  const scans = await supabaseRequest(
    config,
    `/rest/v1/mail_bridge_attachment_scans?select=attachment_id,filename,content_type,size_bytes,status,verdict,provider,sha256,threat_score,detection_count,engine_count,signatures,reasons,scanned_at,last_error&inbound_email_id=eq.${encodeURIComponent(summary.inboundEmailId)}&order=created_at.asc`,
  );
  return { ...summary, scans: scans ?? [] };
}

export function attachmentDownloadDecision(summary, attachmentId, { requireClean = true } = {}) {
  if (!requireClean) return { allowed: true, reason: 'scan_enforcement_disabled' };
  if (!summary) return { allowed: false, reason: 'security_summary_unavailable' };
  if (summary.quarantined) return { allowed: false, reason: 'message_quarantined' };
  const scan = (summary.scans ?? []).find((item) => String(item.attachment_id) === String(attachmentId));
  if (!scan) return { allowed: false, reason: 'attachment_scan_missing' };
  if (scan.status !== 'clean' || scan.verdict !== 'clean') return { allowed: false, reason: `attachment_${scan.status}` };
  return { allowed: true, reason: 'clean', scan };
}

export function rawMessageDownloadDecision(summary, { requireClean = true } = {}) {
  if (!requireClean) return { allowed: true, reason: 'scan_enforcement_disabled' };
  if (!summary) return { allowed: false, reason: 'security_summary_unavailable' };
  if (summary.quarantined) return { allowed: false, reason: 'message_quarantined' };
  if (summary.attachmentStatus === 'not_applicable' || summary.attachmentStatus === 'clean') return { allowed: true, reason: summary.attachmentStatus };
  return { allowed: false, reason: `attachment_security_${summary.attachmentStatus}` };
}
