import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanOcrText, looksLikeAMessage, qrToUrl } from '../src/lib/image-read.ts';
import { checkMessage } from '../src/lib/message-check.ts';

// The picture layer decides nothing: it reads, and hands the reading to the
// message path or the link path. What is tested here is the reading (what counts
// as a QR URL, what a read text looks like) and that a reading of an ordinary
// message does not come back dangerous.

test('a QR code becomes a URL only when it carries one', () => {
  assert.equal(qrToUrl('https://sussbury.vercel.app/'), 'https://sussbury.vercel.app/');
  assert.equal(qrToUrl('http://amana.ma/pay?id=4'), 'http://amana.ma/pay?id=4');
  assert.equal(qrToUrl('amana-livraison.help/pay'), 'https://amana-livraison.help/pay');
  assert.equal(qrToUrl('WIFI:S:Cafe;T:WPA;P:12345678;;'), null);
  assert.equal(qrToUrl('tel:+212698773138'), null);
  assert.equal(qrToUrl('mailto:a@b.com'), null);
  assert.equal(qrToUrl(''), null);
  assert.equal(qrToUrl(null), null);
  assert.equal(qrToUrl('two words'), null);
});

test('a read message looks like the message, not like the OCR', () => {
  const read = cleanOcrText('  Maman  \n\n\n  خلصت  فاتورة   الضو   هاد الشهر،  صيفطت ليك التصويرة.  \n');
  assert.equal(read, 'Maman\n\nخلصت فاتورة الضو هاد الشهر، صيفطت ليك التصويرة.');
  assert.equal(looksLikeAMessage(read), true);
  assert.equal(looksLikeAMessage('12:34'), false);
  assert.equal(looksLikeAMessage('وصل'), false);
});

test('a normal screenshot of a normal message does not come back dangerous', () => {
  const read = cleanOcrText(
    'Maman\n12:34\nخلصت فاتورة الضو هاد الشهر، صيفطت ليك التصويرة.\n12:35 ✓✓',
  );
  const report = checkMessage(read, 'ar');
  assert.notEqual(report.verdict, 'dangerous', report.signals.map((s) => s.code).join(','));
  assert.notEqual(report.verdict, 'suspicious', report.signals.map((s) => s.code).join(','));
});

test('a scam read out of a screenshot is still dangerous', () => {
  // The reading keeps the sender line and the clock the screenshot carries, which
  // is exactly what a real read produces.
  const read = cleanOcrText(
    'CIH Bank\n12:41\nCIH Bank : Une transaction suspecte de 3 500 MAD a été détectée sur votre compte. Sécurisez votre compte immédiatement : cih-securite.com/verify',
  );
  const report = checkMessage(read, 'ar');
  assert.equal(report.verdict, 'dangerous', report.signals.map((s) => s.code).join(','));
});
