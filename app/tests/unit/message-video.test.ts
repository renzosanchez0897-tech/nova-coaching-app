import { describe, expect, it } from 'vitest';
import {
  MESSAGE_VIDEO_MAX_BYTES,
  RECORDING_AUDIO_BITS,
  RECORDING_STOP_BYTES,
  RECORDING_VIDEO_BITS,
  baseVideoType,
  clientIdFromPath,
  formatClock,
  isMessageVideoPath,
  isVideoExpired,
  messageVideoPath,
  messageVideoProblem,
  pickRecordingType,
  recordingSeconds,
  storedVideoBytes,
  threadVideo,
  videoExtension,
  videosToRemove,
} from '@/lib/message-video';

// The coach's screen recordings, sent in Messages: the kinds of file, the 5 minutes and 50 MB, the 14 days and the clean-up.

const ACCOUNT = '0f3c2a1e-1111-4222-8333-444455556666';
const FILE = '9b2d7e4c-aaaa-4bbb-8ccc-ddddeeeeffff';
const NOW = new Date('2026-12-29T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

describe('the kind of recording', () => {
  it('asks the browser for MP4 first, so it also plays on iPhones, then WebM', () => {
    expect(pickRecordingType(() => true)).toMatch(/^video\/mp4/);
    expect(pickRecordingType((type) => type.startsWith('video/webm'))).toBe('video/webm;codecs=vp9,opus');
    expect(pickRecordingType(() => false)).toBeNull();
  });

  it('reads the file type without the codecs, and refuses anything but MP4 and WebM', () => {
    expect(baseVideoType('video/webm;codecs=vp9,opus')).toBe('video/webm');
    expect(baseVideoType('video/mp4;codecs=avc1,mp4a.40.2')).toBe('video/mp4');
    expect(baseVideoType('video/quicktime')).toBeNull();
    expect(videoExtension('video/mp4;codecs=avc1')).toBe('mp4');
    expect(videoExtension('video/webm')).toBe('webm');
  });

  it('records at a rate where 5 minutes stays well under the 50 MB cap, and stops before the cap', () => {
    expect(((RECORDING_VIDEO_BITS + RECORDING_AUDIO_BITS) / 8) * 300).toBeLessThan(MESSAGE_VIDEO_MAX_BYTES * 0.8);
    expect(RECORDING_STOP_BYTES).toBeLessThan(MESSAGE_VIDEO_MAX_BYTES);
  });
});

describe('where a video goes', () => {
  it('sits in the account folder, under its file id and its own extension', () => {
    expect(messageVideoPath(ACCOUNT, FILE, 'video/webm;codecs=vp9')).toBe(`${ACCOUNT}/${FILE}.webm`);
    expect(messageVideoPath(ACCOUNT, FILE, 'video/mov')).toBeNull();
  });

  it('trusts only a path of this account, in that exact shape', () => {
    expect(isMessageVideoPath(`${ACCOUNT}/${FILE}.mp4`, ACCOUNT)).toBe(true);
    expect(isMessageVideoPath(`${ACCOUNT}/${FILE}.mov`, ACCOUNT)).toBe(false);
    expect(isMessageVideoPath(`${FILE}/${FILE}.mp4`, ACCOUNT)).toBe(false);
    expect(isMessageVideoPath(`${ACCOUNT}/../${FILE}.mp4`, ACCOUNT)).toBe(false);
    expect(isMessageVideoPath(`${ACCOUNT}/${FILE}.mp4/x`, ACCOUNT)).toBe(false);
  });
});

describe('what can be sent', () => {
  it('takes a WebM or MP4 of up to 5 minutes and 50 MB', () => {
    expect(messageVideoProblem({ type: 'video/webm', size: 20_000_000, seconds: 300 })).toBeNull();
    expect(messageVideoProblem({ type: 'video/webm', size: 20_000_000, seconds: 301 })).toBe('Keep the video to 5 minutes.');
    expect(messageVideoProblem({ type: 'video/mp4', size: MESSAGE_VIDEO_MAX_BYTES + 1, seconds: 60 })).toMatch(/over 50 MB/);
    expect(messageVideoProblem({ type: 'video/mp4', size: 0, seconds: 60 })).toMatch(/empty/);
    expect(messageVideoProblem({ type: 'video/x-matroska', size: 100, seconds: 60 })).toMatch(/cannot send/);
  });

  it('counts the length in whole seconds, between 1 second and 5 minutes', () => {
    expect(recordingSeconds(1000, 126_400)).toBe(125);
    expect(recordingSeconds(1000, 1100)).toBe(1);
    expect(recordingSeconds(0, 310_000)).toBe(300);
  });

  it('writes the clock as minutes and seconds', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65.9)).toBe('1:05');
    expect(formatClock(300)).toBe('5:00');
  });

  it('suggests the client whose page the coach was on', () => {
    expect(clientIdFromPath(`/coach/clients/${FILE}/training`)).toBe(FILE);
    expect(clientIdFromPath(`/coach/clients/${FILE}`)).toBe(FILE);
    expect(clientIdFromPath('/coach/clients')).toBeNull();
    expect(clientIdFromPath('/coach/messages')).toBeNull();
  });
});

describe('the 14 days', () => {
  it('shows a video for 14 days, then says it has expired', () => {
    expect(isVideoExpired(daysAgo(13.9), NOW)).toBe(false);
    expect(isVideoExpired(daysAgo(14.1), NOW)).toBe(true);
    const urls = new Map([['a.webm', 'https://signed/a']]);
    expect(threadVideo({ video_path: 'a.webm', video_seconds: 90, created_at: daysAgo(1) }, urls, NOW)).toEqual({ url: 'https://signed/a', seconds: 90, expired: false });
    expect(threadVideo({ video_path: 'a.webm', video_seconds: 90, created_at: daysAgo(15) }, urls, NOW)).toEqual({ url: null, seconds: 90, expired: true });
    expect(threadVideo({ video_path: null, video_seconds: null, created_at: daysAgo(1) }, urls, NOW)).toBeNull();
  });

  it('removes videos sent over 14 days ago and uploads never sent after an hour, and counts the rest', () => {
    const files = [
      { path: 'old-sent', createdAt: daysAgo(15), size: 30 },
      { path: 'new-sent', createdAt: daysAgo(2), size: 20 },
      { path: 'never-sent', createdAt: daysAgo(0.1), size: 10 },
      { path: 'uploading-now', createdAt: daysAgo(0.01), size: 5 },
    ];
    const removing = videosToRemove(files, new Set(['old-sent', 'new-sent']), NOW);
    expect(removing).toEqual(['old-sent', 'never-sent']);
    expect(storedVideoBytes(files, removing)).toBe(25);
  });
});
