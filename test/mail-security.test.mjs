import assert from 'node:assert/strict';
import test from 'node:test';
import { attachmentDownloadDecision, rawMessageDownloadDecision } from '../lib/mail-security.mjs';
import { renderInboxList, renderInboxMessage } from '../lib/inbox-view.mjs';

test('attachment downloads fail closed unless the exact scan is clean', () => {
  const summary = {
    quarantined: false,
    attachmentStatus: 'clean',
    scans: [{ attachment_id: 'att_1', status: 'clean', verdict: 'clean' }],
  };
  assert.equal(attachmentDownloadDecision(summary, 'att_1').allowed, true);
  assert.equal(attachmentDownloadDecision(summary, 'att_2').allowed, false);
  assert.equal(attachmentDownloadDecision({ ...summary, quarantined: true }, 'att_1').allowed, false);
});

test('raw messages are blocked while attachment scanning is pending or unsafe', () => {
  assert.equal(rawMessageDownloadDecision({ attachmentStatus: 'not_applicable', quarantined: false }).allowed, true);
  assert.equal(rawMessageDownloadDecision({ attachmentStatus: 'clean', quarantined: false }).allowed, true);
  assert.equal(rawMessageDownloadDecision({ attachmentStatus: 'pending', quarantined: false }).allowed, false);
  assert.equal(rawMessageDownloadDecision({ attachmentStatus: 'malicious', quarantined: true }).allowed, false);
});

test('inbox renders advanced labels, scores, folders and scan status safely', () => {
  const summaries = new Map([['mail_1', {
    folder: 'security',
    primaryLabel: 'security',
    primaryScore: 91,
    attachmentStatus: 'suspicious',
    attachmentThreatScore: 78,
    labels: [{ key: 'security', name: '<Security>', color: '#EF4444', score: 91, confidence: 0.91, primary: true }],
  }]]);
  const list = renderInboxList({
    emails: [{ id: 'mail_1', created_at: '2026-07-24T15:30:36.743Z', from: 'sender@example.com', to: ['hello@wersee.com'], subject: 'Alert' }],
    securitySummaries: summaries,
    hasMore: false,
    nextAfter: null,
    limit: 25,
  });
  assert.match(list, /91/);
  assert.match(list, /Security/);
  assert.match(list, /Suspicious/);
  assert.doesNotMatch(list, /<Security>/);

  const detail = renderInboxMessage({
    email: { id: 'mail_1', created_at: '2026-07-24T15:30:36.743Z', from: 'sender@example.com', to: ['hello@wersee.com'], subject: 'Alert', text: 'Body', headers: {} },
    attachments: [{ id: 'att_1', filename: 'invoice.exe', content_type: 'application/octet-stream', size: 100 }],
    security: { ...summaries.get('mail_1'), quarantined: true, scans: [{ attachment_id: 'att_1', filename: 'invoice.exe', status: 'malicious', verdict: 'malicious', threat_score: 100, provider: 'clamav', reasons: ['signature'], sha256: 'a'.repeat(64) }] },
    maxBodyCharacters: 200_000,
  });
  assert.match(detail, /downloaden geblokkeerd/);
  assert.match(detail, /100\/100/);
  assert.doesNotMatch(detail, /href="\/api\/attachment\?email_id=mail_1/);
});
