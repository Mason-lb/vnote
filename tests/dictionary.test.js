import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  createDictionaryService,
  normalizeDictionaryInfo,
} from '../server/dictionary.js';
import { makeTempDir, removeTempDir } from './helpers.js';

const apiEntry = {
  word: 'serendipity',
  phonetic: '/ˌserənˈdɪpəti/',
  phonetics: [
    {
      text: '/ˌserənˈdɪpəti/',
      audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/serendipity-us.mp3',
      sourceUrl: 'https://api.dictionaryapi.dev/media/pronunciations/en/serendipity-us.mp3',
    },
  ],
  origin: 'Coined by Horace Walpole in 1754.',
  meanings: [
    {
      partOfSpeech: 'noun',
      definitions: [
        {
          definition: 'The occurrence of events by chance in a happy way.',
          example: 'a fortunate stroke of serendipity',
          synonyms: ['chance'],
          antonyms: ['misfortune'],
        },
      ],
      synonyms: ['fluke'],
      antonyms: [],
    },
  ],
  sourceUrls: ['https://en.wiktionary.org/wiki/serendipity'],
};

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
            ],
          },
        ],
      },
    ],
  },
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createFetchStub({
  dictionary = { status: 200, data: [apiEntry] },
  datamuse = {},
  youdao = { status: 200, data: youdaoPayload },
} = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes('dict.youdao.com')) {
      if (youdao.error) throw new Error('youdao down');
      return jsonResponse(youdao.data, youdao.status);
    }
    if (target.includes('dictionaryapi.dev')) {
      if (dictionary.error) throw new Error('network down');
      if (dictionary.raw) return dictionary.raw();
      return jsonResponse(dictionary.data, dictionary.status);
    }
    if (target.includes('api.datamuse.com')) {
      if (datamuse.error) throw new Error('datamuse down');
      if (target.includes('rel_syn=')) {
        return jsonResponse(datamuse.syn ?? [{ word: 'luck' }, { word: 'serendipity' }]);
      }
      if (target.includes('rel_ant=')) return jsonResponse(datamuse.ant ?? []);
      if (target.includes('rel_trg=')) {
        return jsonResponse(datamuse.trg ?? [{ word: 'serendipitous' }]);
      }
    }
    throw new Error(`unexpected url: ${url}`);
  };
  return { fetchImpl, calls };
}

test('lookup normalizes dictionaryapi.dev and enriches with Datamuse', async () => {
  const dir = await makeTempDir();
  try {
    const { fetchImpl, calls } = createFetchStub();
    const service = createDictionaryService({ fetchImpl, cacheDir: path.join(dir, 'cache') });

    const result = await service.lookup('serendipity');
    assert.equal(result.word, 'serendipity');
    assert.equal(result.phonetic, '/ˌserənˈdɪpəti/');
    assert.equal(result.phonetics.length, 1);
    assert.equal(result.phonetics[0].audio.endsWith('.mp3'), true);
    assert.equal(result.meanings[0].partOfSpeech, 'noun');
    assert.equal(
      result.meanings[0].definitions[0].definition,
      'The occurrence of events by chance in a happy way.',
    );
    assert.equal(result.origin, 'Coined by Horace Walpole in 1754.');
    assert.deepEqual(result.sourceUrls, ['https://en.wiktionary.org/wiki/serendipity']);
    assert.deepEqual([...result.synonyms].sort(), ['chance', 'fluke', 'luck']);
    assert.deepEqual(result.antonyms, ['misfortune']);
    assert.deepEqual(result.related, ['serendipitous']);
    assert.equal(result.source, 'dictionaryapi.dev+datamuse');
    assert.equal(result.chinese.source, 'youdao');
    assert.deepEqual(result.chinese.groups, [
      { partOfSpeech: 'n.', definitions: ['意外发现美好事物的运气，机缘巧合'] },
      { partOfSpeech: 'vt.', definitions: ['偶然发现'] },
    ]);
    assert.ok(!Number.isNaN(Date.parse(result.fetchedAt)));
    for (const key of ['phonetics', 'meanings', 'sourceUrls', 'synonyms', 'antonyms', 'related']) {
      assert.ok(Array.isArray(result[key]), `${key} must always be an array`);
    }

    const cacheFiles = await fs.readdir(path.join(dir, 'cache'));
    assert.equal(cacheFiles.length, 1);
    assert.ok(cacheFiles[0].endsWith('.json'));

    // A cache hit is case-insensitive and never touches the network again.
    const callsBefore = calls.length;
    const cached = await service.lookup('Serendipity');
    assert.equal(calls.length, callsBefore);
    assert.deepEqual(cached, result);
  } finally {
    await removeTempDir(dir);
  }
});

test('Datamuse failures are tolerated and do not fail the lookup', async () => {
  const dir = await makeTempDir();
  try {
    const { fetchImpl } = createFetchStub({ datamuse: { error: true } });
    const service = createDictionaryService({ fetchImpl, cacheDir: path.join(dir, 'cache') });
    const result = await service.lookup('serendipity');
    assert.equal(result.source, 'dictionaryapi.dev');
    assert.deepEqual([...result.synonyms].sort(), ['chance', 'fluke']);
    assert.deepEqual(result.related, []);
    assert.deepEqual(result.antonyms, ['misfortune']);
  } finally {
    await removeTempDir(dir);
  }
});

test('dictionaryapi.dev failures produce clear Chinese errors', async () => {
  const dir = await makeTempDir();
  try {
    const cacheDir = path.join(dir, 'cache');

    const notFound = createFetchStub({
      dictionary: { status: 404, data: { title: 'No Definitions Found' } },
    });
    await assert.rejects(
      () => createDictionaryService({ fetchImpl: notFound.fetchImpl, cacheDir }).lookup('asdf'),
      /没有找到「asdf」/,
    );

    const serverError = createFetchStub({ dictionary: { status: 500, data: {} } });
    await assert.rejects(
      () => createDictionaryService({ fetchImpl: serverError.fetchImpl, cacheDir }).lookup('serendipity'),
      /词典服务暂时不可用（HTTP 500）/,
    );

    const offline = createFetchStub({ dictionary: { error: true } });
    await assert.rejects(
      () => createDictionaryService({ fetchImpl: offline.fetchImpl, cacheDir }).lookup('serendipity'),
      /无法连接词典服务/,
    );

    const garbage = createFetchStub({
      dictionary: { raw: () => new Response('<html>nope</html>', { status: 200 }) },
    });
    await assert.rejects(
      () => createDictionaryService({ fetchImpl: garbage.fetchImpl, cacheDir }).lookup('serendipity'),
      /无法解析/,
    );
  } finally {
    await removeTempDir(dir);
  }
});

test('disk cache expires after the 30-day TTL boundary', async () => {
  const dir = await makeTempDir();
  try {
    let clock = 1_000_000;
    const { fetchImpl, calls } = createFetchStub();
    const service = createDictionaryService({
      fetchImpl,
      cacheDir: path.join(dir, 'cache'),
      ttlMs: 1_000,
      now: () => clock,
    });

    await service.lookup('serendipity');
    const afterFirst = calls.length;
    assert.equal(afterFirst, 5, 'dictionary + three Datamuse + Youdao');

    clock += 500;
    await service.lookup('serendipity');
    assert.equal(calls.length, afterFirst, 'fresh cache is reused');

    clock += 1_000;
    await service.lookup('serendipity');
    assert.equal(calls.length, afterFirst + 5, 'expired cache is refetched');
  } finally {
    await removeTempDir(dir);
  }
});

test('normalizeDictionaryInfo is defensive about missing fields', () => {
  const empty = normalizeDictionaryInfo({});
  assert.equal(empty.word, '');
  assert.equal(empty.phonetic, '');
  assert.deepEqual(empty.phonetics, []);
  assert.deepEqual(empty.meanings, []);
  assert.deepEqual(empty.synonyms, []);
  assert.deepEqual(empty.antonyms, []);
  assert.deepEqual(empty.related, []);
  assert.deepEqual(empty.sourceUrls, []);
  assert.equal(empty.chinese, null);

  const partial = normalizeDictionaryInfo({
    word: 'lucid',
    meanings: [
      { partOfSpeech: 'adjective', definitions: [{ definition: 'clear' }, { nonsense: true }] },
      'garbage',
    ],
    phonetics: [{ audio: 'https://x/a.mp3' }],
  });
  assert.equal(partial.meanings.length, 1);
  assert.equal(partial.meanings[0].definitions.length, 1);
  assert.equal(partial.meanings[0].definitions[0].definition, 'clear');
  assert.deepEqual(partial.meanings[0].definitions[0].synonyms, []);
  assert.equal(partial.phonetics.length, 1);
  assert.equal(partial.phonetics[0].text, '');
  assert.equal(partial.source, 'dictionaryapi.dev');
});
