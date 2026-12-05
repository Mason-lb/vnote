import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  createFakeDictionaryService,
  createFakeLlmService,
  startTestServer,
} from './helpers.js';

let ctx;
let dictionaryService;
let llmService;

beforeEach(async () => {
  dictionaryService = createFakeDictionaryService();
  llmService = createFakeLlmService();
  ctx = await startTestServer({ dictionaryService, llmService });
});

afterEach(async () => {
  await ctx.dispose();
});

test('GET /api/health returns the documented payload', async () => {
  const response = await ctx.get('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(response.data, { ok: true, name: 'vnote', version: '1.4.0' });
});

test('GET /api/state starts empty with masked default settings', async () => {
  const response = await ctx.get('/api/state');
  assert.equal(response.status, 200);
  assert.deepEqual(response.data, {
    groups: [],
    words: [],
    counts: { all: 0, inbox: 0, done: 0, groups: {} },
    settings: {
      llm: {
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-chat',
        hasApiKey: false,
        apiKeySource: 'none',
      },
    },
  });
});

test('groups can be created, renamed, validated and deleted', async () => {
  const created = await ctx.post('/api/groups', { name: '  雅思  ' });
  assert.equal(created.status, 201);
  assert.match(created.data.id, /^grp_/);
  assert.equal(created.data.name, '雅思');
  assert.ok(!Number.isNaN(Date.parse(created.data.createdAt)));

  const duplicate = await ctx.post('/api/groups', { name: '雅思' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.code, 'group_exists');

  const ielts = await ctx.post('/api/groups', { name: 'IELTS' });
  assert.equal(ielts.status, 201);
  assert.equal((await ctx.post('/api/groups', { name: 'ielts' })).status, 409);

  for (const badBody of [{}, { name: '' }, { name: '   ' }, { name: 42 }, { name: 'x'.repeat(25) }]) {
    assert.equal((await ctx.post('/api/groups', badBody)).status, 400);
  }

  const renamed = await ctx.patch(`/api/groups/${created.data.id}`, { name: '雅思词汇' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.name, '雅思词汇');
  assert.equal((await ctx.patch(`/api/groups/${created.data.id}`, { name: 'IELTS' })).status, 409);
  assert.equal((await ctx.patch('/api/groups/grp_missing', { name: '不存在' })).status, 404);

  const wordResponse = await ctx.post('/api/words', {
    term: 'serendipity',
    groupIds: [created.data.id],
  });
  const wordId = wordResponse.data.word.id;
  assert.deepEqual((await ctx.del(`/api/groups/${created.data.id}`)).data, { ok: true });

  const detail = await ctx.get(`/api/words/${wordId}`);
  assert.deepEqual(detail.data.groupIds, []);
  const state = await ctx.get('/api/state');
  assert.equal(state.data.words.length, 1, 'deleting a group must never delete words');
  assert.equal(state.data.groups.length, 1);
  assert.deepEqual(state.data.counts.groups, { [ielts.data.id]: { inbox: 0, done: 0 } });
  assert.equal((await ctx.del('/api/groups/grp_missing')).status, 404);
});

test('words: create, validation, case-insensitive dedupe and group merge', async () => {
  const group = (await ctx.post('/api/groups', { name: '雅思' })).data;
  const created = await ctx.post('/api/words', {
    term: '  serendipity ',
    groupIds: [group.id, 'grp_unknown'],
    note: 'from a novel, p.42',
    context: 'A fortunate stroke of serendipity.',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.created, true);
  const word = created.data.word;
  assert.match(word.id, /^wrd_/);
  assert.equal(word.term, 'serendipity');
  assert.equal(word.status, 'learning');
  assert.deepEqual(word.groupIds, [group.id], 'unknown group ids are ignored');
  assert.equal(word.note, 'from a novel, p.42');
  assert.equal(word.context, 'A fortunate stroke of serendipity.');
  assert.equal(word.dictionaryStatus, 'idle');
  assert.equal(word.dictionary, null);
  assert.deepEqual(word.chat, []);
  assert.equal(word.masteredAt, null);
  assert.equal(word.phonetic, '');
  assert.equal(word.preview, '');
  assert.equal(word.notePreview, 'from a novel, p.42');
  assert.equal(word.hasDictionary, false);
  assert.equal(word.hasChat, false);

  const duplicate = await ctx.post('/api/words', { term: 'Serendipity' });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.created, false);
  assert.equal(duplicate.data.word.id, word.id);

  const merged = await ctx.post('/api/words', {
    term: 'SERENDIPITY',
    groupIds: [group.id],
    note: 'second note',
    context: 'second context',
  });
  assert.equal(merged.status, 200);
  assert.equal(merged.data.created, false);
  assert.deepEqual(merged.data.word.groupIds, [group.id]);
  // New note/context text from the add dialog is appended, never dropped.
  assert.equal(merged.data.word.note, 'from a novel, p.42\n\nsecond note');
  assert.equal(
    merged.data.word.context,
    'A fortunate stroke of serendipity.\n\nsecond context',
  );
  // Re-sending the same note/context is a no-op (only genuinely new text is added).
  const repeat = await ctx.post('/api/words', { term: 'serendipity', note: 'second note' });
  assert.equal(repeat.data.word.note, 'from a novel, p.42\n\nsecond note');

  for (const badBody of [{}, { term: '' }, { term: '   ' }, { term: 7 }, { term: 'x'.repeat(81) }]) {
    assert.equal((await ctx.post('/api/words', badBody)).status, 400, JSON.stringify(badBody));
  }

  const state = await ctx.get('/api/state');
  assert.equal(state.data.words.length, 1);
  assert.equal(state.data.counts.all, 1);
  assert.equal(state.data.counts.inbox, 1);
  assert.equal(state.data.counts.done, 0);
});

test('GET /api/words/:id returns WordDetail while /api/state stays summary-only', async () => {
  const created = await ctx.post('/api/words', { term: 'ephemeral', note: 'note text' });
  const id = created.data.word.id;

  const detail = await ctx.get(`/api/words/${id}`);
  assert.equal(detail.status, 200);
  for (const key of [
    'id',
    'term',
    'status',
    'groupIds',
    'phonetic',
    'preview',
    'notePreview',
    'hasDictionary',
    'hasChat',
    'createdAt',
    'updatedAt',
    'masteredAt',
    'note',
    'context',
    'dictionaryStatus',
    'dictionaryError',
    'dictionary',
    'chat',
  ]) {
    assert.ok(key in detail.data, `WordDetail should include ${key}`);
  }

  const state = await ctx.get('/api/state');
  const summary = state.data.words[0];
  for (const key of [
    'id',
    'term',
    'status',
    'groupIds',
    'phonetic',
    'preview',
    'notePreview',
    'hasDictionary',
    'hasChat',
    'createdAt',
    'updatedAt',
    'masteredAt',
  ]) {
    assert.ok(key in summary, `WordSummary should include ${key}`);
  }
  for (const key of ['note', 'context', 'dictionary', 'chat', 'dictionaryStatus']) {
    assert.ok(!(key in summary), `WordSummary must not include ${key}`);
  }

  assert.equal((await ctx.get('/api/words/wrd_missing')).status, 404);
});

test('PATCH /api/words/:id updates fields and keeps masteredAt consistent', async () => {
  const group = (await ctx.post('/api/groups', { name: '写作' })).data;
  const created = await ctx.post('/api/words', { term: 'lucid' });
  const id = created.data.word.id;

  const patched = await ctx.patch(`/api/words/${id}`, {
    term: 'lucid',
    note: 'clear and easy to understand',
    context: 'a lucid explanation',
    groupIds: [group.id],
    status: 'mastered',
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.note, 'clear and easy to understand');
  assert.equal(patched.data.context, 'a lucid explanation');
  assert.deepEqual(patched.data.groupIds, [group.id]);
  assert.equal(patched.data.status, 'mastered');
  assert.ok(patched.data.masteredAt);
  assert.equal(patched.data.notePreview, 'clear and easy to understand');

  const back = await ctx.patch(`/api/words/${id}`, { status: 'learning' });
  assert.equal(back.data.status, 'learning');
  assert.equal(back.data.masteredAt, null);

  const other = (await ctx.post('/api/words', { term: 'clear' })).data.word;
  assert.equal((await ctx.patch(`/api/words/${id}`, { term: 'clear' })).status, 409);
  assert.equal((await ctx.patch(`/api/words/${id}`, { term: 'clear' })).data.code, 'term_exists');
  await ctx.patch(`/api/words/${id}`, { term: 'Lucid' });
  assert.equal((await ctx.get(`/api/words/${other.id}`)).data.term, 'clear');

  assert.equal((await ctx.patch(`/api/words/${id}`, { status: 'unknown' })).status, 400);
  assert.equal((await ctx.patch(`/api/words/${id}`, { note: 42 })).status, 400);
  assert.equal((await ctx.patch(`/api/words/${id}`, { groupIds: 'nope' })).status, 400);
  assert.equal((await ctx.patch('/api/words/wrd_missing', { note: 'x' })).status, 404);

  const replaced = await ctx.patch(`/api/words/${id}`, { groupIds: [] });
  assert.deepEqual(replaced.data.groupIds, []);
});

test('DELETE /api/words/:id removes the word', async () => {
  const created = await ctx.post('/api/words', { term: 'obsolete' });
  const id = created.data.word.id;
  const removed = await ctx.del(`/api/words/${id}`);
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data, { ok: true });
  assert.equal((await ctx.get(`/api/words/${id}`)).status, 404);
  assert.equal((await ctx.del(`/api/words/${id}`)).status, 404);
  const state = await ctx.get('/api/state');
  assert.equal(state.data.words.length, 0);
  assert.equal(state.data.counts.all, 0);
});

test('POST /api/words/:id/enrich fills dictionary fields and updates the summary', async () => {
  const created = await ctx.post('/api/words', { term: 'serendipity' });
  const id = created.data.word.id;

  const response = await ctx.post(`/api/words/${id}/enrich`);
  assert.equal(response.status, 200);
  const word = response.data.word;
  assert.equal(word.dictionaryStatus, 'ready');
  assert.equal(word.dictionaryError, '');
  assert.equal(word.hasDictionary, true);
  assert.equal(word.phonetic, '/ˌserənˈdɪpəti/');
  assert.ok(word.preview.startsWith('The occurrence of events'));
  assert.equal(word.dictionary.word, 'serendipity');
  assert.ok(Array.isArray(word.dictionary.meanings));

  const state = await ctx.get('/api/state');
  assert.equal(state.data.words[0].hasDictionary, true);
  assert.equal(state.data.words[0].phonetic, '/ˌserənˈdɪpəti/');
  assert.equal(state.data.words[0].preview, word.preview);

  // Re-fetching is allowed (refresh).
  const again = await ctx.post(`/api/words/${id}/enrich`);
  assert.equal(again.status, 200);
  assert.equal(dictionaryService.calls.length, 2);
});

test('POST /api/words/:id/enrich failures answer 502 and never lose the word', async () => {
  const failingCtx = await startTestServer({
    dictionaryService: createFakeDictionaryService({
      failWith: new Error('词典服务暂时不可用，请稍后重试。'),
    }),
  });
  try {
    const created = await failingCtx.post('/api/words', { term: 'obscure', note: 'keep this note' });
    const id = created.data.word.id;
    const response = await failingCtx.post(`/api/words/${id}/enrich`);
    assert.equal(response.status, 502);
    assert.equal(response.data.error, '词典服务暂时不可用，请稍后重试。');
    assert.equal(response.data.word.dictionaryStatus, 'error');
    assert.equal(response.data.word.dictionaryError, '词典服务暂时不可用，请稍后重试。');
    assert.equal(response.data.word.note, 'keep this note');

    const detail = await failingCtx.get(`/api/words/${id}`);
    assert.equal(detail.data.note, 'keep this note');
    assert.equal(detail.data.dictionary, null);
  } finally {
    await failingCtx.dispose();
  }
});

test('settings are masked, persisted, validated and never expose the key', async () => {
  let response = await ctx.put('/api/settings', {
    llm: {
      apiKey: 'sk-test-secret',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(response.data.llm, {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    hasApiKey: true,
    apiKeySource: 'settings',
  });
  assert.ok(!('apiKey' in response.data.llm));
  assert.ok(!response.text.includes('sk-test-secret'));

  // Omitted fields keep their value; an empty apiKey string keeps the saved key.
  response = await ctx.put('/api/settings', { llm: { apiKey: '', model: 'deepseek-reasoner' } });
  assert.equal(response.data.llm.model, 'deepseek-reasoner');
  assert.equal(response.data.llm.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(response.data.llm.hasApiKey, true);

  assert.equal((await ctx.put('/api/settings', { llm: { baseUrl: 'ftp://example.com' } })).status, 400);
  assert.equal((await ctx.put('/api/settings', { llm: { baseUrl: 'not-a-url' } })).status, 400);
  assert.equal((await ctx.put('/api/settings', { llm: { baseUrl: '' } })).status, 400);
  assert.equal((await ctx.put('/api/settings', { llm: { model: '   ' } })).status, 400);
  assert.equal((await ctx.put('/api/settings', { llm: 'nope' })).status, 400);
  assert.equal((await ctx.put('/api/settings', 'nope')).status, 400);

  response = await ctx.put('/api/settings', { llm: { clearApiKey: true } });
  assert.equal(response.data.llm.hasApiKey, false);
  assert.equal(response.data.llm.apiKeySource, 'none');

  const state = await ctx.get('/api/state');
  assert.ok(!state.text.includes('sk-test-secret'));
});

test('settings report an env API key without exposing it', async () => {
  const envCtx = await startTestServer({ env: { DEEPSEEK_API_KEY: 'sk-env-secret' } });
  try {
    const settings = await envCtx.get('/api/settings');
    assert.deepEqual(settings.data.llm, {
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      hasApiKey: true,
      apiKeySource: 'env',
    });
    assert.ok(!settings.text.includes('sk-env-secret'));

    await envCtx.put('/api/settings', { llm: { apiKey: 'sk-settings-secret' } });
    const after = await envCtx.get('/api/settings');
    assert.equal(after.data.llm.apiKeySource, 'settings');
    assert.ok(!after.text.includes('sk-settings-secret'));

    await envCtx.put('/api/settings', { llm: { clearApiKey: true } });
    assert.equal((await envCtx.get('/api/settings')).data.llm.apiKeySource, 'env');
  } finally {
    await envCtx.dispose();
  }
});

test('GET /api/export is an attachment with full data and no API key', async () => {
  await ctx.put('/api/settings', { llm: { apiKey: 'sk-export-secret' } });
  const group = (await ctx.post('/api/groups', { name: '雅思' })).data;
  const created = await ctx.post('/api/words', {
    term: 'serendipity',
    groupIds: [group.id],
    note: 'keep me',
    context: 'a context sentence',
  });
  await ctx.post(`/api/words/${created.data.word.id}/enrich`);

  const response = await ctx.get('/api/export');
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get('content-disposition') ?? '',
    /^attachment; filename="vnote-learning-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.json"$/,
  );
  const payload = JSON.parse(response.text);
  assert.equal(payload.format, 'vnote.learning');
  assert.equal(payload.formatVersion, 1);
  assert.equal(payload.appVersion, '1.4.0');
  assert.equal(payload.version, 1);
  assert.deepEqual(payload.counts, { groups: 1, words: 1, mastered: 0, notes: 1, chats: 0 });
  assert.equal(payload.groups.length, 1);
  assert.equal(payload.words.length, 1);
  assert.equal(payload.words[0].note, 'keep me');
  assert.equal(payload.words[0].context, 'a context sentence');
  assert.ok(payload.words[0].dictionary);
  assert.deepEqual(payload.words[0].chat, []);
  assert.equal(payload.settings.llm.baseUrl, 'https://api.deepseek.com');
  assert.ok(!('apiKey' in payload.settings.llm));
  assert.ok(!response.text.includes('sk-export-secret'));
});

test('POST /api/import replaces learning records and preserves settings', async () => {
  await ctx.put('/api/settings', { llm: { apiKey: 'sk-import-secret', model: 'deepseek-chat' } });
  const group = (await ctx.post('/api/groups', { name: '雅思' })).data;
  const created = await ctx.post('/api/words', {
    term: 'serendipity',
    groupIds: [group.id],
    note: 'keep me',
    context: 'a context sentence',
  });
  await ctx.post(`/api/words/${created.data.word.id}/enrich`);
  const exported = JSON.parse((await ctx.get('/api/export')).text);

  const importedGroup = { ...group, id: 'grp_imported', name: '雅思词汇' };
  const payload = {
    format: 'vnote.learning',
    formatVersion: 1,
    groups: [importedGroup],
    words: [
      {
        ...exported.words[0],
        id: 'wrd_imported',
        term: 'ephemeral',
        groupIds: ['grp_imported'],
        status: 'mastered',
        note: 'imported note',
      },
    ],
  };
  const response = await ctx.post('/api/import', payload);
  assert.equal(response.status, 200);
  assert.deepEqual(response.data, { ok: true, groups: 1, words: 1 });

  const state = await ctx.get('/api/state');
  assert.equal(state.data.groups[0].name, '雅思词汇');
  assert.equal(state.data.words[0].term, 'ephemeral');
  assert.equal(state.data.words[0].status, 'mastered');
  const detail = await ctx.get('/api/words/wrd_imported');
  assert.equal(detail.data.note, 'imported note');
  assert.equal(detail.data.groupIds[0], 'grp_imported');
  assert.equal(detail.data.dictionary.word, 'serendipity');
  assert.equal(state.data.settings.llm.model, 'deepseek-chat');
  assert.equal(state.data.settings.llm.hasApiKey, true);

  const invalid = await ctx.post('/api/import', { ...payload, format: 'other' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.code, 'invalid_backup_format');
  const tooNew = await ctx.post('/api/import', { ...payload, formatVersion: 2 });
  assert.equal(tooNew.status, 400);
  const missing = await ctx.post('/api/import', { format: 'vnote.learning' });
  assert.equal(missing.status, 400);
});

test('DELETE /api/words/:id/chat clears history and returns WordDetail', async () => {
  await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });
  const created = await ctx.post('/api/words', { term: 'lucid' });
  const id = created.data.word.id;

  const chat = await ctx.post(`/api/words/${id}/chat`, { message: '解释一下' });
  assert.equal(chat.status, 200);
  assert.equal((await ctx.get(`/api/words/${id}`)).data.chat.length, 2);

  const cleared = await ctx.del(`/api/words/${id}/chat`);
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.data.chat, []);
  assert.equal(cleared.data.hasChat, false);
  assert.equal((await ctx.del('/api/words/wrd_missing/chat')).status, 404);
});

test('invalid JSON bodies and unknown routes answer JSON errors', async () => {
  const invalid = await ctx.request('POST', '/api/words', undefined, {
    body: '{not json',
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.code, 'invalid_json');

  const unknownApi = await ctx.get('/api/does-not-exist');
  assert.equal(unknownApi.status, 404);
  assert.match(unknownApi.contentType, /application\/json/);
  assert.ok(unknownApi.data.error);

  const unknownPost = await ctx.post('/api/does-not-exist', {});
  assert.equal(unknownPost.status, 404);
  assert.match(unknownPost.contentType, /application\/json/);

  const unknownRoot = await ctx.post('/not-an-api-route', {});
  assert.equal(unknownRoot.status, 404);
  assert.match(unknownRoot.contentType, /application\/json/);
});
