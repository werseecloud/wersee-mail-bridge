import assert from 'node:assert/strict';
import test from 'node:test';
import { BodyTooLargeError, readJsonBody, readTextBody } from '../lib/http.mjs';

test('reads bounded request bodies and parses JSON', async () => {
  const request = new Request('https://example.test/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ok: true }),
  });
  assert.deepEqual(await readJsonBody(request, 128), { ok: true });
});

test('rejects an oversized declared Content-Length before consuming the body', async () => {
  const request = new Request('https://example.test/api', {
    method: 'POST',
    headers: { 'Content-Length': '1000' },
    body: 'small',
  });
  await assert.rejects(() => readTextBody(request, 10), BodyTooLargeError);
});

test('rejects a streaming request that exceeds the byte limit without Content-Length', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('12345'));
      controller.enqueue(new TextEncoder().encode('67890'));
      controller.close();
    },
  });
  const request = new Request('https://example.test/api', {
    method: 'POST',
    body: stream,
    duplex: 'half',
  });
  await assert.rejects(() => readTextBody(request, 9), BodyTooLargeError);
});
