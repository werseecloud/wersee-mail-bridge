import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const migrationUrl = new URL('../supabase/migrations/20260724200000_advanced_labels_and_attachment_security.sql', import.meta.url);

test('advanced label migration seeds required scored labels and folders', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  for (const key of ['important', 'support', 'invoice', 'creator', 'security', 'suspicious-attachment', 'malware']) {
    assert.match(sql, new RegExp(`\\('${key}'`));
  }
  assert.match(sql, /score smallint not null check \(score between 0 and 100\)/i);
  assert.match(sql, /mail_bridge_email_labels_one_primary_idx/i);
});

test('attachment migration gates delivery and revokes public access', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /attachment_security_status='clean'/i);
  assert.match(sql, /attachment_quarantined/i);
  assert.match(sql, /revoke all on table public\.mail_bridge_folders/i);
  assert.match(sql, /mail_bridge_claim_attachment_scans/i);
  assert.match(sql, /mail_bridge_trigger_attachment_scanner/i);
});
