// ---------------------------------------------------------------------------
// Digits that came out of the picture in the wrong order.
//
// Arabic is read right to left, and a phone number inside an Arabic line comes
// back with its parts in the wrong order: "+91 88472 31905" arrives as
// "910 88472 91+", and a group of digits can be reversed on its own. The reading
// is shown to the person as it was read, and nothing here rewrites it: these are
// the variants a detector is allowed to look at, so the foreign-number signal is
// not lost because a plus sign moved.
// ---------------------------------------------------------------------------

/** A plus sign that landed after its digits, which is where bidi puts it. */
export function fixPlusPlacement(text: string): string {
  return (text ?? '')
    // "91+" and "91 +" are "+91": the whole run moves, not one digit of it.
    .replace(/(\d+)\s*\+/g, '+$1')
    // "+ 91" is "+91".
    .replace(/\+\s+(\d)/g, '+$1');
}

/** Each run of four or more digits, reversed. A year or a price is left alone. */
export function reversedDigitRuns(text: string): string {
  return (text ?? '').replace(/\d{4,}/g, (run) => run.split('').reverse().join(''));
}

/**
 * The readings a detector may consider: as written, with the plus sign put back,
 * and with the long digit runs reversed. Never more than that: a number is
 * either written one way or the other, and a detector that tries every
 * permutation finds a scam in anything.
 */
export function numberVariants(text: string): string[] {
  const plusFixed = fixPlusPlacement(text);
  const reversed = reversedDigitRuns(plusFixed);
  return [...new Set([text ?? '', plusFixed, reversed])].filter(Boolean);
}
