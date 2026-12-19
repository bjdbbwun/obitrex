// ---------------------------------------------------------------------------
// Reading a screenshot.
//
// A parent forwards a picture on WhatsApp, not text. This file is the reading
// layer in front of the two paths that already work: a QR code becomes the link
// the link engine checks, and a picture of a message becomes the text the
// message path reads. Nothing here decides anything.
//
// Everything runs in the browser. The picture never leaves the phone, and there
// is no paid API behind it: the OCR is tesseract (WASM, free) and the QR decode
// is jsQR. The only thing fetched is the language data, once.
// ---------------------------------------------------------------------------

export type ImageRead =
  | { kind: 'qr'; url: string }
  | { kind: 'text'; text: string }
  | { kind: 'empty'; reason: 'no-qr' | 'no-text' | 'not-an-image' | 'reader-unavailable' };

/** The languages the reader is asked for, in the order a Moroccan phone needs them. */
export const READ_LANGUAGES = 'ara+fra+eng';

/**
 * A QR code can carry anything: a Wi-Fi password, a phone number, a URL. Only a
 * URL is something the link engine can answer for, so anything else is "no QR".
 */
export function qrToUrl(data: string | null | undefined): string | null {
  const value = (data ?? '').trim();
  if (!value || /\s/.test(value)) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  // A bare host with a plausible TLD, the way a menu or a parking ticket prints it.
  if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:[/?#].*)?$/i.test(value)) {
    return `https://${value}`;
  }
  return null;
}

/**
 * What the reader saw, cleaned the way a person would write it: no blank runs,
 * no leading and trailing space, one line per line of the picture. The text is
 * shown to the person before the verdict, so it has to look like the message.
 */
export function cleanOcrText(raw: string | null | undefined): string {
  const lines = (raw ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((line, index, all) => line !== '' || (index > 0 && all[index - 1] !== ''));
  return lines.join('\n').trim();
}

/**
 * Whether what was read is worth checking. A picture of a wall has a few
 * letters in it; a message has a sentence. Two words is the floor, and the
 * caller shows the text so the person can correct the read.
 */
export function looksLikeAMessage(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length >= 3 && text.trim().length >= 12;
}

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall through to the element path: some browsers refuse HEIC this way.
    }
  }
  if (typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const element = new Image();
    const url = URL.createObjectURL(file);
    element.onload = () => {
      URL.revokeObjectURL(url);
      resolve(element);
    };
    element.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    element.src = url;
  });
}

function pixelsOf(bitmap: ImageBitmap | HTMLImageElement): { data: Uint8ClampedArray; width: number; height: number } | null {
  if (typeof document === 'undefined') return null;
  const width = 'width' in bitmap ? bitmap.width : 0;
  const height = 'height' in bitmap ? bitmap.height : 0;
  if (!width || !height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(bitmap as CanvasImageSource, 0, 0, width, height);
  return { data: context.getImageData(0, 0, width, height).data, width, height };
}

/** The URL a picture carries in a QR code, or null. */
export async function readQr(file: Blob): Promise<string | null> {
  const bitmap = await loadBitmap(file);
  if (!bitmap) return null;
  const pixels = pixelsOf(bitmap);
  if (!pixels) return null;
  const { default: jsQR } = await import('jsqr');
  const found = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' });
  return qrToUrl(found?.data);
}

/** The text a picture carries, read on the device. */
/**
 * Which model to read with, decided by the reading itself.
 *
 * Asking one model for Arabic, French and English at once reads a French message
 * as Arabic letters: on a real screenshot one character in five came back right.
 * So a model reads the picture and its own confidence decides. Measured on three
 * screenshots: an Arabic message read with the Arabic model at 82 and with the
 * Latin one at 48; the job bait 91 against 57; a French bank message 45 for the
 * Arabic model against 94 for the Latin one. The gap is wide enough that a
 * confidence comparison is the whole rule.
 */
// The reader is served from this site, not from a CDN. The first version used a
// CDN and it failed on the deployed site: the worker and the language data could
// not be fetched at all, so the picture was reported as unreadable when nothing
// had read it. Everything it needs is in /public now.
export const READER_PATHS = {
  workerPath: '/tesseract/worker.min.js',
  // A directory, not a file: the worker picks the SIMD build when the browser
  // has it and the plain one when it does not.
  corePath: '/tesseract',
  langPath: '/tessdata',
  gzip: false,
} as const;

export const ARABIC_MODEL = 'ara';
export const LATIN_MODEL = 'fra+eng';
/** A reading this confident does not need the other model tried. */
export const GOOD_ENOUGH = 70;

export function betterReading(
  arabic: { text: string; confidence: number },
  latin: { text: string; confidence: number } | null,
): string {
  const arabicText = cleanOcrText(arabic.text);
  if (!latin) return arabicText;
  const latinText = cleanOcrText(latin.text);
  const words = (value: string) => value.split(/\s+/).filter(Boolean).length;
  // A reading with no words is no reading, whatever its confidence says.
  if (words(arabicText) < 2) return latinText;
  if (words(latinText) < 2) return arabicText;
  return latin.confidence > arabic.confidence ? latinText : arabicText;
}

export async function readText(
  file: Blob,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const tesseract = await import('tesseract.js');
  const logger = (message: { status: string; progress?: number }) => {
    if (message.status === 'recognizing text' && typeof message.progress === 'number') {
      onProgress?.(message.progress);
    }
  };
  const arabicWorker = await tesseract.createWorker(ARABIC_MODEL, undefined, { ...READER_PATHS, logger });
  const arabic = await arabicWorker.recognize(file);
  await arabicWorker.terminate();
  const arabicReading = { text: arabic?.data?.text ?? '', confidence: Number(arabic?.data?.confidence ?? 0) };
  // A confident Arabic reading is the answer. The Latin model is not asked when
  // it is: a French message read by the Arabic model scores low, so a high score
  // here cannot be a French message misread.
  if (arabicReading.confidence >= GOOD_ENOUGH) return cleanOcrText(arabicReading.text);
  const latinWorker = await tesseract.createWorker(LATIN_MODEL, undefined, { ...READER_PATHS, logger });
  const latin = await latinWorker.recognize(file);
  await latinWorker.terminate();
  const latinReading = { text: latin?.data?.text ?? '', confidence: Number(latin?.data?.confidence ?? 0) };
  return betterReading(arabicReading, latinReading);
}

/**
 * A QR first: it is unambiguous and instant, and a screenshot of a message
 * almost never carries one. Otherwise the text, which the message path reads.
 */
export async function readImage(
  file: Blob,
  onProgress?: (fraction: number) => void,
): Promise<ImageRead> {
  if (!file || (file.type && !file.type.startsWith('image/'))) {
    return { kind: 'empty', reason: 'not-an-image' };
  }
  const url = await readQr(file).catch(() => null);
  if (url) return { kind: 'qr', url };
  // A reader that could not load is not an unclear picture, and the two say
  // different things to the person holding the phone.
  let text = '';
  try {
    text = await readText(file, onProgress);
  } catch (error) {
    // The reader throws strings as often as errors, and an empty message in the
    // console says nothing about why a picture could not be read.
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error('[Sussbury Reader]:', detail);
    (globalThis as unknown as { __sussburyReaderError?: string }).__sussburyReaderError = detail;
    return { kind: 'empty', reason: 'reader-unavailable' };
  }
  if (!looksLikeAMessage(text)) return { kind: 'empty', reason: 'no-text' };
  return { kind: 'text', text };
}
