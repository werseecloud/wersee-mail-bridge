import assert from 'node:assert/strict';
import test from 'node:test';
import { combineVerdicts, inspectAttachment } from '../supabase/functions/_shared/attachment-security.js';

const bytes = (value) => new TextEncoder().encode(value);

test('detects the standard EICAR antivirus test signature', () => {
  const result = inspectAttachment({
    bytes: bytes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'),
    filename: 'eicar.com.txt',
    contentType: 'text/plain',
  });
  assert.equal(result.verdict, 'malicious');
  assert.equal(result.threatScore, 100);
  assert.ok(result.reasons.includes('eicar-test-signature'));
});

test('blocks executables disguised as documents', () => {
  const result = inspectAttachment({
    bytes: Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03]),
    filename: 'invoice.pdf',
    contentType: 'application/pdf',
  });
  assert.equal(result.verdict, 'malicious');
  assert.ok(result.reasons.includes('executable-content'));
  assert.ok(result.reasons.includes('extension-content-mismatch'));
});

test('quarantines active PDF content and macro documents', () => {
  const pdf = inspectAttachment({
    bytes: bytes('%PDF-1.7\n1 0 obj << /OpenAction 2 0 R /JavaScript (alert(1)) >>'),
    filename: 'offer.pdf',
    contentType: 'application/pdf',
  });
  assert.equal(pdf.verdict, 'suspicious');
  assert.ok(pdf.reasons.includes('active-pdf-content'));

  const macro = inspectAttachment({
    bytes: bytes('PK\u0003\u0004 harmless placeholder'),
    filename: 'budget.xlsm',
    contentType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    policy: { quarantineMacroDocuments: true },
  });
  assert.equal(macro.verdict, 'suspicious');
  assert.ok(macro.reasons.includes('macro-enabled-document'));
});

test('allows ordinary low-risk image content in heuristic mode', () => {
  const result = inspectAttachment({
    bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
    filename: 'logo.png',
    contentType: 'image/png',
  });
  assert.equal(result.verdict, 'clean');
  assert.equal(result.threatScore, 0);
});

test('combines private scanner, hash reputation and heuristic verdicts conservatively', () => {
  const result = combineVerdicts([
    { verdict: 'clean', threatScore: 0, reasons: ['heuristic-clean'], source: 'heuristic' },
    { verdict: 'malicious', threatScore: 96, reasons: ['clamav-signature'], signatures: ['Eicar-Signature'], source: 'clamav' },
  ]);
  assert.equal(result.verdict, 'malicious');
  assert.equal(result.threatScore, 96);
  assert.deepEqual(result.signatures, ['Eicar-Signature']);
});
