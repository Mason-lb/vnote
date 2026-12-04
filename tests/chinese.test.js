import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  lookupYoudaoChinese,
  normalizeChineseInfo,
  parseLlmChineseReply,
  parseYoudaoChinese,
} from '../server/chinese.js';
import { createDictionaryService } from '../server/dictionary.js';
import {
  createFakeDictionaryService,
  createFakeLlmService,
  makeDictionary,
  makeTempDir,
  removeTempDir,
  startTestServer,
} from './helpers.js';

const youdaoPayload = {
  ec: {
    word: [
      {
        trs: [
          {
            tr: [
              {
                l: {
                  i: ['n. 意外发现美好事物的运气，机缘巧合', 'vt. 偶然发现'],
                },
              },
              { l: { i: ['adj. 偶然的'] } },
            ],
          },
        ],
      },
    ],
  },
};

const DEEPSEEK_CHINESE_REPLY =
  '{"groups":[{"partOfSpeech":"n.","definitions":["机缘巧合","意外发现美好事物的运气"]}]}';

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('parseYoudaoChinese extracts POS prefixes from ec.word[0].trs', () => {
  const chinese = parseYoudaoChinese(youdaoPayload);
  assert.deepEqual(chinese, {
    source: 'youdao',
    groups: [
      { partOfSpeech: 'n.', definitions: ['意外发现美好事物的运气，机缘巧合'] },
      { partOfSpeech: 'vt.', definitions: ['偶然发现'] },
      { partOfSpeech: 'adj.', definitions: ['偶然的'] },
    ],
  });
});

test('parseYoudaoChinese dedupes, keeps POS-less lines and handles empty payloads', () => {
  const chinese = parseYoudaoChinese({
    ec: {
      word: [
        {
          trs: [
            {
              tr: [
                { l: { i: ['n. 运气', 'n. 运气', '网络释义'] } },
              ],
            },
          ],
        },
      ],
    },
  });
  assert.deepEqual(chinese.groups, [
    { partOfSpeech: 'n.', definitions: ['运气'] },
    { partOfSpeech: '', definitions: ['网络释义'] },
  ]);
  assert.equal(parseYoudaoChinese({}), null);
  assert.equal(parseYoudaoChinese({ ec: { word: [] } }), null);
  assert.equal(parseYoudaoChinese({ ec: { word: [{ trs: [] }] } }), null);
});

test('normalizeChineseInfo is defensive and merges groups by part of speech', () => {
  assert.equal(normalizeChineseInfo(null), null);
  assert.equal(normalizeChineseInfo({ groups: [] }), null);
  assert.equal(normalizeChineseInfo({ groups: [{ partOfSpeech: 'n.', definitions: [] }] }), null);

  const merged = normalizeChineseInfo({
    source: 'deepseek',
    groups: [
      { partOfSpeech: 'n.', definitions: ['a', 'a', ''] },
      { partOfSpeech: 'n.', definitions: ['b'] },
      { partOfSpeech: '', definitions: 'string definition' },
    ],
  });
  assert.deepEqual(merged, {
    source: 'deepseek',
    groups: [
      { partOfSpeech: 'n.', definitions: ['a', 'b'] },
      { partOfSpeech: '', definitions: ['string definition'] },
    ],
  });
});

test('lookupYoudaoChinese never throws and hits the documented URL', async () => {
  assert.equal(
    await lookupYoudaoChinese('serendipity', {
      fetchImpl: async () => {
        throw new Error('offline');
      },
    }),
    null,
  );
  assert.equal(
    await lookupYoudaoChinese('serendipity', {
      fetchImpl: async () => new Response('nope', { status: 500 }),
    }),
    null,
  );

  let requested = '';
  const chinese = await lookupYoudaoChinese('serendipity', {
    fetchImpl: async (url) => {
      requested = String(url);
      return jsonResponse(youdaoPayload);
    },
  });
  assert.equal(chinese.source, 'youdao');
  assert.ok(requested.startsWith('https://dict.youdao.com/jsonapi?q=serendipity'));
});

test('dictionary service embeds Youdao Chinese and caches it', async () => {
  const dir = await makeTempDir();
  try {
    const calls = [];
    const apiEntry = {
      word: 'serendipity',
      phonetic: '/ˌserənˈdɪpəti/',
      phonetics: [{ text: '/ˌserənˈdɪpəti/' }],
      meanings: [
        {
          partOfSpeech: 'noun',
          definitions: [{ definition: 'chance occurrence' }],
        },
      ],
    };
    const fetchImpl = async (url) => {
      calls.push(String(url));
      if (String(url).includes('dictionaryapi.dev')) return jsonResponse([apiEntry]);
      if (String(url).includes('api.datamuse.com')) return jsonResponse([]);
      if (String(url).includes('dict.youdao.com')) return jsonResponse(youdaoPayload);
      throw new Error(`unexpected url: ${url}`);
    };
    const service = createDictionaryService({ fetchImpl, cacheDir: path.join(dir, 'cache') });
    const result = await service.lookup('serendipity');
    assert.equal(result.chinese.source, 'youdao');
    assert.deepEqual(result.chinese.groups[0], {
      partOfSpeech: 'n.',
      definitions: ['意外发现美好事物的运气，机缘巧合'],
    });

    const callsAfterFirst = calls.length;
    const cached = await service.lookup('serendipity');
    assert.equal(calls.length, callsAfterFirst, 'cache hit avoids every network call');
    assert.deepEqual(cached.chinese, result.chinese);

    const cacheFiles = await fs.readdir(path.join(dir, 'cache'));
    const raw = JSON.parse(await fs.readFile(path.join(dir, 'cache', cacheFiles[0]), 'utf8'));
    assert.equal(raw.data.chinese.source, 'youdao');
  } finally {
    await removeTempDir(dir);
  }
});

test('cached dictionary with missing Chinese re-heals from Youdao', async () => {
  const dir = await makeTempDir();
  try {
    let youdaoAvailable = false;
    const fetchImpl = async (url) => {
      const target = String(url);
      if (target.includes('dictionaryapi.dev')) {
        return jsonResponse([
          {
            word: 'serendipity',
            phonetic: '/x/',
            meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'chance' }] }],
          },
        ]);
      }
      if (target.includes('api.datamuse.com')) return jsonResponse([]);
      if (target.includes('dict.youdao.com')) {
        if (!youdaoAvailable) throw new Error('youdao offline');
        return jsonResponse(youdaoPayload);
      }
      throw new Error(`unexpected url: ${url}`);
    };
    const service = createDictionaryService({ fetchImpl, cacheDir: path.join(dir, 'cache') });

    const first = await service.lookup('serendipity');
    assert.equal(first.chinese, null, 'a Youdao outage is tolerated and cached');

    youdaoAvailable = true;
    const healed = await service.lookup('serendipity');
    assert.equal(healed.chinese.source, 'youdao');
    assert.equal(healed.chinese.groups[0].partOfSpeech, 'n.');

    // The healed dictionary is written back to the cache.
    const cacheFiles = await fs.readdir(path.join(dir, 'cache'));
    const raw = JSON.parse(await fs.readFile(path.join(dir, 'cache', cacheFiles[0]), 'utf8'));
    assert.equal(raw.data.chinese.source, 'youdao');
  } finally {
    await removeTempDir(dir);
  }
});

test('parseLlmChineseReply tolerates code fences and rejects garbage', () => {
  assert.deepEqual(parseLlmChineseReply(`\`\`\`json\n${DEEPSEEK_CHINESE_REPLY}\n\`\`\``), {
    source: 'deepseek',
    groups: [
      { partOfSpeech: 'n.', definitions: ['机缘巧合', '意外发现美好事物的运气'] },
    ],
  });
  assert.equal(parseLlmChineseReply('sorry, I cannot help'), null);
  assert.equal(parseLlmChineseReply(''), null);
  assert.equal(parseLlmChineseReply('{"groups":[]}'), null);
});

test('enrich keeps Youdao Chinese and does not call the LLM', async () => {
  const llmService = createFakeLlmService();
  const dictionaryService = createFakeDictionaryService({
    dictionary: makeDictionary('serendipity', {
      chinese: { source: 'youdao', groups: [{ partOfSpeech: 'n.', definitions: ['机缘巧合'] }] },
    }),
  });
  const ctx = await startTestServer({ dictionaryService, llmService });
  try {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });
    const word = (await ctx.post('/api/words', { term: 'serendipity' })).data.word;
    const response = await ctx.post(`/api/words/${word.id}/enrich`);
    assert.equal(response.status, 200);
    assert.equal(response.data.word.dictionary.chinese.source, 'youdao');
    assert.equal(llmService.completeCalls.length, 0);
  } finally {
    await ctx.dispose();
  }
});

test('enrich falls back to DeepSeek Chinese only when an API key is configured', async () => {
  const llmService = createFakeLlmService({ completeReply: DEEPSEEK_CHINESE_REPLY });
  const dictionaryService = createFakeDictionaryService();
  const ctx = await startTestServer({ dictionaryService, llmService });
  try {
    const word = (await ctx.post('/api/words', { term: 'serendipity' })).data.word;

    const withoutKey = await ctx.post(`/api/words/${word.id}/enrich`);
    assert.equal(withoutKey.status, 200);
    assert.equal(withoutKey.data.word.dictionary.chinese, null);
    assert.equal(llmService.completeCalls.length, 0, 'no key means no LLM fallback');

    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });
    const withKey = await ctx.post(`/api/words/${word.id}/enrich`);
    assert.equal(withKey.status, 200);
    assert.equal(withKey.data.word.dictionary.chinese.source, 'deepseek');
    assert.deepEqual(withKey.data.word.dictionary.chinese.groups, [
      { partOfSpeech: 'n.', definitions: ['机缘巧合', '意外发现美好事物的运气'] },
    ]);
    assert.equal(llmService.completeCalls.length, 1);
    const call = llmService.completeCalls[0];
    assert.equal(call.apiKey, 'sk-test-secret');
    assert.equal(call.baseUrl, 'https://api.deepseek.com');
    assert.ok(call.messages.some((message) => message.content.includes('serendipity')));
    assert.ok(!JSON.stringify(withKey.data).includes('sk-test-secret'));
  } finally {
    await ctx.dispose();
  }
});

test('DeepSeek Chinese failures never fail enrich', async () => {
  const llmService = createFakeLlmService({ failCompleteWith: new Error('model exploded') });
  const ctx = await startTestServer({
    dictionaryService: createFakeDictionaryService(),
    llmService,
  });
  try {
    await ctx.put('/api/settings', { llm: { apiKey: 'sk-test-secret' } });
    const word = (await ctx.post('/api/words', { term: 'serendipity' })).data.word;
    const response = await ctx.post(`/api/words/${word.id}/enrich`);
    assert.equal(response.status, 200);
    assert.equal(response.data.word.dictionaryStatus, 'ready');
    assert.equal(response.data.word.dictionary.chinese, null);
    assert.equal(response.data.word.dictionary.word, 'serendipity');
    assert.equal((await ctx.get(`/api/words/${word.id}`)).data.note, '');
  } finally {
    await ctx.dispose();
  }
});
