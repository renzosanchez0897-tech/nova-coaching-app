import { randomUUID } from 'node:crypto';
import { addDays, isIsoDate } from './dates';

// Blood work the client uploads: a PDF, or a JPEG or PNG photo of the report. The bytes are checked from the stored file,
// never from the browser's word.

export const LAB_BUCKET = 'client-labs';
export const LAB_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type LabMime = (typeof LAB_TYPES)[number];
export const LAB_LIMIT_BYTES = 15 * 1024 * 1024;
const TITLE_MAX = 120;
const PATH_MAX = 300;

const EXTENSIONS: Record<LabMime, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export function isLabMime(value: string): value is LabMime {
  return (LAB_TYPES as readonly string[]).includes(value);
}

export type LabUploadInput = { title: string; takenOn: string; mime: string; size: number };

export type LabUploadCheck =
  | { ok: true; value: { title: string; takenOn: string; mime: LabMime; size: number } }
  | { ok: false; message: string };

// What the client typed about the file, and the file's type and size. A test date may be one day ahead, for time zones.
export function checkLabUpload(input: LabUploadInput, today: string): LabUploadCheck {
  const title = input.title.trim();
  if (title === '' || title.length > TITLE_MAX) return { ok: false, message: `Name the upload, up to ${TITLE_MAX} characters.` };
  if (!isIsoDate(input.takenOn)) return { ok: false, message: 'Enter the date the blood test was taken.' };
  if (input.takenOn > addDays(today, 1)) return { ok: false, message: 'The date taken cannot be in the future.' };
  if (!isLabMime(input.mime)) return { ok: false, message: 'Upload a PDF, JPEG or PNG file.' };
  if (!Number.isInteger(input.size) || input.size < 1 || input.size > LAB_LIMIT_BYTES) {
    return { ok: false, message: 'The file must be between 1 byte and 15 MB.' };
  }
  return { ok: true, value: { title, takenOn: input.takenOn, mime: input.mime, size: input.size } };
}

// <account id>/<client id>/<random id>.<extension>. The name is random, so no file name from the client reaches storage.
export function planLabPath(accountId: string, clientId: string, mime: LabMime, makeId: () => string = randomUUID): string {
  return `${accountId}/${clientId}/${makeId()}.${EXTENSIONS[mime]}`;
}

// The path must sit under this account and this client, and must not climb out of its folder.
export function labPathOwned(path: string, accountId: string, clientId: string): boolean {
  return path.length <= PATH_MAX && path.startsWith(`${accountId}/${clientId}/`) && !path.includes('..') && !path.includes('//');
}

// The type a file really is, from its first bytes. Null when it is none of the three.
export function sniffLab(bytes: Uint8Array): LabMime | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return 'application/pdf'; // %PDF-
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  return null;
}
