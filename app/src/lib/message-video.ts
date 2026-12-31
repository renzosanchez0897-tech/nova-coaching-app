// Screen recordings that a coach sends in Messages (Record, under Tools). Shared by the server and the browser, so no
// server-only imports here. The database repeats the path, length and type rules (send_video_message and the bucket).

export const MESSAGE_VIDEO_BUCKET = 'message-videos';

// A video is at most 5 minutes. At the bit rates below that is about 40 MB, under the project's 50 MB cap for one file.
export const MESSAGE_VIDEO_MAX_SECONDS = 300;
export const MESSAGE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
// The recorder stops by itself a little before the cap, so the file always fits.
export const RECORDING_STOP_BYTES = 48 * 1024 * 1024;
export const RECORDING_VIDEO_BITS = 1_000_000;
export const RECORDING_AUDIO_BITS = 64_000;

// The free plan has 1 GB of storage in all. A video is removed 14 days after it was sent, an upload that was never sent
// after an hour, and an account keeps at most 600 MB of videos at a time.
export const MESSAGE_VIDEO_KEEP_DAYS = 14;
export const MESSAGE_VIDEO_ACCOUNT_BYTES = 600 * 1024 * 1024;
const UNSENT_GRACE_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const MESSAGE_VIDEO_TYPES = ['video/mp4', 'video/webm'] as const;
export type MessageVideoType = (typeof MESSAGE_VIDEO_TYPES)[number];

// The kinds the browser is asked for, best first. MP4 (H.264) also plays on iPhones; WebM is the fallback in browsers that
// cannot record MP4.
export const RECORDING_TYPES = [
  'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=avc1,opus',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

/** The first kind of recording this browser supports, or null when it supports none. */
export function pickRecordingType(isSupported: (type: string) => boolean): string | null {
  return RECORDING_TYPES.find((type) => isSupported(type)) ?? null;
}

/** "video/webm;codecs=vp9,opus" is a video/webm file. Null for anything that is not MP4 or WebM. */
export function baseVideoType(type: string): MessageVideoType | null {
  const base = type.split(';')[0].trim().toLowerCase();
  return (MESSAGE_VIDEO_TYPES as readonly string[]).includes(base) ? (base as MessageVideoType) : null;
}

const EXTENSION: Record<MessageVideoType, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm' };

export function videoExtension(type: string): string {
  const base = baseVideoType(type);
  return base ? EXTENSION[base] : 'webm';
}

/** Where a video goes: the account's folder, then the file id with the file's own extension. */
export function messageVideoPath(accountId: string, fileId: string, type: string): string | null {
  const base = baseVideoType(type);
  return base ? `${accountId}/${fileId}.${EXTENSION[base]}` : null;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Whether a path is one of this account's video paths. Checked before the server trusts a path the browser sends back. */
export function isMessageVideoPath(path: string, accountId: string): boolean {
  return new RegExp(`^${accountId}/${UUID}\\.(webm|mp4)$`).test(path);
}

/** Why a recording cannot be sent, or null when it can. */
export function messageVideoProblem(video: { type: string; size: number; seconds: number }): string | null {
  if (!baseVideoType(video.type)) return 'This browser recorded a kind of video NOVA cannot send. Download it instead.';
  if (!(video.size > 0)) return 'The recording is empty. Record it again.';
  if (video.size > MESSAGE_VIDEO_MAX_BYTES) return 'The video is over 50 MB, so it cannot be sent. Download it instead.';
  if (!(video.seconds >= 1)) return 'The recording is empty. Record it again.';
  if (video.seconds > MESSAGE_VIDEO_MAX_SECONDS) return 'Keep the video to 5 minutes.';
  return null;
}

/** How long a recording took, in whole seconds: at least 1, at most the 5 minutes. */
export function recordingSeconds(startedAt: number, stoppedAt: number): number {
  return Math.min(MESSAGE_VIDEO_MAX_SECONDS, Math.max(1, Math.round((stoppedAt - startedAt) / 1000)));
}

/** A video is removed 14 days after it was sent. The thread then says so instead of showing it. */
export function isVideoExpired(sentAt: string, now: Date = new Date()): boolean {
  return now.getTime() - new Date(sentAt).getTime() > MESSAGE_VIDEO_KEEP_DAYS * DAY_MS;
}

// The video of one message, as the chat bubble shows it. The address is null once the 14 days are over, or when it could
// not be signed.
export type ThreadVideo = { url: string | null; seconds: number; expired: boolean };
export type VideoColumns = { video_path?: string | null; video_seconds?: number | null; created_at: string };

/** The video of one message, for the chat bubble. Null for a message without one (or a deleted one). */
export function threadVideo(row: VideoColumns, urls: ReadonlyMap<string, string>, now: Date = new Date()): ThreadVideo | null {
  if (!row.video_path || !row.video_seconds) return null;
  const expired = isVideoExpired(row.created_at, now);
  return { url: expired ? null : (urls.get(row.video_path) ?? null), seconds: row.video_seconds, expired };
}

export type StoredVideo = { path: string; createdAt: string; size: number };

/** The files to remove: sent more than 14 days ago, or uploaded over an hour ago and never sent. */
export function videosToRemove(files: readonly StoredVideo[], sent: ReadonlySet<string>, now: Date = new Date()): string[] {
  return files
    .filter((file) => {
      const age = now.getTime() - new Date(file.createdAt).getTime();
      return age > MESSAGE_VIDEO_KEEP_DAYS * DAY_MS || (!sent.has(file.path) && age > UNSENT_GRACE_MS);
    })
    .map((file) => file.path);
}

/** The space the account's videos take, without the files about to be removed. */
export function storedVideoBytes(files: readonly StoredVideo[], removing: readonly string[]): number {
  const gone = new Set(removing);
  return files.filter((file) => !gone.has(file.path)).reduce((sum, file) => sum + file.size, 0);
}

/** 125 seconds is "2:05". */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The client page the coach was on, from the address, so the recording can be sent to that client. */
export function clientIdFromPath(pathname: string): string | null {
  const match = new RegExp(`^/coach/clients/(${UUID})(/|$)`).exec(pathname);
  return match ? match[1] : null;
}

// The webcam bubble's three sizes, in CSS pixels across.
export const CAMERA_SIZES = { small: 128, medium: 192, large: 288 } as const;
export type CameraSize = keyof typeof CAMERA_SIZES;
export const CAMERA_SIZE_NAMES: CameraSize[] = ['small', 'medium', 'large'];

export function isCameraSize(value: unknown): value is CameraSize {
  return typeof value === 'string' && Object.hasOwn(CAMERA_SIZES, value);
}
