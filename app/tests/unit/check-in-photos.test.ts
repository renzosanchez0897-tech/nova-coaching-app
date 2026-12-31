import { describe, expect, it } from 'vitest';
import {
  declaredVideoMatches,
  localMediaProblem,
  localPhotoProblem,
  localVideoProblem,
  ownedPhotoPath,
  PHOTO_ACCEPT,
  photoIdsBySubmission,
  sniffVideo,
  VIDEO_ACCEPT,
} from '@/lib/media/check-in-photos';
import { PHOTO_LIMIT_BYTES, PHOTO_TYPES, VIDEO_LIMIT_BYTES, VIDEO_TYPES } from '@/lib/media/limits';
import { planMediaPath } from '@/lib/media/storage';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const CLIENT = '22222222-2222-4222-8222-222222222222';
const OTHER_CLIENT = '33333333-3333-4333-8333-333333333333';

describe('localPhotoProblem', () => {
  it('accepts jpeg, png and webp within the size limit', () => {
    for (const type of PHOTO_TYPES) {
      expect(localPhotoProblem({ size: 1024, type })).toBeNull();
    }
  });

  it('refuses any other type', () => {
    expect(localPhotoProblem({ size: 1024, type: 'image/gif' })).toBe('Photos must be jpeg, png or webp.');
    expect(localPhotoProblem({ size: 1024, type: '' })).toBe('Photos must be jpeg, png or webp.');
  });

  it('refuses empty files and files over 15 MB', () => {
    expect(localPhotoProblem({ size: 0, type: 'image/png' })).toBe('Photos must be between 1 byte and 15 MB.');
    expect(localPhotoProblem({ size: PHOTO_LIMIT_BYTES + 1, type: 'image/png' })).toBe('Photos must be between 1 byte and 15 MB.');
    expect(localPhotoProblem({ size: PHOTO_LIMIT_BYTES, type: 'image/png' })).toBeNull();
  });

  it('accepts only the three photo types in the file picker', () => {
    expect(PHOTO_ACCEPT).toBe('image/jpeg,image/png,image/webp');
  });
});

describe('ownedPhotoPath', () => {
  it('accepts a path in this account and this client folder', () => {
    expect(ownedPhotoPath(`${ACCOUNT}/${CLIENT}/a1b2.jpg`, ACCOUNT, CLIENT)).toBe(true);
  });

  it('refuses another client, another account, a traversal and an empty name', () => {
    expect(ownedPhotoPath(`${ACCOUNT}/${OTHER_CLIENT}/a1b2.jpg`, ACCOUNT, CLIENT)).toBe(false);
    expect(ownedPhotoPath(`${OTHER_CLIENT}/${CLIENT}/a1b2.jpg`, ACCOUNT, CLIENT)).toBe(false);
    expect(ownedPhotoPath(`${ACCOUNT}/${CLIENT}/../${OTHER_CLIENT}/a.jpg`, ACCOUNT, CLIENT)).toBe(false);
    expect(ownedPhotoPath(`${ACCOUNT}/${CLIENT}`, ACCOUNT, CLIENT)).toBe(false);
  });

  it('refuses a path longer than the storage column allows', () => {
    expect(ownedPhotoPath(`${ACCOUNT}/${CLIENT}/${'x'.repeat(300)}.jpg`, ACCOUNT, CLIENT)).toBe(false);
  });
});

describe('localVideoProblem', () => {
  it('accepts mp4, mov and webm within the size limit', () => {
    for (const type of VIDEO_TYPES) {
      expect(localVideoProblem({ size: 1024, type })).toBeNull();
    }
  });

  it('refuses photo types and any other type', () => {
    expect(localVideoProblem({ size: 1024, type: 'image/png' })).toBe('Videos must be mp4, mov or webm.');
    expect(localVideoProblem({ size: 1024, type: 'video/x-msvideo' })).toBe('Videos must be mp4, mov or webm.');
  });

  it('refuses empty files and files over 100 MB', () => {
    expect(localVideoProblem({ size: 0, type: 'video/mp4' })).toBe('Videos must be between 1 byte and 100 MB.');
    expect(localVideoProblem({ size: VIDEO_LIMIT_BYTES + 1, type: 'video/mp4' })).toBe('Videos must be between 1 byte and 100 MB.');
    expect(localVideoProblem({ size: VIDEO_LIMIT_BYTES, type: 'video/quicktime' })).toBeNull();
  });

  it('picks the check by kind', () => {
    expect(localMediaProblem('video', { size: 1024, type: 'video/webm' })).toBeNull();
    expect(localMediaProblem('photo', { size: 1024, type: 'video/webm' })).toBe('Photos must be jpeg, png or webp.');
    expect(VIDEO_ACCEPT).toBe('video/mp4,video/quicktime,video/webm');
  });
});

describe('sniffVideo', () => {
  const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]); // ....ftypisom
  const quicktime = new Uint8Array([0, 0, 0, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20]); // ....ftypqt
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f]);

  it('recognises an MP4 or QuickTime file and a WebM file from their first bytes', () => {
    expect(sniffVideo(mp4)).toBe('mp4');
    expect(sniffVideo(quicktime)).toBe('mp4');
    expect(sniffVideo(webm)).toBe('webm');
  });

  it('refuses a photo, a text file and bytes too short to tell', () => {
    expect(sniffVideo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBeNull();
    expect(sniffVideo(new TextEncoder().encode('hello there, this is text'))).toBeNull();
    expect(sniffVideo(new Uint8Array([0, 0, 0, 0x18]))).toBeNull();
  });

  it('matches the declared type to the family the bytes show', () => {
    expect(declaredVideoMatches('mp4', 'video/mp4')).toBe(true);
    expect(declaredVideoMatches('mp4', 'video/quicktime')).toBe(true);
    expect(declaredVideoMatches('mp4', 'video/webm')).toBe(false);
    expect(declaredVideoMatches('webm', 'video/webm')).toBe(true);
    expect(declaredVideoMatches('webm', 'video/mp4')).toBe(false);
  });
});

describe('planMediaPath', () => {
  const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
  const CLIENT_ID = '22222222-2222-4222-8222-222222222222';
  const fixedId = () => 'abc';

  it('keeps a video in the client folder with an extension for its type', () => {
    expect(planMediaPath(ACCOUNT_ID, CLIENT_ID, 'video/quicktime', 1024, fixedId)).toEqual({
      ok: true,
      value: `${ACCOUNT_ID}/${CLIENT_ID}/abc.mov`,
    });
    expect(planMediaPath(ACCOUNT_ID, CLIENT_ID, 'video/mp4', 1024, fixedId)).toMatchObject({ value: `${ACCOUNT_ID}/${CLIENT_ID}/abc.mp4` });
  });

  it('gives a photo the photo limit and a video the video limit', () => {
    expect(planMediaPath(ACCOUNT_ID, CLIENT_ID, 'image/png', PHOTO_LIMIT_BYTES + 1, fixedId)).toMatchObject({ ok: false, code: 'bad_size' });
    expect(planMediaPath(ACCOUNT_ID, CLIENT_ID, 'video/mp4', VIDEO_LIMIT_BYTES + 1, fixedId)).toMatchObject({ ok: false, code: 'bad_size' });
    expect(planMediaPath(ACCOUNT_ID, CLIENT_ID, 'video/mp4', 50 * 1024 * 1024, fixedId)).toMatchObject({ ok: true });
  });

  it('refuses any other type', () => {
    expect(planMediaPath(ACCOUNT_ID, CLIENT_ID, 'application/pdf', 1024, fixedId)).toMatchObject({ ok: false, code: 'bad_type' });
  });
});

describe('photoIdsBySubmission', () => {
  it('groups media ids by check-in, keeping the order the rows came in', () => {
    const grouped = photoIdsBySubmission([
      { id: 'p1', submission_id: 's1' },
      { id: 'p2', submission_id: 's2' },
      { id: 'p3', submission_id: 's1' },
    ]);
    expect(grouped.get('s1')).toEqual(['p1', 'p3']);
    expect(grouped.get('s2')).toEqual(['p2']);
    expect(grouped.get('s3')).toBeUndefined();
  });

  it('is empty when there are no photos', () => {
    expect(photoIdsBySubmission([]).size).toBe(0);
  });
});
