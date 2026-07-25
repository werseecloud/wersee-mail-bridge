import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadToBase64, openDownloadStream } from '../lib/resend-api.mjs';

test('download helper rejects non-HTTPS and unapproved hosts before fetching', async () => {
  await assert.rejects(
    downloadToBase64('http://inbound-cdn.resend.com/file', 100),
    /must use HTTPS/,
  );
  await assert.rejects(
    downloadToBase64('https://resend.com.evil.example/file', 100),
    /not approved/,
  );
  await assert.rejects(
    downloadToBase64('https://evil.example/file', 100),
    /not approved/,
  );
});

test('download helper refuses an exhausted byte budget', async () => {
  await assert.rejects(
    downloadToBase64('https://inbound-cdn.resend.com/file', 0),
    /size limit is exhausted/,
  );
});


test('streams trusted downloads without buffering the function response', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('hello '));
      controller.enqueue(new TextEncoder().encode('world'));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/plain' } });
  try {
    const opened = await openDownloadStream('https://inbound-cdn.resend.com/file', 100);
    assert.equal(opened.declaredByteLength, null);
    assert.equal(opened.contentType, 'text/plain');
    assert.equal(await new Response(opened.body).text(), 'hello world');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('enforces declared and streamed download byte limits', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('too large', { headers: { 'Content-Length': '1000' } });
    await assert.rejects(
      openDownloadStream('https://inbound-cdn.resend.com/file', 10),
      /exceeds configured size limit/,
    );

    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('12345'));
        controller.enqueue(new TextEncoder().encode('67890'));
        controller.close();
      },
    }));
    const opened = await openDownloadStream('https://inbound-cdn.resend.com/file', 9);
    await assert.rejects(new Response(opened.body).arrayBuffer(), /exceeds configured size limit/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
