import { describe, expect, it } from 'vitest';
import {
  checkStored,
  createViewUrl,
  MAX_UPLOAD_RETRIES,
  planPhotoPath,
  putWithRetry,
  uploadPhoto,
  VIEW_URL_SECONDS,
} from '@/lib/media/storage';
import { fakeStorage } from '../import/fake-storage';

const ACCOUNT = '00000000-0000-4000-8000-a00000000001';
const CLIENT = '00000000-0000-4000-8000-c00000000001';
const BYTES = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

const sleeps = (): { record: number[]; sleep: (ms: number) => Promise<void> } => {
  const record: number[] = [];
  return { record, sleep: async (ms) => void record.push(ms) };
};

describe('path rules: account folder, client folder, a random name with an extension for the type', () => {
  it('builds <account>/<client>/<random>.<extension>, and the extension follows the type', () => {
    const png = planPhotoPath(ACCOUNT, CLIENT, 'image/png', 100, () => 'abc');
    expect(png).toEqual({ ok: true, value: `${ACCOUNT}/${CLIENT}/abc.png` });
    expect(planPhotoPath(ACCOUNT, CLIENT, 'image/jpeg', 100, () => 'x')).toMatchObject({ value: `${ACCOUNT}/${CLIENT}/x.jpg` });
    expect(planPhotoPath(ACCOUNT, CLIENT, 'image/webp', 100, () => 'x')).toMatchObject({ value: `${ACCOUNT}/${CLIENT}/x.webp` });
  });

  it('refuses a type other than jpeg, png or webp, a size outside 1 byte to 15 MB, and a folder that is not a uuid', () => {
    expect(planPhotoPath(ACCOUNT, CLIENT, 'image/gif', 100)).toMatchObject({ ok: false, code: 'bad_type' });
    expect(planPhotoPath(ACCOUNT, CLIENT, 'image/png', 0)).toMatchObject({ ok: false, code: 'bad_size' });
    expect(planPhotoPath(ACCOUNT, CLIENT, 'image/png', 15 * 1024 * 1024 + 1)).toMatchObject({ ok: false, code: 'bad_size' });
    expect(planPhotoPath(ACCOUNT, CLIENT, 'image/png', 15 * 1024 * 1024)).toMatchObject({ ok: true });
    expect(planPhotoPath('not-a-uuid', CLIENT, 'image/png', 10)).toMatchObject({ ok: false, code: 'invalid_path' });
    expect(planPhotoPath(ACCOUNT, '../x', 'image/png', 10)).toMatchObject({ ok: false, code: 'invalid_path' });
  });
});

describe('retry: 5xx and network errors are retried up to 3 times with backoff; 4xx is not', () => {
  it('a 5xx twice, then a 201, succeeds on the third attempt, with backoff of 250 then 500 ms', async () => {
    const fake = fakeStorage();
    const { record, sleep } = sleeps();
    const result = await putWithRetry(fake.put((call) => (call < 3 ? 503 : 201)), 'https://fake.test/upload/p', BYTES, 'image/png', sleep);
    expect(result).toEqual({ ok: true, attempts: 3 });
    expect(record).toEqual([250, 500]);
  });

  it('a 4xx is not retried: one attempt, no waiting', async () => {
    const fake = fakeStorage();
    const { record, sleep } = sleeps();
    const result = await putWithRetry(fake.put(() => 403), 'https://fake.test/upload/p', BYTES, 'image/png', sleep);
    expect(result).toEqual({ ok: false, reason: 'client_error', attempts: 1 });
    expect(record).toEqual([]);
  });

  it('a network error is retried, and gives up after 3 retries (4 attempts in all, backoff 250, 500, 1000)', async () => {
    const fake = fakeStorage();
    const { record, sleep } = sleeps();
    const result = await putWithRetry(fake.put(() => 'throw'), 'https://fake.test/upload/p', BYTES, 'image/png', sleep);
    expect(result).toEqual({ ok: false, reason: 'network', attempts: MAX_UPLOAD_RETRIES + 1 });
    expect(record).toEqual([250, 500, 1000]);
  });

  it('a 5xx that never clears gives up as a server error after 4 attempts', async () => {
    const fake = fakeStorage();
    const { sleep } = sleeps();
    const result = await putWithRetry(fake.put(() => 500), 'https://fake.test/upload/p', BYTES, 'image/png', sleep);
    expect(result).toEqual({ ok: false, reason: 'server_error', attempts: 4 });
  });
});

describe('verification: the object is checked against storage\'s own metadata', () => {
  it('a missing object, a wrong size and a wrong type are each refused', async () => {
    const fake = fakeStorage();
    expect(await checkStored(fake.storage, 'a/b/c.png', { size: 7, mime: 'image/png' })).toEqual({ ok: false, reason: 'missing' });
    await fake.put()(`https://fake.test/upload/a/b/c.png`, BYTES, 'image/png');
    expect(await checkStored(fake.storage, 'a/b/c.png', { size: 8, mime: 'image/png' })).toEqual({ ok: false, reason: 'size_mismatch' });
    expect(await checkStored(fake.storage, 'a/b/c.png', { size: 7, mime: 'image/jpeg' })).toEqual({ ok: false, reason: 'type_mismatch' });
    expect(await checkStored(fake.storage, 'a/b/c.png', { size: 7, mime: 'image/png' })).toEqual({ ok: true });
  });

  it('a stored object whose size or type differs from what was sent is removed, and the upload is reported as failed', async () => {
    const fake = fakeStorage();
    const { sleep } = sleeps();
    const path = `${ACCOUNT}/${CLIENT}/x.jpg`;
    // A stand-in that stores a different size, and then a different type, than the bytes sent.
    const lyingSize: import('@/lib/media/storage').RawPut = async (url, body) => {
      fake.objects.set(url.replace('https://fake.test/upload/', ''), { size: body.length + 1, contentType: 'image/jpeg' });
      return { status: 200 };
    };
    const bySize = await uploadPhoto({ storage: fake.storage, put: lyingSize, sleep }, { path, body: BYTES, mime: 'image/jpeg' });
    expect(bySize).toEqual({ ok: false, reason: 'size_mismatch', attempts: 1 });
    expect(fake.removed).toEqual([path]);
    expect(fake.objects.has(path)).toBe(false);

    const lyingType: import('@/lib/media/storage').RawPut = async (url, body) => {
      fake.objects.set(url.replace('https://fake.test/upload/', ''), { size: body.length, contentType: 'image/png' });
      return { status: 200 };
    };
    const byType = await uploadPhoto({ storage: fake.storage, put: lyingType, sleep }, { path, body: BYTES, mime: 'image/jpeg' });
    expect(byType).toEqual({ ok: false, reason: 'type_mismatch', attempts: 1 });
    expect(fake.removed).toEqual([path, path]);
  });

  it('a correct upload is kept', async () => {
    const fake = fakeStorage();
    const { sleep } = sleeps();
    const path = `${ACCOUNT}/${CLIENT}/ok.png`;
    const outcome = await uploadPhoto({ storage: fake.storage, put: fake.put(), sleep }, { path, body: BYTES, mime: 'image/png' });
    expect(outcome).toEqual({ ok: true, attempts: 1 });
    expect(fake.removed).toEqual([]);
    expect(fake.objects.has(path)).toBe(true);
  });
});

describe('view URLs: signed for 5 minutes, created on request', () => {
  it('asks storage for a URL that expires after 300 seconds, and nothing is kept', async () => {
    const fake = fakeStorage();
    const url = await createViewUrl(fake.storage, `${ACCOUNT}/${CLIENT}/x.png`);
    expect(VIEW_URL_SECONDS).toBe(300);
    expect(fake.viewCalls).toEqual([{ path: `${ACCOUNT}/${CLIENT}/x.png`, seconds: 300 }]);
    expect(url).toContain('expires=300');
  });
});
