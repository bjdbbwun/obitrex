// ---------------------------------------------------------------------------
// POST /api/read-image
//
// The picture is posted here as raw bytes, read once, and the text goes back.
// Nothing is written: no file on disk, no log line with the content, no row in
// the database. The bytes live in memory for the length of the request.
//
// It is its own function on purpose: the reader carries tesseract and the
// language files, and the rest of the app should not pay for them.
// ---------------------------------------------------------------------------

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { looksLikeAMessage, readImageText } from '../src/lib/ocr-server.js';

/** Vercel's request body limit is 4.5 MB; a screenshot is far under it. */
const MAX_BYTES = 4 * 1024 * 1024;

function bearer(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  const match = /^Bearer\s+(.+)$/i.exec(value ?? '');
  return match ? match[1].trim() : null;
}

async function isSignedIn(token: string | null): Promise<boolean> {
  if (!token) return false;
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: key },
    });
    return response.ok;
  } catch {
    return false;
  }
}

function readBody(req: VercelRequest): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        reject(new Error('too-large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// A probe that answers what the function can see, without reading anything: the
// language files, the worker script, the wasm core. It exists because a reader
// that cannot find its files fails silently and looks like a slow request.
async function probe() {
  const fs = await import('node:fs');
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const seen: Record<string, unknown> = { cwd: process.cwd() };
  try {
    const dir = (await import('../src/lib/ocr-server.js')).tessdataDir();
    seen.tessdataDir = dir;
    seen.tessdata = fs.readdirSync(dir);
  } catch (error) {
    seen.tessdataError = error instanceof Error ? error.message : String(error);
  }
  for (const name of ['tesseract.js', 'tesseract.js-core']) {
    try {
      seen[name] = require.resolve(name);
    } catch (error) {
      seen[name] = `unresolved: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  try {
    seen.workerScript = require.resolve('tesseract.js/src/worker-script/node/index.js');
  } catch (error) {
    seen.workerScript = `unresolved: ${error instanceof Error ? error.message : String(error)}`;
  }
  return seen;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, message: 'POST only.' });
  }
  if (!(await isSignedIn(bearer(req.headers.authorization)))) {
    return res.status(401).json({ success: false, message: 'Sign in to read a picture.' });
  }

  if (req.query?.probe !== undefined) {
    return res.status(200).json({ success: true, probe: await probe() });
  }

  let image: Buffer;
  try {
    image = await readBody(req);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === 'too-large';
    return res.status(tooLarge ? 413 : 400).json({
      success: false,
      message: tooLarge ? 'That picture is too large (maximum 4 MB).' : 'The picture could not be read.',
    });
  }
  if (image.length < 32) {
    return res.status(400).json({ success: false, message: 'That is not a picture.' });
  }

  try {
    const reading = await readImageText(image);
    return res.status(200).json({
      success: true,
      text: reading.text,
      model: reading.model,
      confidence: reading.confidence,
      usable: looksLikeAMessage(reading.text),
    });
  } catch (error) {
    // The reason, never the picture and never its content.
    console.error('[Sussbury Read Image]:', error instanceof Error ? error.message : String(error));
    return res.status(502).json({ success: false, message: 'The text could not be read from this picture.' });
  }
}
