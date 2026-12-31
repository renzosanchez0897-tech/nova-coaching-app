import { describe, expect, it } from 'vitest';
import { avatarFolder, avatarNamesNewestFirst, isOwnAvatarPath, planAvatarPath } from '@/lib/media/avatar';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const CLIENT = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const ID = '44444444-4444-4444-8444-444444444444';

describe('profile photo paths', () => {
  it('puts the photo in the client profile folder', () => {
    expect(planAvatarPath(ACCOUNT, CLIENT, 'image/jpeg', 40_000, () => ID)).toEqual({ ok: true, value: `${ACCOUNT}/${CLIENT}/profile/${ID}.jpg` });
  });

  it('refuses other types, empty files and files over 5 MB', () => {
    expect(planAvatarPath(ACCOUNT, CLIENT, 'image/gif', 10).ok).toBe(false);
    expect(planAvatarPath(ACCOUNT, CLIENT, 'image/png', 0).ok).toBe(false);
    expect(planAvatarPath(ACCOUNT, CLIENT, 'image/png', 5 * 1024 * 1024 + 1).ok).toBe(false);
    expect(planAvatarPath('nope', CLIENT, 'image/png', 10).ok).toBe(false);
  });

  it('accepts only a photo directly in the client own profile folder', () => {
    expect(isOwnAvatarPath(`${avatarFolder(ACCOUNT, CLIENT)}/${ID}.jpg`, ACCOUNT, CLIENT)).toBe(true);
    expect(isOwnAvatarPath(`${avatarFolder(ACCOUNT, OTHER)}/${ID}.jpg`, ACCOUNT, CLIENT)).toBe(false);
    expect(isOwnAvatarPath(`${ACCOUNT}/${CLIENT}/${ID}.jpg`, ACCOUNT, CLIENT)).toBe(false);
    expect(isOwnAvatarPath(`${avatarFolder(ACCOUNT, CLIENT)}/x/${ID}.jpg`, ACCOUNT, CLIENT)).toBe(false);
    expect(isOwnAvatarPath(`${avatarFolder(ACCOUNT, CLIENT)}/../${ID}.jpg`, ACCOUNT, CLIENT)).toBe(false);
  });

  it('lists photos newest first and skips placeholders', () => {
    const older = '55555555-5555-4555-8555-555555555555.jpg';
    const newer = `${ID}.jpg`;
    expect(
      avatarNamesNewestFirst([
        { name: older, created_at: '2026-12-01T10:00:00Z' },
        { name: '.emptyFolderPlaceholder', created_at: null },
        { name: newer, created_at: '2026-12-10T10:00:00Z' },
      ]),
    ).toEqual([newer, older]);
  });
});
