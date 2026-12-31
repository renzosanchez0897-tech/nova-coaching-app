// How an exercise's clip is shown to the client. Only secure (https) links are used at all. A direct video file plays on the
// page; any other secure link opens in a new tab.
import { VIDEO_LIMIT_BYTES, VIDEO_TYPES } from '@/lib/media/limits';

const DIRECT_FILE = /\.(mp4|webm|mov)(\?[^#]*)?$/i;

// A clip a coach uploads for the library. It is kept in the exercise-videos bucket, under the account's own folder.
export const EXERCISE_VIDEO_BUCKET = 'exercise-videos';

const EXTENSION: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

/** Where a clip goes: the account's folder, then a file name with the file's own extension. */
export function exerciseVideoPath(accountId: string, fileId: string, contentType: string): string | null {
  const extension = EXTENSION[contentType];
  return extension ? `${accountId}/${fileId}.${extension}` : null;
}

/** Why a file cannot be uploaded as a clip, or null when it can. */
export function exerciseVideoProblem(file: { type: string; size: number }): string | null {
  if (!(VIDEO_TYPES as readonly string[]).includes(file.type)) return 'Use an MP4, MOV or WebM video.';
  if (!(file.size > 0)) return 'That video is empty.';
  if (file.size > VIDEO_LIMIT_BYTES) return 'Keep the video under 100 MB.';
  return null;
}

/** Whether a path is one of this account's clip paths. Checked before the server trusts a path the browser sends back. */
export function isExerciseVideoPath(path: string, accountId: string): boolean {
  const prefix = `${accountId}/`;
  if (!path.startsWith(prefix)) return false;
  return /^[0-9a-f-]{36}\.(mp4|mov|webm)$/.test(path.slice(prefix.length));
}

export function isSecureLink(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^https:\/\/\S+$/.test(url);
}

export function videoKind(url: string | null | undefined): 'file' | 'link' | null {
  if (!isSecureLink(url)) return null;
  return DIRECT_FILE.test(url) ? 'file' : 'link';
}
