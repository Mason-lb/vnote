import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLlmService } from '../server/llm.js';
import { startTestServer } from './helpers.js';

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * Fake external fetch for the translate route: MyMemory + OpenAI-compatible
 * non-streaming chat completions. No real network is ever touched.
 */
function createFakeFetch({ mymemory = {}, llm = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    calls.push({ url: target, init });
    if (target.includes('api.mymemory.translated.net')) {
      if (mymemory.error) throw new Error('mymemory network down');
      if (mymemory.status && mymemory.status !== 200) {
        return new Response('upstream error', { status: mymemory.status });
      }
      return jsonResponse({
        responseData: { translatedText: mymemory.text ?? '你好' },
      });
    }
    if (target.includes('/chat/completions')) {
      if (llm.error) throw new Error('llm network down');
      if (llm.status && llm.status !== 200) {
        return jsonResponse({ error: { message: 'invalid key' } }, llm.status);
      }
      return jsonResponse({
        choices: [{ message: { content: llm.content ?? '你好（AI）' } }],
      });
    }
    throw new Error(`unexpected url: ${target}`);
  };
  return { fetchImpl, calls };
}

async function withTranslateServer(fakeFetch, fn) {
  const ctx = await startTestServer({
    fetchImpl: fakeFetch.fetchImpl,
    llmService: createLlmService({ fetchImpl: fakeFetch.fetchImpl }),
  });
  try {
    return await fn(ctx);
  } finally {
    await ctx.dispose();
  }
}

test('POST /api/translate uses MyMemory first', async () => {
  const fakeFetch = createFakeFetch({ mymemory: { text: '你好，世界' } });
  await withTranslateServer(fakeFetch, async (ctx) => {
    const response = await ctx.post('/api/translate', { text: 'hello world' });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data, { translation: '你好，世界', source: 'mymemory' });

    assert.equal(fakeFetch.calls.length, 1, 'no LLM call when MyMemory works');
    const { url, init } = fakeFetch.calls[0];
    assert.match(url, /^https:\/\/api\.mymemory\.translated\.net\/get\?/);
    assert.ok(url.includes('langpair=en%7Czh-CN'));
    assert.ok(url.includes(`q=${encodeURIComponent('hello world')}`));
    assert.equal(init.method, undefined);
  });
});

test('POST /api/translate validates text length and type', async () => {
  const fakeFetch = createFakeFetch();
  await withTranslateServer(fakeFetch, async (ctx) => {
    for (const body of [{}, { text: '' }, { text: '   ' }, { text: 42 }, { text: null }]) {
      const response = await ctx.post('/api/translate', body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.contentType, /application\/json/);
      assert.ok(response.data.error);
    }
    const tooLong = await ctx.post('/api/translate', { text: 'a'.repeat(2001) });
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.data.code, 'invalid_text');
    assert.equal(fakeFetch.calls.length, 0, 'invalid input never hits the network');

    // Exactly 2000 characters is allowed.
    const maxed = await ctx.post('/api/translate', { text: 'a'.repeat(2000) });
    assert.equal(maxed.status, 200);
  });
});

test('translate keeps line breaks from the upstream translation', async () => {
  const fakeFetch = createFakeFetch({ mymemory: { text: '第一行\n第二行' } });
  await withTranslateServer(fakeFetch, async (ctx) => {
    const response = await ctx.post('/api/translate', {
      text: 'first line\nsecond line',
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.translation, '第一行\n第二行');
  });
});

test('translate falls back to DeepSeek when MyMemory is over quota', async () => {
  const fakeFetch = createFakeFetch({
    mymemory: { text: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY' },
    llm: { content: '你好（AI 翻译）' },
  });
  await withTranslateServer(fakeFetch, async (ctx) => {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-translate-secret' } });
    const response = await ctx.post('/api/translate', { text: 'hello' });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data, { translation: '你好（AI 翻译）', source: 'deepseek' });

    assert.equal(fakeFetch.calls.length, 2);
    const llmCall = fakeFetch.calls[1];
    assert.match(llmCall.url, /\/chat\/completions$/);
    assert.equal(llmCall.init.headers.Authorization, 'Bearer sk-translate-secret');
    const body = JSON.parse(llmCall.init.body);
    assert.equal(body.stream, false);
    assert.equal(body.messages.at(-1).content, 'hello');

    const state = await ctx.get('/api/state');
    const exported = await ctx.get('/api/export');
    for (const text of [response.text, state.text, exported.text]) {
      assert.ok(!text.includes('sk-translate-secret'), 'the API key never leaks');
    }
  });
});

test('translate falls back to DeepSeek when MyMemory HTTP fails', async () => {
  const fakeFetch = createFakeFetch({ mymemory: { status: 500 }, llm: { content: '译文' } });
  await withTranslateServer(fakeFetch, async (ctx) => {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test' } });
    const response = await ctx.post('/api/translate', { text: 'hello' });
    assert.equal(response.status, 200);
    assert.equal(response.data.source, 'deepseek');
  });
});

test('translate answers 502 when both providers fail and no key is configured', async () => {
  const fakeFetch = createFakeFetch({ mymemory: { error: true } });
  await withTranslateServer(fakeFetch, async (ctx) => {
    const response = await ctx.post('/api/translate', { text: 'hello' });
    assert.equal(response.status, 502);
    assert.match(response.contentType, /application\/json/);
    assert.equal(response.data.code, 'translate_failed');
    assert.ok(!response.text.includes('<html'));
  });
});

test('translate answers 502 when DeepSeek also fails', async () => {
  const fakeFetch = createFakeFetch({
    mymemory: { status: 429 },
    llm: { status: 500 },
  });
  await withTranslateServer(fakeFetch, async (ctx) => {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test' } });
    const response = await ctx.post('/api/translate', { text: 'hello' });
    assert.equal(response.status, 502);
    assert.equal(response.data.code, 'translate_failed');
  });
});
