import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLlmService } from '../server/llm.js';
import {
  createFakeLlmService,
  parseSseText,
  sleep,
  startFakeUpstream,
  startTestServer,
} from './helpers.js';

test('chat without an API key returns the documented 400 JSON', async () => {
  const ctx = await startTestServer();
  try {
    const word = (await ctx.post('/api/words', { term: 'lucid' })).data.word;
    const response = await ctx.post(`/api/words/${word.id}/chat`, { message: '解释一下' });
    assert.equal(response.status, 400);
    assert.match(response.contentType, /application\/json/);
    assert.deepEqual(response.data, {
      error: '还没有配置 DeepSeek API Key，请先在设置中填写。',
      code: 'missing_api_key',
    });
    assert.deepEqual((await ctx.get(`/api/words/${word.id}`)).data.chat, []);
  } finally {
    await ctx.dispose();
  }
});

test('chat validates the word and the message before streaming', async () => {
  const ctx = await startTestServer();
  try {
    assert.equal((await ctx.post('/api/words/wrd_missing/chat', { message: 'hi' })).status, 404);

    const word = (await ctx.post('/api/words', { term: 'lucid' })).data.word;
    for (const body of [{}, { message: '' }, { message: '   ' }, { message: 42 }]) {
      const response = await ctx.post(`/api/words/${word.id}/chat`, body);
      assert.equal(response.status, 400);
      assert.equal(response.data.code, 'invalid_message');
    }
    const tooLong = await ctx.post(`/api/words/${word.id}/chat`, { message: 'x'.repeat(4001) });
    assert.equal(tooLong.status, 400);
  } finally {
    await ctx.dispose();
  }
});

test('chat streams SSE deltas and persists both messages', async () => {
  const llmService = createFakeLlmService({
    chunks: ['Serendipity ', 'means ', 'a happy accident.'],
  });
  const ctx = await startTestServer({ llmService });
  try {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });
    const word = (
      await ctx.post('/api/words', { term: 'serendipity', note: 'from a novel' })
    ).data.word;

    const response = await ctx.post(`/api/words/${word.id}/chat`, { message: '解释这个单词' });
    assert.equal(response.status, 200);
    assert.match(response.contentType, /^text\/event-stream/);
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    assert.ok(!response.text.includes('sk-test-secret'), 'the API key must never leak');

    const events = parseSseText(response.text);
    assert.equal(events[0].type, 'start');
    assert.equal(events[0].userMessage.role, 'user');
    assert.equal(events[0].userMessage.content, '解释这个单词');
    assert.match(events[0].userMessage.id, /^msg_/);

    assert.deepEqual(
      events.filter((event) => event.type === 'delta').map((event) => event.content),
      ['Serendipity ', 'means ', 'a happy accident.'],
    );
    const done = events.at(-1);
    assert.equal(done.type, 'done');
    assert.equal(done.message.role, 'assistant');
    assert.equal(done.message.content, 'Serendipity means a happy accident.');
    assert.match(done.message.id, /^msg_/);

    const detail = await ctx.get(`/api/words/${word.id}`);
    assert.equal(detail.data.chat.length, 2);
    assert.equal(detail.data.hasChat, true);
    assert.equal(detail.data.chat[0].role, 'user');
    assert.equal(detail.data.chat[0].content, '解释这个单词');
    assert.equal(detail.data.chat[1].role, 'assistant');
    assert.equal(detail.data.chat[1].content, 'Serendipity means a happy accident.');

    const call = llmService.calls[0];
    assert.equal(call.apiKey, 'sk-test-secret');
    assert.equal(call.model, 'deepseek-chat');
    assert.equal(call.baseUrl, 'https://api.deepseek.com');
    assert.equal(call.messages[0].role, 'system');
    assert.match(call.messages[0].content, /serendipity/);
    assert.match(call.messages[0].content, /词典/);
    assert.match(call.messages[0].content, /from a novel/);
    assert.equal(call.messages.at(-1).role, 'user');
    assert.equal(call.messages.at(-1).content, '解释这个单词');
  } finally {
    await ctx.dispose();
  }
});

test('chat streams from a real OpenAI-compatible upstream and persists the answer', async () => {
  const upstream = await startFakeUpstream({ chunks: ['你', '好', '！'] });
  const ctx = await startTestServer({ llmService: createLlmService() });
  try {
    const word = (await ctx.post('/api/words', { term: 'lucid' })).data.word;
    await ctx.put('/api/settings', {
      llm: {
        apiKey: 'sk-upstream-secret',
        baseUrl: `${upstream.baseUrl}/v1`,
        model: 'deepseek-chat',
      },
    });

    const response = await ctx.post(`/api/words/${word.id}/chat`, { message: 'hello' });
    assert.equal(response.status, 200);
    const events = parseSseText(response.text);
    assert.equal(events[0].type, 'start');
    assert.equal(events.filter((event) => event.type === 'delta').length, 3);
    assert.equal(events.at(-1).type, 'done');
    assert.equal(events.at(-1).message.content, '你好！');

    assert.equal(upstream.requests.length, 1);
    const request = upstream.requests[0];
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/v1/chat/completions');
    assert.equal(request.headers.authorization, 'Bearer sk-upstream-secret');
    const body = JSON.parse(request.body);
    assert.equal(body.model, 'deepseek-chat');
    assert.equal(body.stream, true);
    assert.equal(body.temperature, 0.7);
    assert.equal(body.messages.at(-1).content, 'hello');
    assert.equal(body.messages[0].role, 'system');

    const detail = await ctx.get(`/api/words/${word.id}`);
    assert.equal(detail.data.chat.length, 2);
    assert.equal(detail.data.chat[1].content, '你好！');

    const exportResponse = await ctx.get('/api/export');
    for (const text of [response.text, exportResponse.text, (await ctx.get('/api/state')).text]) {
      assert.ok(!text.includes('sk-upstream-secret'), 'no response may contain the API key');
    }
  } finally {
    await ctx.dispose();
    await upstream.close();
  }
});

test('an upstream failure mid-stream emits an error event and keeps only the user message', async () => {
  const llmService = createFakeLlmService({ chunks: ['半句'], failAfter: 1 });
  const ctx = await startTestServer({ llmService });
  try {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });
    const word = (await ctx.post('/api/words', { term: 'lucid' })).data.word;

    const response = await ctx.post(`/api/words/${word.id}/chat`, { message: '解释' });
    assert.equal(response.status, 200);
    const events = parseSseText(response.text);
    assert.equal(events[0].type, 'start');
    assert.deepEqual(
      events.filter((event) => event.type === 'delta').map((event) => event.content),
      ['半句'],
    );
    const errorEvent = events.find((event) => event.type === 'error');
    assert.ok(errorEvent, 'an error event is emitted');
    assert.ok(typeof errorEvent.error === 'string' && errorEvent.error.length > 0);
    assert.ok(!events.some((event) => event.type === 'done'));

    const detail = await ctx.get(`/api/words/${word.id}`);
    assert.equal(detail.data.chat.length, 1);
    assert.equal(detail.data.chat[0].role, 'user');
  } finally {
    await ctx.dispose();
  }
});

test('a client abort stops the upstream request and persists only the user message', async () => {
  const llmService = createFakeLlmService({
    chunks: ['a', 'b', 'c', 'd'],
    delayMs: 150,
  });
  const ctx = await startTestServer({ llmService });
  try {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });
    const word = (await ctx.post('/api/words', { term: 'lucid' })).data.word;

    const controller = new AbortController();
    const response = await fetch(`${ctx.baseUrl}/api/words/${word.id}/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'hi' }),
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let received = '';
    try {
      while (!received.includes('"type":"delta"')) {
        const { value, done } = await reader.read();
        if (done) break;
        received += decoder.decode(value, { stream: true });
      }
    } finally {
      controller.abort();
      await reader.cancel().catch(() => {});
    }

    const deadline = Date.now() + 3000;
    while (!llmService.aborted && Date.now() < deadline) await sleep(25);
    assert.equal(llmService.aborted, true, 'the server aborted the upstream request');

    await sleep(100);
    const detail = await ctx.get(`/api/words/${word.id}`);
    assert.equal(detail.data.chat.length, 1);
    assert.equal(detail.data.chat[0].role, 'user');
  } finally {
    await ctx.dispose();
  }
});

test('chat history is capped at 200 messages and only the last 20 go upstream', async () => {
  const llmService = createFakeLlmService({ chunks: ['ok'] });
  const ctx = await startTestServer({ llmService });
  try {
    const created = await ctx.post('/api/words', { term: 'history' });
    const id = created.data.word.id;
    const word = ctx.store.getState().words.find((item) => item.id === id);
    const timestamp = new Date().toISOString();
    for (let index = 0; index < 200; index += 1) {
      word.chat.push({
        id: `msg_seed${index}`,
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: `msg-${index}`,
        at: timestamp,
      });
    }
    await ctx.store.save();
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });

    const response = await ctx.post(`/api/words/${id}/chat`, { message: 'last message' });
    assert.equal(response.status, 200);

    const call = llmService.calls[0];
    assert.equal(call.messages.length, 22, 'system + last 20 prior + new user message');
    assert.equal(call.messages[1].content, 'msg-180');
    assert.equal(call.messages.at(-1).content, 'last message');

    const detail = await ctx.get(`/api/words/${id}`);
    assert.equal(detail.data.chat.length, 200);
    assert.equal(detail.data.chat[0].content, 'msg-2');
    assert.equal(detail.data.chat.at(-1).role, 'assistant');
  } finally {
    await ctx.dispose();
  }
});
