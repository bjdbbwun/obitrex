// ---------------------------------------------------------------------------
// What a file actually is.
//
// A file's name proves nothing. "invoice.jpg" can be an Android app, a ZIP, a
// PDF with a script in it, or a real photograph with an archive glued to the
// end. This reads the bytes and says what they are, before anything tries to
// open or read the file as a picture.
//
// The limit is written into the interface as well as here: an app cannot stop an
// exploit in the phone's own image parser. What it can do is refuse to treat a
// program as a picture, and say so.
// ---------------------------------------------------------------------------

export type FileKind =
  | 'jpeg'
  | 'png'
  | 'gif'
  | 'webp'
  | 'heic'
  | 'bmp'
  | 'tiff'
  | 'mp4'
  | 'pdf'
  | 'zip'
  | 'apk'
  | 'dex'
  | 'elf'
  | 'exe'
  | 'rar'
  | '7z'
  | 'gzip'
  | 'html'
  | 'svg'
  | 'text'
  | 'unknown';

export interface FileFinding {
  code: string;
  severity: 'high' | 'medium' | 'info';
  params?: Record<string, string | number>;
}

export interface FileIdentity {
  /** What the bytes are. */
  kind: FileKind;
  /** What the name or the browser said it was, when they said anything. */
  declared: FileKind | null;
  /** Where the picture's own data ends, when the file is a picture. */
  imageEndsAt: number | null;
  /** Bytes after the picture, when there are any worth naming. */
  trailing: { bytes: number; kind: FileKind } | null;
  findings: FileFinding[];
  /** True when the file is not something to open as a picture. */
  dangerous: boolean;
}

const IMAGE_KINDS: FileKind[] = ['jpeg', 'png', 'gif', 'webp', 'heic', 'bmp', 'tiff'];

/** Programs and containers: never a picture, whatever the name says. */
const PAYLOAD_KINDS: FileKind[] = ['apk', 'dex', 'elf', 'exe', 'zip', 'rar', '7z', 'pdf', 'html', 'svg'];

/** The label a person reads. */
export const FILE_LABELS: Record<FileKind, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  gif: 'GIF',
  webp: 'WebP',
  heic: 'HEIC',
  bmp: 'BMP',
  tiff: 'TIFF',
  mp4: 'MP4',
  pdf: 'PDF',
  zip: 'ZIP',
  apk: 'APK',
  dex: 'DEX',
  elf: 'ELF',
  exe: 'EXE',
  rar: 'RAR',
  '7z': '7Z',
  gzip: 'GZIP',
  html: 'HTML',
  svg: 'SVG',
  text: 'text',
  unknown: 'unknown',
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = start; i < Math.min(start + length, bytes.length); i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function findAscii(bytes: Uint8Array, needle: string, from = 0, to = bytes.length): number {
  const first = needle.charCodeAt(0);
  const limit = Math.min(to, bytes.length) - needle.length;
  for (let i = Math.max(0, from); i <= limit; i += 1) {
    if (bytes[i] !== first) continue;
    let match = true;
    for (let j = 1; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) return i;
  }
  return -1;
}

function lastIndexOfSignature(bytes: Uint8Array, signature: number[]): number {
  for (let i = bytes.length - signature.length; i >= 0; i -= 1) {
    let match = true;
    for (let j = 0; j < signature.length; j += 1) {
      if (bytes[i + j] !== signature[j]) {
        match = false;
        break;
      }
    }
    if (match) return i;
  }
  return -1;
}

/**
 * What the first bytes say the file is. The order matters: an APK is a ZIP, so
 * the ZIP check comes after the Android one.
 */
export function sniffKind(bytes: Uint8Array): FileKind {
  if (bytes.length < 4) return 'unknown';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  if (ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif'].includes(brand)) return 'heic';
    return 'mp4';
  }
  if (ascii(bytes, 0, 5) === '%PDF-') return 'pdf';
  if (startsWith(bytes, [0x42, 0x4d])) return 'bmp';
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff';
  if (ascii(bytes, 0, 4) === 'dex\n') return 'dex';
  if (startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) return 'elf';
  if (startsWith(bytes, [0x4d, 0x5a])) return 'exe';
  if (ascii(bytes, 0, 6) === 'Rar!\x1a\x07') return 'rar';
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7z';
  if (startsWith(bytes, [0x1f, 0x8b])) return 'gzip';
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    // An Android package is a ZIP that carries its manifest by name.
    return findAscii(bytes, 'AndroidManifest.xml') >= 0 ? 'apk' : 'zip';
  }
  const head = ascii(bytes, 0, 512).trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) return 'html';
  if (head.startsWith('<?xml') && head.includes('<svg')) return 'svg';
  if (head.startsWith('<svg')) return 'svg';
  return 'unknown';
}

/** Where the picture's own data ends: everything after this is not the picture. */
export function imageEnd(bytes: Uint8Array, kind: FileKind): number | null {
  if (!IMAGE_KINDS.includes(kind)) return null;
  if (kind === 'jpeg') {
    const at = lastIndexOfSignature(bytes, [0xff, 0xd9]);
    return at < 0 ? null : at + 2;
  }
  if (kind === 'png') {
    const at = findAscii(bytes, 'IEND');
    return at < 0 ? null : at + 8;
  }
  if (kind === 'gif') {
    // The trailer is the last byte of the stream; a GIF that ends properly ends
    // on it.
    for (let i = bytes.length - 1; i >= Math.max(0, bytes.length - 4096); i -= 1) {
      if (bytes[i] === 0x3b) return i + 1;
    }
    return null;
  }
  if (kind === 'webp') {
    // RIFF size is the payload length, little endian, and excludes the 8 bytes.
    if (bytes.length < 8) return null;
    const size = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24);
    const end = 8 + size;
    return end > 0 && end <= bytes.length ? end : null;
  }
  if (kind === 'heic' || kind === 'mp4') {
    // ISO base media: a chain of boxes. Walk the top level and take the end of
    // the last one that fits.
    let offset = 0;
    while (offset + 8 <= bytes.length) {
      const size =
        ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
      if (size < 8) break;
      const next = offset + size;
      if (next > bytes.length) break;
      offset = next;
    }
    return offset > 0 ? offset : null;
  }
  return null;
}

function kindFromDeclared(name?: string, type?: string): FileKind | null {
  const mime = (type ?? '').toLowerCase();
  const byMime: Record<string, FileKind> = {
    'image/jpeg': 'jpeg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'image/heif': 'heic',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
    'application/vnd.android.package-archive': 'apk',
    'image/svg+xml': 'svg',
  };
  if (byMime[mime]) return byMime[mime];
  const extension = (name ?? '').toLowerCase().split('.').pop() ?? '';
  const byExtension: Record<string, FileKind> = {
    jpg: 'jpeg',
    jpeg: 'jpeg',
    png: 'png',
    gif: 'gif',
    webp: 'webp',
    heic: 'heic',
    heif: 'heic',
    pdf: 'pdf',
    zip: 'zip',
    apk: 'apk',
    exe: 'exe',
    svg: 'svg',
  };
  return byExtension[extension] ?? null;
}

/**
 * Read the file and say what it is. The bytes are the first megabyte, which is
 * enough for every signature here and for the end of a picture in practice; the
 * size comes from the file itself, so an appended tail is counted correctly.
 */
export function identifyBytes(
  bytes: Uint8Array,
  options: { name?: string; type?: string; size?: number } = {},
): FileIdentity {
  const kind = sniffKind(bytes);
  const declared = kindFromDeclared(options.name, options.type);
  const size = options.size ?? bytes.length;
  const findings: FileFinding[] = [];
  const label = FILE_LABELS[kind];

  const isPicture = IMAGE_KINDS.includes(kind);
  if (!isPicture && PAYLOAD_KINDS.includes(kind)) {
    // The file is not a picture at all. If anything said it was, that is the
    // finding; even if nothing did, an app or a program is not something to open
    // as a picture.
    findings.push({
      code: 'FILE_NOT_AN_IMAGE',
      severity: 'high',
      params: { kind: label, declared: declared ? FILE_LABELS[declared] : '' },
    });
  } else if (declared && declared !== kind && IMAGE_KINDS.includes(declared) && !isPicture) {
    findings.push({
      code: 'FILE_TYPE_MISMATCH',
      severity: 'high',
      params: { kind: label, declared: FILE_LABELS[declared] },
    });
  }

  // A picture with something after it. The picture opens; the tail is not part
  // of it, and a tail that is an archive or a program is the polyglot shape.
  let trailing: FileIdentity['trailing'] = null;
  const ends = imageEnd(bytes, kind);
  if (isPicture && ends !== null && size > ends + 64) {
    const tail = bytes.subarray(ends, Math.min(bytes.length, ends + 65536));
    const tailKind = sniffKind(tail);
    trailing = { bytes: size - ends, kind: tailKind };
    findings.push({
      code: PAYLOAD_KINDS.includes(tailKind) ? 'FILE_TRAILING_PAYLOAD' : 'FILE_TRAILING_DATA',
      severity: PAYLOAD_KINDS.includes(tailKind) ? 'high' : 'medium',
      params: { bytes: size - ends, kind: FILE_LABELS[tailKind] },
    });
  }

  const dangerous = findings.some((finding) => finding.severity === 'high');
  return { kind, declared, imageEndsAt: ends, trailing, findings, dangerous };
}

/** The same, from a File in the browser: the head of the file and its real size. */
export async function identifyFile(file: File): Promise<FileIdentity> {
  const head = new Uint8Array(await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer());
  return identifyBytes(head, { name: file.name, type: file.type, size: file.size });
}
