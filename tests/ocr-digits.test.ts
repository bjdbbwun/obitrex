import test from 'node:test';
import assert from 'node:assert/strict';
import { fixPlusPlacement, numberVariants, reversedDigitRuns } from '../src/lib/ocr-digits.ts';
import { checkMessage } from '../src/lib/message-check.ts';

// Read out of a picture, an Arabic line puts a plus sign after its digits. These
// are the variants the detector may look at; the text the person sees is not
// rewritten.

test('a plus sign that landed after its digits is put back', () => {
  assert.equal(fixPlusPlacement('تواصل معنا على 910 88472 91+'), 'تواصل معنا على 910 88472 +91');
  assert.equal(fixPlusPlacement('call + 91 88472'), 'call +91 88472');
  assert.equal(fixPlusPlacement('+91 88472 31905'), '+91 88472 31905');
});

test('long digit runs are reversed, short ones are left alone', () => {
  assert.equal(reversedDigitRuns('31905'), '50913');
  // A year is four digits and reverses with the rest; the original is always one
  // of the variants, so nothing is lost by that.
  assert.equal(reversedDigitRuns('2026 و 500 درهم'), '6202 و 500 درهم');
});

test('the variants are three at most, never a permutation search', () => {
  const variants = numberVariants('910 88472 91+');
  assert.ok(variants.length <= 3, String(variants.length));
  assert.ok(variants.some((variant) => variant.includes('+91')), variants.join(' | '));
});

test('the job bait still fires when the number was read backwards', () => {
  // The exact reading the Arabic model produced from a real screenshot.
  const reading = '12:34 5 88472 91+\nكنقلبو على ناس للعمل عن بعد من التيليفون. الربح بين 50 5009 يورو فاليوم. تواصل معنا على 910 88472 31905';
  const report = checkMessage(reading, 'ar');
  const codes = report.signals.map((signal) => signal.code);
  assert.equal(report.verdict, 'dangerous', codes.join(','));
  assert.ok(codes.includes('MSG_JOB_BAIT'), codes.join(','));
});

test('an ordinary message with a normal number is untouched', () => {
  const report = checkMessage('عيطت لخويا على 0661223344 وقال ليا غادي يجي الليلة.', 'ar');
  assert.notEqual(report.verdict, 'dangerous');
});
