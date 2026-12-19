import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clearSharedPayload, readSharedPayload } from '../src/lib/share-image.ts';

// The share sheet cannot put a file in a URL, so the manifest asks for a POST and
// the service worker keeps the picture until the page reads it. These tests hold
// the three pieces together; the flow itself can only be seen on a phone.

const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('the manifest asks for a picture, by POST', () => {
  const share = manifest.share_target;
  assert.equal(share.method, 'POST');
  assert.equal(share.enctype, 'multipart/form-data');
  assert.equal(share.action, '/share');
  assert.equal(Array.isArray(share.params.files), true);
  assert.equal(share.params.files[0].name, 'image');
  assert.deepEqual(share.params.files[0].accept, ['image/*']);
  assert.equal(share.params.title, 'title');
  assert.equal(share.params.url, 'url');
});

test('the worker keeps a shared picture and sends the person to the screen', () => {
  assert.match(worker, /request\.method === 'POST'/);
  assert.match(worker, /formData\(\)/);
  assert.match(worker, /'\/shared-image'/);
  assert.match(worker, /'\/shared-fields'/);
  assert.match(worker, /redirect\('\/share\?shared=1'/);
});

test('reading a shared picture without a cache is not a crash', async () => {
  assert.equal(await readSharedPayload(), null);
  await clearSharedPayload();
});
