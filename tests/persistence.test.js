import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createStore } from '../server/store.js';
import {
  createRecordingLogger,
  makeTempDir,
  removeTempDir,
  startTestServer,
} from './helpers.js';

test('words, notes, chats, dictionaries and settings survive a restart', async () => {
  const dataDir = await makeTempDir();
  try {
    let ctx = await startTestServer({ dataDir });
    const group = (await ctx.post('/api/groups', { name: '雅思' })).data;
    const created = (
      await ctx.post('/api/words', {
        term: 'serendipity',
        groupIds: [group.id],
        note: '来自小说第 42 页',
        context: 'A fortunate stroke of serendipity.',
      })
    ).data.word;
    await ctx.patch(`/api/words/${created.id}`, { status: 'mastered' });
    await ctx.post(`/api/words/${created.id}/enrich`);
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-persist-secret' } });
    const chat = await ctx.post(`/api/words/${created.id}/chat`, { message: '解释一下这个词' });
    assert.equal(chat.status, 200);
    await ctx.close();

    ctx = await startTestServer({ dataDir });
    try {
      const detail = await ctx.get(`/api/words/${created.id}`);
      assert.equal(detail.status, 200);
      assert.equal(detail.data.note, '来自小说第 42 页');
      assert.equal(detail.data.context, 'A fortunate stroke of serendipity.');
      assert.equal(detail.data.status, 'mastered');
      assert.ok(detail.data.masteredAt);
      assert.deepEqual(detail.data.groupIds, [group.id]);
      assert.equal(detail.data.dictionaryStatus, 'ready');
      assert.equal(detail.data.dictionary.word, 'serendipity');
      assert.equal(detail.data.chat.length, 2);
      assert.equal(detail.data.chat[0].role, 'user');
      assert.equal(detail.data.chat[1].role, 'assistant');

      const state = await ctx.get('/api/state');
      assert.equal(state.data.groups.length, 1);
      assert.equal(state.data.words.length, 1);
      assert.equal(state.data.counts.done, 1);
      assert.deepEqual(state.data.counts.groups[group.id], { inbox: 0, done: 1 });
      assert.equal(state.data.settings.llm.hasApiKey, true);
      assert.equal(state.data.settings.llm.apiKeySource, 'settings');
      assert.ok(!state.text.includes('sk-persist-secret'));
    } finally {
      await ctx.close();
    }
  } finally {
    await removeTempDir(dataDir);
  }
});

test('concurrent PATCHes are serialized and every note persists', async () => {
  const dataDir = await makeTempDir();
  try {
    let ctx = await startTestServer({ dataDir });
    const words = [];
    try {
      for (let index = 0; index < 12; index += 1) {
        const response = await ctx.post('/api/words', { term: `word-${index}` });
        words.push(response.data.word);
      }
      await Promise.all(
        words.map((word, index) => ctx.patch(`/api/words/${word.id}`, { note: `note-${index}` })),
      );

      const raw = await fs.readFile(path.join(dataDir, 'vnote.json'), 'utf8');
      const parsed = JSON.parse(raw);
      assert.equal(parsed.version, 1);
      assert.equal(parsed.words.length, 12);
      for (let index = 0; index < 12; index += 1) {
        const word = parsed.words.find((item) => item.term === `word-${index}`);
        assert.equal(word.note, `note-${index}`);
      }
      const leftovers = (await fs.readdir(dataDir)).filter((name) => name.endsWith('.tmp'));
      assert.deepEqual(leftovers, [], 'atomic writes clean up their temp files');
    } finally {
      await ctx.close();
    }

    ctx = await startTestServer({ dataDir });
    try {
      const state = await ctx.get('/api/state');
      assert.equal(state.data.words.length, 12);
      for (const summary of state.data.words) {
        const detail = await ctx.get(`/api/words/${summary.id}`);
        assert.match(detail.data.note, /^note-\d+$/);
      }
    } finally {
      await ctx.close();
    }
  } finally {
    await removeTempDir(dataDir);
  }
});

test('a corrupt data file is backed up and the store restarts cleanly', async () => {
  const dataDir = await makeTempDir();
  try {
    await fs.mkdir(dataDir, { recursive: true });
    const filePath = path.join(dataDir, 'vnote.json');
    const corruptContents = '{ this is definitely not json ';
    await fs.writeFile(filePath, corruptContents, 'utf8');

    const logger = createRecordingLogger();
    const store = createStore({ dataDir, logger });
    const state = await store.init();
    assert.equal(state.version, 1);
    assert.deepEqual(state.words, []);

    const files = await fs.readdir(dataDir);
    const backup = files.find(
      (name) => name.startsWith('vnote.corrupt-') && name.endsWith('.json'),
    );
    assert.ok(backup, `expected a corrupt backup, got: ${files.join(', ')}`);
    assert.equal(await fs.readFile(path.join(dataDir, backup), 'utf8'), corruptContents);
    assert.ok(
      logger.entries.some(
        (entry) => entry.level === 'error' && entry.message.includes('备份'),
      ),
      'corruption is logged loudly',
    );

    // The fresh store keeps working and writes valid JSON.
    await store.save();
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    assert.equal(parsed.version, 1);
    assert.ok(parsed.createdAt);

    const ctx = await startTestServer({ dataDir });
    try {
      assert.equal((await ctx.post('/api/words', { term: 'recovered' })).status, 201);
    } finally {
      await ctx.close();
    }
  } finally {
    await removeTempDir(dataDir);
  }
});

test('the store creates a missing data directory and vnote.json', async () => {
  const root = await makeTempDir();
  try {
    const dataDir = path.join(root, 'nested', 'data');
    const store = createStore({ dataDir });
    await store.init();
    const parsed = JSON.parse(await fs.readFile(path.join(dataDir, 'vnote.json'), 'utf8'));
    assert.equal(parsed.version, 1);
    assert.ok(parsed.createdAt);
    assert.deepEqual(parsed.groups, []);
    assert.deepEqual(parsed.words, []);
    assert.equal(parsed.settings.llm.baseUrl, 'https://api.deepseek.com');
    assert.equal(parsed.settings.llm.apiKey, '');
    assert.equal(store.getFilePath(), path.join(dataDir, 'vnote.json'));
    assert.equal(store.getCacheDir(), path.join(dataDir, 'cache', 'dictionary'));
  } finally {
    await removeTempDir(root);
  }
});
