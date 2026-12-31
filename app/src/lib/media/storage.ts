import { randomUUID } from 'node:crypto';
import { PHOTO_LIMIT_BYTES, PHOTO_TYPES, VIDEO_LIMIT_BYTES, VIDEO_TYPES } from './limits';

export { PHOTO_LIMIT_BYTES, PHOTO_TYPES, VIDEO_LIMIT_BYTES, VIDEO_TYPES };

// Photo storage, as pure logic over a small storage interface. The Supabase adapter is in supabase.ts; the tests use
// an in-memory stand-in. The bytes go to storage through a signed upload URL. The server verifies the object from the
// storage metadata after the upload, and only then is a check_in_media row written.

export const VIEW_URL_SECONDS = 300;
export const MAX_UPLOAD_RETRIES = 3;
export const RETRY_BASE_MS = 250;

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

export const CLIENT_MEDIA_BUCKET = 'client-media';
export const IMPORT_UPLOAD_BUCKET = 'import-uploads';

export type StoredObject = { size: number; contentType: string | null };

// What the server needs from storage. Each call takes a path inside one bucket.
export type MediaStorage = {
  // A signed URL for one PUT. Null when storage refuses to sign.
  createUploadUrl(path: string): Promise<string | null>;
  // The object's own metadata, from storage. Null when there is no object.
  info(path: string): Promise<StoredObject | null>;
  // A signed view URL that expires after expiresInSeconds.
  createViewUrl(path: string, expiresInSeconds: number): Promise<string>;
  remove(paths: string[]): Promise<void>;
  download(path: string): Promise<Uint8Array>;
};

// One PUT of the body to a signed URL. Resolves with the HTTP status; rejects on a network error.
export type RawPut = (url: string, body: Uint8Array, contentType: string) => Promise<{ status: number }>;

export type Sleep = (ms: number) => Promise<void>;

export type Checked<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// <account id>/<client id>/<random id>.<extension>. Ids are random, so no file name from the coach or the import
// reaches storage.
export function planPhotoPath(accountId: string, clientId: string, mime: string, size: number, makeId: () => string = randomUUID): Checked<string> {
  if (!UUID.test(accountId) || !UUID.test(clientId)) return { ok: false, code: 'invalid_path', message: 'The account or client could not be found.' };
  if (!(PHOTO_TYPES as readonly string[]).includes(mime)) return { ok: false, code: 'bad_type', message: 'Photos must be jpeg, png or webp.' };
  if (!Number.isInteger(size) || size < 1 || size > PHOTO_LIMIT_BYTES) return { ok: false, code: 'bad_size', message: 'Photos must be between 1 byte and 15 MB.' };
  const extension = EXTENSIONS[mime as (typeof PHOTO_TYPES)[number]];
  return { ok: true, value: `${accountId}/${clientId}/${makeId()}.${extension}` };
}

// The same path for a photo or a video of a form answer. The size limit is the one for that kind of file.
export function planMediaPath(accountId: string, clientId: string, mime: string, size: number, makeId: () => string = randomUUID): Checked<string> {
  if (!UUID.test(accountId) || !UUID.test(clientId)) return { ok: false, code: 'invalid_path', message: 'The account or client could not be found.' };
  if ((PHOTO_TYPES as readonly string[]).includes(mime)) {
    if (!Number.isInteger(size) || size < 1 || size > PHOTO_LIMIT_BYTES) return { ok: false, code: 'bad_size', message: 'Photos must be between 1 byte and 15 MB.' };
  } else if ((VIDEO_TYPES as readonly string[]).includes(mime)) {
    if (!Number.isInteger(size) || size < 1 || size > VIDEO_LIMIT_BYTES) return { ok: false, code: 'bad_size', message: 'Videos must be between 1 byte and 100 MB.' };
  } else {
    return { ok: false, code: 'bad_type', message: 'Upload a jpeg, png, webp, mp4, mov or webm file.' };
  }
  return { ok: true, value: `${accountId}/${clientId}/${makeId()}.${EXTENSIONS[mime]}` };
}

// Retries network errors and 5xx responses, up to MAX_UPLOAD_RETRIES times after the first try, with doubling backoff.
// A 4xx is not retried: the request itself is wrong, and sending it again will not change that.
export async function putWithRetry(
  put: RawPut,
  url: string,
  body: Uint8Array,
  contentType: string,
  sleep: Sleep,
): Promise<{ ok: true; attempts: number } | { ok: false; reason: 'network' | 'server_error' | 'client_error'; attempts: number }> {
  let attempts = 0;
  for (;;) {
    attempts += 1;
    let status = -1;
    try {
      status = (await put(url, body, contentType)).status;
    } catch {
      status = -1;
    }
    if (status >= 200 && status < 300) return { ok: true, attempts };
    if (status >= 400 && status < 500) return { ok: false, reason: 'client_error', attempts };
    const reason = status === -1 ? 'network' : 'server_error';
    if (attempts > MAX_UPLOAD_RETRIES) return { ok: false, reason, attempts };
    await sleep(RETRY_BASE_MS * 2 ** (attempts - 1));
  }
}

// Checks the stored object against what was sent, using storage's metadata and not the client's word.
export async function checkStored(
  storage: MediaStorage,
  path: string,
  expected: { size: number; mime: string },
): Promise<{ ok: true } | { ok: false; reason: 'missing' | 'size_mismatch' | 'type_mismatch' }> {
  const info = await storage.info(path);
  if (info === null) return { ok: false, reason: 'missing' };
  if (info.size !== expected.size) return { ok: false, reason: 'size_mismatch' };
  const type = (info.contentType ?? '').split(';')[0].trim().toLowerCase();
  if (type !== expected.mime) return { ok: false, reason: 'type_mismatch' };
  return { ok: true };
}

export type UploadOutcome = { ok: true; attempts: number } | { ok: false; reason: string; attempts: number };

// One photo: sign, PUT with retry, verify. A stored object that fails the check is removed again.
export async function uploadPhoto(
  deps: { storage: MediaStorage; put: RawPut; sleep: Sleep },
  photo: { path: string; body: Uint8Array; mime: string },
): Promise<UploadOutcome> {
  const url = await deps.storage.createUploadUrl(photo.path);
  if (url === null) return { ok: false, reason: 'signing_failed', attempts: 0 };
  const put = await putWithRetry(deps.put, url, photo.body, photo.mime, deps.sleep);
  if (!put.ok) return { ok: false, reason: put.reason, attempts: put.attempts };
  const checked = await checkStored(deps.storage, photo.path, { size: photo.body.length, mime: photo.mime });
  if (!checked.ok) {
    await deps.storage.remove([photo.path]);
    return { ok: false, reason: checked.reason, attempts: put.attempts };
  }
  return { ok: true, attempts: put.attempts };
}

// A signed view URL for a coach. Created on request and never stored.
export async function createViewUrl(storage: MediaStorage, path: string): Promise<string> {
  return storage.createViewUrl(path, VIEW_URL_SECONDS);
}
