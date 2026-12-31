import { randomUUID } from 'node:crypto';
import type { Checked } from './storage';

// The client's profile photo. It lives in the client-media bucket, in the client's own folder, under profile/:
// <account id>/<client id>/profile/<random id>.jpg. Storage's existing client policies already let a client add, read and
// remove objects there, so no table is needed: the newest file in the folder is the photo, and older ones are removed
// once a new one is in place. The browser crops and shrinks the photo to a 512 px square JPEG before it uploads.

export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const AVATAR_LIMIT_BYTES = 5 * 1024 * 1024;
export const AVATAR_VIEW_SECONDS = 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXTENSIONS: Record<(typeof AVATAR_TYPES)[number], string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export function avatarFolder(accountId: string, clientId: string): string {
  return `${accountId}/${clientId}/profile`;
}

export function planAvatarPath(accountId: string, clientId: string, mime: string, size: number, makeId: () => string = randomUUID): Checked<string> {
  if (!UUID.test(accountId) || !UUID.test(clientId)) return { ok: false, code: 'invalid_path', message: 'Your profile could not be found.' };
  if (!(AVATAR_TYPES as readonly string[]).includes(mime)) return { ok: false, code: 'bad_type', message: 'Use a jpeg, png or webp photo.' };
  if (!Number.isInteger(size) || size < 1 || size > AVATAR_LIMIT_BYTES) return { ok: false, code: 'bad_size', message: 'The photo must be under 5 MB.' };
  return { ok: true, value: `${avatarFolder(accountId, clientId)}/${makeId()}.${EXTENSIONS[mime as (typeof AVATAR_TYPES)[number]]}` };
}

// A photo file directly in the client's own profile folder, and nothing else.
export function isOwnAvatarPath(path: string, accountId: string, clientId: string): boolean {
  const folder = `${avatarFolder(accountId, clientId)}/`;
  if (!path.startsWith(folder) || path.includes('..')) return false;
  return /^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(path.slice(folder.length));
}

// The photo files among the folder's files, newest first. Folder placeholders and other files are skipped.
export function avatarNamesNewestFirst(files: { name: string; created_at: string | null }[]): string[] {
  return files
    .filter((file) => /^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(file.name))
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
    .map((file) => file.name);
}
