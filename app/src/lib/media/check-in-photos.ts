import { PHOTO_LIMIT_BYTES, PHOTO_TYPES, VIDEO_LIMIT_BYTES, VIDEO_TYPES } from './limits';

// Pure rules for check-in photos and videos. Used by the browser form and the server actions, so no server-only imports.

export const PHOTO_ACCEPT = PHOTO_TYPES.join(',');
export const VIDEO_ACCEPT = VIDEO_TYPES.join(',');

export type MediaKind = 'photo' | 'video';

// The browser's check, before any bytes are sent. The server repeats it, and checks the stored bytes as well.
export function localPhotoProblem(file: { size: number; type: string }): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return 'Photos must be jpeg, png or webp.';
  if (!Number.isInteger(file.size) || file.size < 1 || file.size > PHOTO_LIMIT_BYTES) return 'Photos must be between 1 byte and 15 MB.';
  return null;
}

export function localVideoProblem(file: { size: number; type: string }): string | null {
  if (!(VIDEO_TYPES as readonly string[]).includes(file.type)) return 'Videos must be mp4, mov or webm.';
  if (!Number.isInteger(file.size) || file.size < 1 || file.size > VIDEO_LIMIT_BYTES) return 'Videos must be between 1 byte and 100 MB.';
  return null;
}

export function localMediaProblem(kind: MediaKind, file: { size: number; type: string }): string | null {
  return kind === 'video' ? localVideoProblem(file) : localPhotoProblem(file);
}

// Looks at the first bytes of a video and says which family it is: an MP4 or QuickTime file ('ftyp' box), or WebM
// (the EBML header). Anything else is not a video we accept.
export function sniffVideo(bytes: Uint8Array): 'mp4' | 'webm' | null {
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'mp4';
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  return null;
}

// The type the browser declared must belong to the family the bytes show. An MP4 family file may come as mp4 or mov.
export function declaredVideoMatches(family: 'mp4' | 'webm', declared: string): boolean {
  if (family === 'webm') return declared === 'video/webm';
  return declared === 'video/mp4' || declared === 'video/quicktime';
}

// A storage path that belongs to one client of one account: <account id>/<client id>/<file>. Anything else is refused
// before storage is asked about it.
export function ownedPhotoPath(path: string, accountId: string, clientId: string): boolean {
  return path.length <= 300 && path.startsWith(`${accountId}/${clientId}/`) && !path.includes('..');
}

// Media ids grouped by the check-in they belong to, in the order the rows came in (oldest first).
export function photoIdsBySubmission(rows: { id: string; submission_id: string }[]): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const ids = grouped.get(row.submission_id) ?? [];
    ids.push(row.id);
    grouped.set(row.submission_id, ids);
  }
  return grouped;
}
