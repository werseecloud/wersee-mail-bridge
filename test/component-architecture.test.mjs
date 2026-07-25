import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import test from 'node:test';

async function walk(directory) {
  const entries = await readdir(directory);
  const files = [];
  for (const entry of entries) {
    const path = `${directory}/${entry}`;
    if ((await stat(path)).isDirectory()) files.push(...await walk(path));
    else files.push(path);
  }
  return files;
}

test('frontend is split into screens, components, modals and services', async () => {
  const files = await walk('src');
  const ts = files.filter((file) => file.endsWith('.ts'));
  assert.ok(ts.length >= 45, `expected at least 45 TypeScript modules, found ${ts.length}`);
  for (const expected of [
    'src/screens/InboxScreen.ts',
    'src/screens/AccountsScreen.ts',
    'src/components/mail/MailReader.ts',
    'src/components/ui/RealtimePopupStack.ts',
    'src/modals/ComposeModal.ts',
    'src/app/realtime.ts',
  ]) assert.ok(files.includes(expected), `${expected} is required`);
});

test('HTML is only a static mount shell and does not embed application screens', async () => {
  const html = await readFile('index.html', 'utf8');
  assert.match(html, /<div id="app"><\/div>/);
  assert.doesNotMatch(html, /class="wm-mail-screen"/);
  assert.doesNotMatch(html, /<dialog/i);
});

test('custom styles remove native control appearance', async () => {
  const reset = await readFile('src/styles/reset.css', 'utf8');
  const modal = await readFile('src/styles/components/modals.css', 'utf8');
  assert.match(reset, /appearance:\s*none/);
  assert.match(modal, /wm-modal-overlay/);
});

test('realtime client subscribes with per-user filters', async () => {
  const realtime = await readFile('src/app/realtime.ts', 'utf8');
  assert.match(realtime, /owner_user_id=eq\.\$\{userId\}/);
  assert.match(realtime, /created_by=eq\.\$\{userId\}/);
  assert.match(realtime, /notifications\.mail/);
});
