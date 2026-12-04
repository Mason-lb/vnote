import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { chatCompletionsUrl, createLlmService } from '../server/llm.js';
import { startFakeUpstream } from './helpers.js';

async function collect(iterable) {
  const chunks = [];
  let error = null;
  try {
    for await (const item of iterable) chunks.push(item);
  } catch (caught) {
    error = caught;
  }
  return { chunks, error };
}

test('chatCompletionsUrl handles the documented base URL variants', () => {
  assert.equal(
    chatCompletionsUrl('https://api.deepseek.com'),
    'https://api.deepseek.com/chat/completions',
  );
  assert.equal(
    chatCompletionsUrl('https://api.deepseek.com/'),
    'https://api.deepseek.com/chat/completions',
  );
  assert.equal(
    chatCompletionsUrl('https://api.deepseek.com/v1'),
    'https://api.deepseek.com/v1/chat/completions',
  );
  assert.equal(
    chatCompletionsUrl('https://api.deepseek.com/v1/chat/completions'),
    'https://api.deepseek.com/v1/chat/completions',
  );
  assert.throws(() => chatCompletionsUrl('   '), /配置/);
});

test('createLlmService streams from an OpenAI-compatible SSE endpoint', async () => {
  const upstream = await startFakeUpstream({ chunks: ['Hello', ' world'] });
  try {
    const service = createLlmService();
    const { chunks, error } = await collect(
      service.stream({
        apiKey: 'sk-test-key',
        baseUrl: upstream.baseUrl,
        model: 'deepseek-chat',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    assert.equal(error, null);
    assert.deepEqual(chunks, ['Hello', ' world']);

    assert.equal(upstream.requests.length, 1);
    const request = upstream.requests[0];
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/chat/completions');
    assert.equal(request.headers.authorization, 'Bearer sk-test-key');
    assert.deepEqual(JSON.parse(request.body), {
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      temperature: 0.7,
    });
  } finally {
    await upstream.close();
  }
});

test('malformed SSE frames are skipped without killing the stream', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(': keep-alive\n\n');
    res.write('data: not-json\n\n');
    res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const service = createLlmService();
    const { chunks, error } = await collect(
      service.stream({
        apiKey: 'sk-test',
        baseUrl: `http://127.0.0.1:${port}`,
        model: 'deepseek-chat',
        messages: [],
      }),
    );
    assert.equal(error, null);
    assert.deepEqual(chunks, ['ok']);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('upstream HTTP errors become LlmError without leaking the API key', async () => {
  const upstream = await startFakeUpstream({ status: 500 });
  try {
    const service = createLlmService();
    const { error } = await collect(
      service.stream({
        apiKey: 'sk-secret-key',
        baseUrl: upstream.baseUrl,
        model: 'deepseek-chat',
        messages: [],
      }),
    );
    assert.ok(error, 'the stream should fail');
    assert.equal(error.name, 'LlmError');
    assert.match(error.message, /HTTP 500/);
    assert.ok(!error.message.includes('sk-secret-key'));
    assert.equal(error.status, 500);
  } finally {
    await upstream.close();
  }
});

test('a JSON response instead of an SSE stream becomes an LlmError', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'quota exceeded' } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const service = createLlmService();
    const { error } = await collect(
      service.stream({
        apiKey: 'sk-test',
        baseUrl: `http://127.0.0.1:${port}`,
        model: 'deepseek-chat',
        messages: [],
      }),
    );
    assert.ok(error);
    assert.match(error.message, /非流式响应/);
    assert.match(error.message, /quota exceeded/);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('an upstream error frame becomes an LlmError after prior deltas', async () => {
  const upstream = await startFakeUpstream({ chunks: ['partial'], failAfter: 1 });
  try {
    const service = createLlmService();
    const { chunks, error } = await collect(
      service.stream({
        apiKey: 'sk-test',
        baseUrl: upstream.baseUrl,
        model: 'deepseek-chat',
        messages: [],
      }),
    );
    assert.deepEqual(chunks, ['partial']);
    assert.ok(error);
    assert.equal(error.name, 'LlmError');
    assert.match(error.message, /上游模型出错了/);
  } finally {
    await upstream.close();
  }
});

test('client aborts surface as AbortError and stop reading the stream', async () => {
  const upstream = await startFakeUpstream({ chunks: ['a', 'b', 'c'], delayMs: 150 });
  try {
    const service = createLlmService();
    const controller = new AbortController();
    const chunks = [];
    let caught = null;
    try {
      for await (const delta of service.stream({
        apiKey: 'sk-test',
        baseUrl: upstream.baseUrl,
        model: 'deepseek-chat',
        messages: [],
        signal: controller.signal,
      })) {
        chunks.push(delta);
        controller.abort();
      }
    } catch (error) {
      caught = error;
    }
    assert.deepEqual(chunks, ['a']);
    assert.ok(caught);
    assert.equal(caught.name, 'AbortError');
  } finally {
    await upstream.close();
  }
});
