// ---------------------------------------------------------------------------
// Reading a picture of a message, on the server.
//
// The reading runs in the function, not in the browser: the same tesseract build
// that read the test screenshots at 82 and 94 confidence. The picture exists in
// memory for the length of the request and is never written to disk, never
// logged and never stored.
//
// Two models, one decision: the Arabic one reads first, and a low-confidence
// reading is put against the Latin one. Measured on real screenshots, the two
// models differ by 30 to 50 points on the same picture, so the comparison is the
// whole rule.
// ---------------------------------------------------------------------------

import path from 'node:path';
import { fixPlusPlacement } from './ocr-digits.js';

export const ARABIC_MODEL = 'ara';
export const LATIN_MODEL = 'fra+eng';
/** A reading this confident does not need the other model tried. */
export const GOOD_ENOUGH = 70;

export interface ReadResult {
  text: string;
  model: string;
  confidence: number;
}

/** Where the language files are, in the function and in a local test run. */
export function tessdataDir(): string {
  const candidates = [
    path.join(process.cwd(), 'api', 'ocr', 'tessdata'),
    path.join(process.cwd(), 'tessdata'),
  ];
  return candidates[0];
}

/** The text, cleaned the way a person would write it. */
export function cleanOcrText(raw: string | null | undefined): string {
  const lines = fixPlusPlacement(raw ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((line, index, all) => line !== '' || (index > 0 && all[index - 1] !== ''));
  return lines.join('\n').trim();
}

/** A picture of a wall has a few letters in it; a message has a sentence. */
export function looksLikeAMessage(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length >= 3 && text.trim().length >= 12;
}

export function betterReading(arabic: ReadResult, latin: ReadResult | null): ReadResult {
  const arabicText = cleanOcrText(arabic.text);
  if (!latin) return { ...arabic, text: arabicText };
  const latinText = cleanOcrText(latin.text);
  const words = (value: string) => value.split(/\s+/).filter(Boolean).length;
  // A reading with no words is no reading, whatever its confidence says.
  if (words(arabicText) < 2) return { ...latin, text: latinText };
  if (words(latinText) < 2) return { ...arabic, text: arabicText };
  return latin.confidence > arabic.confidence
    ? { ...latin, text: latinText }
    : { ...arabic, text: arabicText };
}

async function readWith(model: string, image: Buffer): Promise<ReadResult> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker(model, undefined, {
    langPath: tessdataDir(),
    gzip: false,
    cachePath: path.join('/tmp', 'sussbury-tessdata'),
  });
  try {
    const { data } = await worker.recognize(image);
    return { text: String(data?.text ?? ''), model, confidence: Number(data?.confidence ?? 0) };
  } finally {
    await worker.terminate();
  }
}

/**
 * Read the picture. Nothing is written anywhere: the bytes arrive as an argument
 * and are gone when this returns.
 */
export async function readImageText(image: Buffer): Promise<ReadResult> {
  const arabic = await readWith(ARABIC_MODEL, image);
  if (arabic.confidence >= GOOD_ENOUGH) return { ...arabic, text: cleanOcrText(arabic.text) };
  const latin = await readWith(LATIN_MODEL, image);
  return betterReading(arabic, latin);
}
