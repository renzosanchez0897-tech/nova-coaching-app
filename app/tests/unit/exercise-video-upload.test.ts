import { describe, expect, it } from 'vitest';
import { exerciseVideoPath, exerciseVideoProblem, isExerciseVideoPath } from '@/lib/exercise-video';

const ACCOUNT = '11111111-2222-4333-8444-555555555555';
const OTHER_ACCOUNT = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const FILE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const MB = 1024 * 1024;

describe('where an exercise clip is kept', () => {
  it('goes in the account folder, with the extension of its type', () => {
    expect(exerciseVideoPath(ACCOUNT, FILE, 'video/mp4')).toBe(`${ACCOUNT}/${FILE}.mp4`);
    expect(exerciseVideoPath(ACCOUNT, FILE, 'video/quicktime')).toBe(`${ACCOUNT}/${FILE}.mov`);
    expect(exerciseVideoPath(ACCOUNT, FILE, 'video/webm')).toBe(`${ACCOUNT}/${FILE}.webm`);
  });

  it('has no path for a type that is not a video', () => {
    expect(exerciseVideoPath(ACCOUNT, FILE, 'image/png')).toBeNull();
  });

  it('accepts only a clip path in this account, with a video extension', () => {
    expect(isExerciseVideoPath(`${ACCOUNT}/${FILE}.mov`, ACCOUNT)).toBe(true);
    expect(isExerciseVideoPath(`${OTHER_ACCOUNT}/${FILE}.mov`, ACCOUNT)).toBe(false);
    expect(isExerciseVideoPath(`${ACCOUNT}/${FILE}.exe`, ACCOUNT)).toBe(false);
    expect(isExerciseVideoPath(`${ACCOUNT}/../${FILE}.mp4`, ACCOUNT)).toBe(false);
    expect(isExerciseVideoPath(`${ACCOUNT}/clip.mp4`, ACCOUNT)).toBe(false);
  });
});

describe('which files can be uploaded as a clip', () => {
  it('accepts MP4, MOV and WebM', () => {
    expect(exerciseVideoProblem({ type: 'video/mp4', size: 10 * MB })).toBeNull();
    expect(exerciseVideoProblem({ type: 'video/quicktime', size: 10 * MB })).toBeNull();
    expect(exerciseVideoProblem({ type: 'video/webm', size: 10 * MB })).toBeNull();
  });

  it('accepts exactly 100 MB and refuses one byte more', () => {
    expect(exerciseVideoProblem({ type: 'video/mp4', size: 100 * MB })).toBeNull();
    expect(exerciseVideoProblem({ type: 'video/mp4', size: 100 * MB + 1 })).toBe('Keep the video under 100 MB.');
  });

  it('refuses a photo, and an empty file', () => {
    expect(exerciseVideoProblem({ type: 'image/jpeg', size: 1 * MB })).toBe('Use an MP4, MOV or WebM video.');
    expect(exerciseVideoProblem({ type: 'video/mp4', size: 0 })).toBe('That video is empty.');
  });
});
