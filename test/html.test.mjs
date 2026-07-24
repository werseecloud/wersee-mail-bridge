import assert from 'node:assert/strict';
import test from 'node:test';
import { contentDisposition, escapeHtml, htmlToPlainText, safeFilename, safeMediaType, truncateText } from '../lib/html.mjs';

test('escapes hostile HTML and converts email HTML to inert text', () => {
  assert.equal(escapeHtml('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
  const text = htmlToPlainText('<style>.x{}</style><p>Hello&nbsp;<b>world</b></p><script>alert(1)</script>');
  assert.equal(text, 'Hello world');
});

test('truncates large message views without mutating small messages', () => {
  assert.deepEqual(truncateText('small', 100), { text: 'small', truncated: false });
  const large = truncateText('x'.repeat(200), 100);
  assert.equal(large.truncated, true);
  assert.match(large.text, /afgekapt/);
});

test('sanitizes attachment filenames, media types, and content disposition', () => {
  assert.equal(safeFilename('../bad\r\nname.pdf'), '_badname.pdf');
  assert.equal(safeFilename('invoice\u202Efdp.exe'), 'invoice_fdp.exe');
  assert.equal(safeMediaType('application/pdf'), 'application/pdf');
  assert.equal(safeMediaType('text/html\r\nX-Evil: 1'), 'application/octet-stream');
  const header = contentDisposition("factuur € '1'.pdf");
  assert.doesNotMatch(header, /\r|\n/);
  assert.match(header, /filename\*=/);
  assert.match(header, /%27/);
});
