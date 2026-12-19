import test from 'node:test';
import assert from 'node:assert/strict';
import { identifyBytes, imageEnd, sniffKind } from '../src/lib/file-identity.ts';

// The file checks read bytes, never names. Each fixture here is built by hand so
// the test says exactly which byte decides the answer.

const bytes = (...parts: (number[] | string)[]): Uint8Array => {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      for (const char of part) out.push(char.charCodeAt(0));
    } else {
      out.push(...part);
    }
  }
  return new Uint8Array(out);
};

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46];
const JPEG_END = [0xff, 0xd9];
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_IEND = ['IEND', [0xae, 0x42, 0x60, 0x82]];
const ZIP_HEAD = [0x50, 0x4b, 0x03, 0x04];
const EXE_HEAD = [0x4d, 0x5a, 0x90, 0x00];

const padding = (count: number) => new Array(count).fill(0x41);

test('a real picture is a picture', () => {
  const jpeg = bytes(JPEG_HEAD, padding(400), JPEG_END);
  const identity = identifyBytes(jpeg, { name: 'photo.jpg', type: 'image/jpeg' });
  assert.equal(identity.kind, 'jpeg');
  assert.equal(identity.dangerous, false);
  assert.deepEqual(identity.findings, []);
  assert.equal(imageEnd(jpeg, 'jpeg'), jpeg.length);
});

test('a program named .jpg is not a picture', () => {
  const apk = bytes(ZIP_HEAD, 'AndroidManifest.xml', padding(200));
  const identity = identifyBytes(apk, { name: 'facture.jpg', type: 'image/jpeg' });
  assert.equal(identity.kind, 'apk');
  assert.equal(identity.dangerous, true);
  assert.ok(identity.findings.some((finding) => finding.code === 'FILE_NOT_AN_IMAGE'));

  const dex = bytes('dex\n035\0', padding(200));
  assert.equal(sniffKind(dex), 'dex');
  assert.equal(identifyBytes(dex, { name: 'photo.png' }).dangerous, true);

  const exe = bytes(EXE_HEAD, padding(200));
  assert.equal(identifyBytes(exe, { name: 'image.png', type: 'image/png' }).kind, 'exe');

  const pdf = bytes('%PDF-1.7\n', padding(200));
  const asPhoto = identifyBytes(pdf, { name: 'scan.jpg', type: 'image/jpeg' });
  assert.equal(asPhoto.kind, 'pdf');
  assert.equal(asPhoto.dangerous, true);
});

test('a real picture with a program appended is a polyglot', () => {
  const jpeg = bytes(JPEG_HEAD, padding(400), JPEG_END, ZIP_HEAD, padding(300));
  const identity = identifyBytes(jpeg, { name: 'photo.jpg', type: 'image/jpeg' });
  assert.equal(identity.kind, 'jpeg');
  assert.equal(identity.dangerous, true);
  assert.equal(identity.trailing?.kind, 'zip');
  assert.ok(identity.findings.some((finding) => finding.code === 'FILE_TRAILING_PAYLOAD'));
  assert.equal(identity.imageEndsAt, JPEG_HEAD.length + 400 + 2);

  const png = bytes(PNG_SIG, padding(100), ...PNG_IEND, EXE_HEAD, padding(200));
  const pngIdentity = identifyBytes(png, { name: 'capture.png', type: 'image/png' });
  assert.equal(pngIdentity.dangerous, true);
  assert.equal(pngIdentity.trailing?.kind, 'exe');
});

test('a picture with a little harmless metadata after it is not called a payload', () => {
  const jpeg = bytes(JPEG_HEAD, padding(400), JPEG_END, 'trailing note');
  const identity = identifyBytes(jpeg, { name: 'photo.jpg', type: 'image/jpeg' });
  // 13 bytes is under the 64-byte floor, so it is not even a finding.
  assert.deepEqual(identity.findings, []);
  assert.equal(identity.dangerous, false);
});

test('a text file wearing a photo name is a mismatch, not a picture', () => {
  const text = bytes('Bonjour, ceci est un fichier texte ordinaire sans image dedans.');
  const identity = identifyBytes(text, { name: 'photo.jpg', type: 'image/jpeg' });
  assert.equal(identity.kind, 'unknown');
  assert.equal(identity.dangerous, true);
  assert.ok(identity.findings.some((finding) => finding.code === 'FILE_TYPE_MISMATCH'));
});

test('the web page and the SVG are named for what they are', () => {
  assert.equal(sniffKind(bytes('<!DOCTYPE html><html></html>')), 'html');
  assert.equal(sniffKind(bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'svg');
  const html = identifyBytes(bytes('<html><script>alert(1)</script></html>'), { name: 'photo.jpg', type: 'image/jpeg' });
  assert.equal(html.dangerous, true);
});
