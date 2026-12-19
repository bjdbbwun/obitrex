// ---------------------------------------------------------------------------
// The picture a share sheet handed over.
//
// A phone cannot put a file in a URL, so the service worker keeps the shared
// picture in a cache and sends the person to the share screen. This reads it
// once and deletes it: the same rule as everywhere else, nothing is kept.
// ---------------------------------------------------------------------------

export const SHARE_CACHE = 'sussbury-share-v1';

export interface SharedFields {
  title: string;
  text: string;
  url: string;
  at: number;
  hasImage: boolean;
}

export interface SharedPayload {
  fields: SharedFields;
  file: File | null;
}

/** The cache API, or null when the browser has none (private mode, old browser). */
function cacheStore(): CacheStorage | null {
  if (typeof caches === 'undefined') return null;
  return caches;
}

export async function readSharedPayload(): Promise<SharedPayload | null> {
  const store = cacheStore();
  if (!store) return null;
  try {
    const cache = await store.open(SHARE_CACHE);
    const fieldsResponse = await cache.match('/shared-fields');
    if (!fieldsResponse) return null;
    const fields = (await fieldsResponse.json()) as SharedFields;
    let file: File | null = null;
    const imageResponse = await cache.match('/shared-image');
    if (imageResponse) {
      const blob = await imageResponse.blob();
      const name = decodeURIComponent(imageResponse.headers.get('X-File-Name') ?? 'shared-image');
      file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    }
    return { fields, file };
  } catch {
    return null;
  }
}

/** Read once, then gone: the picture is not left in the cache. */
export async function clearSharedPayload(): Promise<void> {
  const store = cacheStore();
  if (!store) return;
  try {
    const cache = await store.open(SHARE_CACHE);
    await cache.delete('/shared-fields');
    await cache.delete('/shared-image');
  } catch {
    /* nothing to clear */
  }
}
