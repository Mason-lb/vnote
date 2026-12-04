import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { makeDistDir, removeTempDir, startTestServer } from './helpers.js';

const SPA_MARKER = 'vnote-spa';

let ctx;
let distDir;

before(async () => {
  distDir = await makeDistDir(
    `<html><body><div id="app">${SPA_MARKER}</div></body></html>`,
  );
  ctx = await startTestServer({ distDir });
});

after(async () => {
  await ctx.dispose();
  await removeTempDir(distDir);
});

test('serves built assets and falls back to index.html for client routes', async () => {
  const root = await ctx.get('/');
  assert.equal(root.status, 200);
  assert.match(root.contentType, /text\/html/);
  assert.ok(root.text.includes(SPA_MARKER));

  const clientRoute = await ctx.get('/words/wrd_123?tab=chat');
  assert.equal(clientRoute.status, 200);
  assert.match(clientRoute.contentType, /text\/html/);
  assert.ok(clientRoute.text.includes(SPA_MARKER));

  const nestedRoute = await ctx.get('/some/deep/client/route');
  assert.equal(nestedRoute.status, 200);
  assert.ok(nestedRoute.text.includes(SPA_MARKER));

  const asset = await ctx.get('/assets/app.js');
  assert.equal(asset.status, 200);
  assert.match(asset.contentType, /javascript/);
  assert.ok(asset.text.includes('console.log'));
});

test('/api routes never fall back to the SPA HTML', async () => {
  const health = await ctx.get('/api/health');
  assert.equal(health.status, 200);
  assert.match(health.contentType, /application\/json/);

  for (const pathname of ['/api', '/api/unknown', '/api/words/wrd_missing', '/api/nope/deeper']) {
    const response = await ctx.get(pathname);
    assert.equal(response.status, 404, pathname);
    assert.match(response.contentType, /application\/json/, pathname);
    assert.equal(response.data?.code, 'not_found');
    assert.ok(!response.text.includes(SPA_MARKER), `${pathname} must not return HTML`);
  }

  const unknownPost = await ctx.post('/api/unknown', {});
  assert.equal(unknownPost.status, 404);
  assert.match(unknownPost.contentType, /application\/json/);
});

test('without a dist build, unknown non-API pages return a plain 404', async () => {
  const bareCtx = await startTestServer({ distDir: '/definitely/not/a/real/dist/dir' });
  try {
    const response = await bareCtx.get('/some/client/route');
    assert.equal(response.status, 404);
    assert.ok(!response.text.includes(SPA_MARKER));
    assert.match(response.contentType, /text\/plain/);
  } finally {
    await bareCtx.dispose();
  }
});
