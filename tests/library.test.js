import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { startTestServer } from './helpers.js';

let ctx;

beforeEach(async () => {
  ctx = await startTestServer();
});

afterEach(async () => {
  await ctx.dispose();
});

async function createGroup(name) {
  const response = await ctx.post('/api/groups', { name });
  assert.equal(response.status, 201);
  return response.data;
}

async function createWord(term, groupIds = []) {
  const response = await ctx.post('/api/words', { term, groupIds });
  assert.equal(response.status, 201);
  return response.data.word;
}

async function state() {
  return (await ctx.get('/api/state')).data;
}

/** Mirrors the frontend's pure projection logic (no backend library endpoints). */
function projectLibrary(words, groupId, status) {
  return words.filter(
    (word) => word.status === status && (!groupId || word.groupIds.includes(groupId)),
  );
}

test('group libraries are projections of status + groupIds, not duplicated words', async () => {
  const ielts = await createGroup('雅思');
  const serendipity = await createWord('serendipity', [ielts.id]);
  const ephemeral = await createWord('ephemeral', [ielts.id]);

  let snapshot = await state();
  assert.equal(snapshot.words.length, 2, 'two distinct words, no done-copies');
  assert.equal(snapshot.counts.all, 2);
  assert.equal(snapshot.counts.inbox, 2);
  assert.equal(snapshot.counts.done, 0);
  assert.deepEqual(snapshot.counts.groups[ielts.id], { inbox: 2, done: 0 });
  assert.deepEqual(
    projectLibrary(snapshot.words, ielts.id, 'learning')
      .map((word) => word.id)
      .sort(),
    [ephemeral.id, serendipity.id].sort(),
  );
  assert.deepEqual(projectLibrary(snapshot.words, ielts.id, 'mastered'), []);

  const mastered = await ctx.patch(`/api/words/${serendipity.id}`, { status: 'mastered' });
  assert.equal(mastered.status, 200);
  assert.equal(mastered.data.status, 'mastered');
  assert.ok(mastered.data.masteredAt);

  snapshot = await state();
  assert.equal(snapshot.words.length, 2, 'mastering must not copy the word');
  assert.equal(snapshot.counts.inbox, 1);
  assert.equal(snapshot.counts.done, 1);
  assert.deepEqual(snapshot.counts.groups[ielts.id], { inbox: 1, done: 1 });

  // Global Inbox/Done projections.
  assert.deepEqual(
    projectLibrary(snapshot.words, null, 'learning').map((word) => word.id),
    [ephemeral.id],
  );
  assert.deepEqual(
    projectLibrary(snapshot.words, null, 'mastered').map((word) => word.id),
    [serendipity.id],
  );
  // The group's parallel inbox/done projections.
  assert.deepEqual(
    projectLibrary(snapshot.words, ielts.id, 'learning').map((word) => word.id),
    [ephemeral.id],
  );
  assert.deepEqual(
    projectLibrary(snapshot.words, ielts.id, 'mastered').map((word) => word.id),
    [serendipity.id],
  );

  // Back to learning: the word leaves Done and the group's Done view.
  await ctx.patch(`/api/words/${serendipity.id}`, { status: 'learning' });
  snapshot = await state();
  assert.equal(snapshot.counts.done, 0);
  assert.deepEqual(snapshot.counts.groups[ielts.id], { inbox: 2, done: 0 });
});

test('one word can live in several custom groups', async () => {
  const ielts = await createGroup('雅思');
  const toefl = await createGroup('托福');
  const word = await createWord('ubiquitous', [ielts.id, toefl.id]);

  let snapshot = await state();
  assert.deepEqual(snapshot.words[0].groupIds.sort(), [ielts.id, toefl.id].sort());
  assert.deepEqual(snapshot.counts.groups[ielts.id], { inbox: 1, done: 0 });
  assert.deepEqual(snapshot.counts.groups[toefl.id], { inbox: 1, done: 0 });

  await ctx.patch(`/api/words/${word.id}`, { status: 'mastered' });
  snapshot = await state();
  assert.deepEqual(snapshot.counts.groups[ielts.id], { inbox: 0, done: 1 });
  assert.deepEqual(snapshot.counts.groups[toefl.id], { inbox: 0, done: 1 });
  assert.deepEqual(projectLibrary(snapshot.words, ielts.id, 'mastered')[0].id, word.id);
  assert.deepEqual(projectLibrary(snapshot.words, toefl.id, 'mastered')[0].id, word.id);
});

test('deleting a group strips ids from words but keeps words and their notes', async () => {
  const ielts = await createGroup('雅思');
  const word = await createWord('serendipity', [ielts.id]);
  await ctx.patch(`/api/words/${word.id}`, { note: 'do not lose this note' });

  const deleted = await ctx.del(`/api/groups/${ielts.id}`);
  assert.deepEqual(deleted.data, { ok: true });

  const snapshot = await state();
  assert.equal(snapshot.groups.length, 0);
  assert.equal(snapshot.words.length, 1);
  assert.deepEqual(snapshot.words[0].groupIds, []);
  assert.deepEqual(snapshot.counts.groups, {});
  assert.equal(snapshot.counts.inbox, 1);
  assert.deepEqual(projectLibrary(snapshot.words, null, 'learning').map((item) => item.id), [word.id]);
  assert.equal((await ctx.get(`/api/words/${word.id}`)).data.note, 'do not lose this note');
});

test('adding an existing word from another group merges group membership without duplicating', async () => {
  const ielts = await createGroup('雅思');
  const toefl = await createGroup('托福');
  const first = await createWord('candid', [ielts.id]);
  const second = await ctx.post('/api/words', { term: 'CANDID', groupIds: [toefl.id] });

  assert.equal(second.status, 200);
  assert.equal(second.data.created, false);
  assert.equal(second.data.word.id, first.id);
  assert.deepEqual(second.data.word.groupIds.sort(), [ielts.id, toefl.id].sort());
  assert.equal((await state()).words.length, 1);
});
