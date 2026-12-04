import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTestServer } from './helpers.js';

const MB = 1024 * 1024;

function textResponse(body, { status = 200, contentType = 'text/html; charset=utf-8', headers = {} } = {}) {
  return new Response(body, { status, headers: { 'content-type': contentType, ...headers } });
}

function redirectResponse(location, status = 302) {
  return new Response(null, { status, headers: { location } });
}

function createFakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init, calls.length);
  };
  return { fetchImpl, calls };
}

async function withProxyServer(fakeFetch, fn) {
  const ctx = await startTestServer({ fetchImpl: fakeFetch.fetchImpl });
  try {
    return await fn(ctx);
  } finally {
    await ctx.dispose();
  }
}

function proxyPath(target) {
  return `/api/proxy?url=${encodeURIComponent(target)}`;
}

async function assertJsonError(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.contentType, /application\/json/, 'errors must never be HTML');
  assert.ok(response.data?.error, 'error message is present');
  if (code) assert.equal(response.data.code, code);
  assert.ok(!response.text.includes('<!doctype html'));
}

test('proxy fetches HTML text and preserves the upstream content-type', async () => {
  const fakeFetch = createFakeFetch(() =>
    textResponse('<html><body>Hello 世界</body></html>', {
      contentType: 'text/html; charset=utf-8',
    }),
  );
  await withProxyServer(fakeFetch, async (ctx) => {
    const target = 'https://example.com/article?id=1';
    const response = await ctx.get(proxyPath(target));
    assert.equal(response.status, 200);
    assert.match(response.contentType, /text\/html/);
    assert.ok(response.text.includes('Hello 世界'));

    assert.equal(fakeFetch.calls.length, 1);
    assert.equal(fakeFetch.calls[0].url, target);
    assert.equal(fakeFetch.calls[0].init.redirect, 'manual');
  });
});

test('proxy preserves XML/RSS and plain-text content types', async () => {
  const rss = '<?xml version="1.0"?><rss><channel><title>NPR</title></channel></rss>';
  const fakeFetch = createFakeFetch((url) => {
    if (url.includes('/rss')) {
      return textResponse(rss, { contentType: 'application/rss+xml; charset=utf-8' });
    }
    return textResponse('plain text', { contentType: 'text/plain' });
  });
  await withProxyServer(fakeFetch, async (ctx) => {
    const rssResponse = await ctx.get(proxyPath('https://feeds.npr.org/1001/rss.xml'));
    assert.equal(rssResponse.status, 200);
    assert.match(rssResponse.contentType, /application\/rss\+xml/);
    assert.ok(rssResponse.text.includes('<title>NPR</title>'));

    const textResponseResult = await ctx.get(proxyPath('https://example.com/notes.txt'));
    assert.equal(textResponseResult.status, 200);
    assert.match(textResponseResult.contentType, /text\/plain/);
    assert.equal(textResponseResult.text, 'plain text');
  });
});

test('proxy rejects invalid or missing urls', async () => {
  const fakeFetch = createFakeFetch(() => textResponse('should not happen'));
  await withProxyServer(fakeFetch, async (ctx) => {
    for (const target of [
      undefined,
      '',
      '   ',
      'not a url',
      'file:///etc/passwd',
      'ftp://example.com/a.txt',
      'javascript:alert(1)',
      'https://user:pass@example.com/secret',
    ]) {
      const response = await ctx.get(proxyPath(target ?? ''));
      assert.equal(response.status, 400, String(target));
      assert.match(response.contentType, /application\/json/, String(target));
      assert.ok(response.data.error, String(target));
    }
    assert.equal(fakeFetch.calls.length, 0, 'invalid urls never reach fetch');
  });
});

test('proxy blocks localhost and private addresses (including IPv6)', async () => {
  const fakeFetch = createFakeFetch(() => textResponse('should not happen'));
  await withProxyServer(fakeFetch, async (ctx) => {
    const blocked = [
      'http://localhost:8787/api/state',
      'http://127.0.0.1/',
      'http://127.1.2.3/',
      'http://0.0.0.0/',
      'http://10.0.0.5/',
      'http://172.16.0.1/',
      'http://172.31.255.255/',
      'http://192.168.1.20/',
      'http://169.254.169.254/latest/meta-data/',
      'http://100.64.0.1/',
      'http://sub.localhost/',
      'http://intranet-host/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:192.168.1.1]/',
      'http://[fd00::1]/',
    ];
    for (const target of blocked) {
      const response = await ctx.get(proxyPath(target));
      assert.equal(response.status, 400, target);
      assert.equal(response.data.code, 'blocked_host', target);
      assert.match(response.contentType, /application\/json/, target);
    }
    assert.equal(fakeFetch.calls.length, 0, 'blocked hosts never reach fetch');
  });
});

test('proxy reports upstream HTTP errors and non-text content as JSON', async () => {
  const fakeFetch = createFakeFetch((url) => {
    if (url.includes('missing')) return textResponse('gone', { status: 404 });
    if (url.includes('image')) return new Response('fake-binary', { headers: { 'content-type': 'image/png' } });
    return textResponse('ok');
  });
  await withProxyServer(fakeFetch, async (ctx) => {
    await assertJsonError(await ctx.get(proxyPath('https://example.com/missing')), 502, 'proxy_http');
    await assertJsonError(await ctx.get(proxyPath('https://example.com/image')), 415, 'unsupported_content_type');
  });
});

test('proxy enforces the 2 MB response cap', async () => {
  const fakeFetch = createFakeFetch((url) => {
    if (url.includes('declared')) {
      return textResponse('tiny', { headers: { 'content-length': String(3 * MB) } });
    }
    return textResponse('a'.repeat(2 * MB + 16), { contentType: 'text/plain' });
  });
  await withProxyServer(fakeFetch, async (ctx) => {
    await assertJsonError(await ctx.get(proxyPath('https://example.com/declared')), 413, 'too_large');
    await assertJsonError(await ctx.get(proxyPath('https://example.com/huge')), 413, 'too_large');
  });
});

test('proxy follows public redirects and re-validates every hop', async () => {
  const fakeFetch = createFakeFetch((url) => {
    if (url === 'https://example.com/old') {
      return redirectResponse('https://example.com/new', 301);
    }
    if (url.startsWith('https://example.com/new')) {
      return textResponse('<html>redirect target</html>');
    }
    if (url === 'https://example.com/evil') {
      return redirectResponse('http://127.0.0.1:8787/api/state');
    }
    throw new Error(`unexpected url: ${url}`);
  });
  await withProxyServer(fakeFetch, async (ctx) => {
    const followed = await ctx.get(proxyPath('https://example.com/old'));
    assert.equal(followed.status, 200);
    assert.ok(followed.text.includes('redirect target'));
    assert.equal(fakeFetch.calls.length, 2);

    const blocked = await ctx.get(proxyPath('https://example.com/evil'));
    await assertJsonError(blocked, 400, 'blocked_host');
  });
});

test('proxy fails fast on redirect loops and network errors', async () => {
  const loopFetch = createFakeFetch(() => redirectResponse('https://example.com/loop'));
  await withProxyServer(loopFetch, async (ctx) => {
    await assertJsonError(
      await ctx.get(proxyPath('https://example.com/loop')),
      502,
      'proxy_redirect',
    );
  });

  const networkFetch = createFakeFetch(() => {
    throw new Error('dns failed');
  });
  await withProxyServer(networkFetch, async (ctx) => {
    await assertJsonError(
      await ctx.get(proxyPath('https://example.com/down')),
      502,
      'proxy_network',
    );
  });

  const timeoutFetch = createFakeFetch(() => {
    throw new DOMException('timeout', 'TimeoutError');
  });
  await withProxyServer(timeoutFetch, async (ctx) => {
    await assertJsonError(
      await ctx.get(proxyPath('https://example.com/slow')),
      504,
      'proxy_timeout',
    );
  });
});

test('proxy decodes non-UTF-8 charsets when declared', async () => {
  // "你好" encoded as GBK bytes, declared in the content-type.
  const gbkBytes = Uint8Array.from([0xc4, 0xe3, 0xba, 0xc3]);
  const fakeFetch = createFakeFetch(
    () =>
      new Response(gbkBytes, {
        headers: { 'content-type': 'text/plain; charset=gbk' },
      }),
  );
  await withProxyServer(fakeFetch, async (ctx) => {
    const response = await ctx.get(proxyPath('https://example.com/gbk.txt'));
    assert.equal(response.status, 200);
    assert.equal(response.text, '你好');
  });
});
