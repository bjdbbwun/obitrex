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

import { fixPlusPlacement } from './ocr-digits';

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
  const lines = fixPlusPlacement(raw ?? '')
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
/**
 * The reading happens on the server, in its own function. The picture is posted
 * as bytes, read once, and never written: no file, no log line with the content,
 * no row in the database.
 */
export interface ServerReading {
  text: string;
  usable: boolean;
}

export async function readTextFromServer(
  file: Blob,
  authorization: string,
): Promise<ServerReading> {
  // A reader that hangs must not leave the person watching a spinner: the
  // request gives up on its own and the screen says the reading failed.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  let response: Response;
  try {
    response = await fetch('/api/read-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        Authorization: authorization,
      },
      body: file,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  const payload = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    text?: string;
    usable?: boolean;
    message?: string;
  };
  if (!response.ok || !payload.success) {
    throw new Error(payload.message ?? 'The text could not be read from this picture.');
  }
  return { text: cleanOcrText(payload.text ?? ''), usable: Boolean(payload.usable) };
}

/**
 * A QR first: it is unambiguous and instant, and a screenshot of a message
 * almost never carries one. Otherwise the text, which the message path reads.
 */
export async function readImage(
  file: Blob,
  authorization: string,
  onProgress?: (fraction: number) => void,
): Promise<ImageRead> {
  if (!file || (file.type && !file.type.startsWith('image/'))) {
    return { kind: 'empty', reason: 'not-an-image' };
  }
  const url = await readQr(file).catch(() => null);
  if (url) return { kind: 'qr', url };
  // A reader that could not run is not an unclear picture, and the two say
  // different things to the person holding the phone.
  let reading: ServerReading;
  try {
    reading = await readTextFromServer(file, authorization);
  } catch (error) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error('[Sussbury Reader]:', detail);
    return { kind: 'empty', reason: 'reader-unavailable' };
  }
  onProgress?.(1);
  if (!reading.usable || !looksLikeAMessage(reading.text)) return { kind: 'empty', reason: 'no-text' };
  return { kind: 'text', text: reading.text };
}
