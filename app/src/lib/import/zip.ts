import { inflateRawSync } from 'node:zlib';

// Reads an import zip without a library. Only what the importer needs: the central directory, stored and deflated
// entries, and a CRC check on each entry. A corrupt entry is recorded as a problem for that file. A damaged zip (no
// central directory, too many entries, too large) is refused as a whole.

export const MAX_ZIP_BYTES = 200 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 2000;
export const MAX_UNPACKED_BYTES = 400 * 1024 * 1024;

export class ZipReadError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export type ZipContents = {
  files: Map<string, Uint8Array>;
  // Entries that are listed but cannot be read (bad compression, bad CRC, bad size). Keyed by name, value is a code.
  unreadable: Map<string, string>;
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// A name is safe when it is relative, has no backslashes, and has no ".." segment (no path escapes).
export function isSafeEntryName(name: string): boolean {
  if (name === '' || name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/.test(name)) return false;
  return !name.split('/').some((part) => part === '..');
}

function findEndOfCentralDirectory(bytes: Buffer): number {
  // The end record is 22 bytes, plus a comment of up to 65535 bytes.
  const lowest = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= lowest; i -= 1) {
    if (bytes.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new ZipReadError('not_a_zip');
}

export function readZip(input: Uint8Array): ZipContents {
  if (input.byteLength > MAX_ZIP_BYTES) throw new ZipReadError('zip_too_large');
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const end = findEndOfCentralDirectory(bytes);
  const count = bytes.readUInt16LE(end + 10);
  const directorySize = bytes.readUInt32LE(end + 12);
  const directoryOffset = bytes.readUInt32LE(end + 16);
  if (count > MAX_ZIP_ENTRIES) throw new ZipReadError('too_many_entries');
  if (directoryOffset + directorySize > bytes.length) throw new ZipReadError('bad_central_directory');

  const files = new Map<string, Uint8Array>();
  const unreadable = new Map<string, string>();
  let position = directoryOffset;
  let unpacked = 0;
  for (let i = 0; i < count; i += 1) {
    if (position + 46 > bytes.length || bytes.readUInt32LE(position) !== 0x02014b50) {
      throw new ZipReadError('bad_central_directory');
    }
    const method = bytes.readUInt16LE(position + 10);
    const crc = bytes.readUInt32LE(position + 16);
    const compressedSize = bytes.readUInt32LE(position + 20);
    const uncompressedSize = bytes.readUInt32LE(position + 24);
    const nameLength = bytes.readUInt16LE(position + 28);
    const extraLength = bytes.readUInt16LE(position + 30);
    const commentLength = bytes.readUInt16LE(position + 32);
    const localOffset = bytes.readUInt32LE(position + 42);
    const name = bytes.subarray(position + 46, position + 46 + nameLength).toString('utf8');
    position += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith('/')) continue;
    if (!isSafeEntryName(name)) throw new ZipReadError('unsafe_entry_name');
    if (method !== 0 && method !== 8) {
      unreadable.set(name, 'unsupported_compression');
      continue;
    }
    if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== 0x04034b50) {
      unreadable.set(name, 'bad_local_header');
      continue;
    }
    const start = localOffset + 30 + bytes.readUInt16LE(localOffset + 26) + bytes.readUInt16LE(localOffset + 28);
    if (start + compressedSize > bytes.length) {
      unreadable.set(name, 'truncated');
      continue;
    }
    const raw = bytes.subarray(start, start + compressedSize);
    let data: Buffer;
    try {
      data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(1, uncompressedSize) });
    } catch {
      unreadable.set(name, 'bad_compression');
      continue;
    }
    if (data.length !== uncompressedSize) {
      unreadable.set(name, 'bad_size');
      continue;
    }
    if (crc32(data) !== crc) {
      unreadable.set(name, 'bad_crc');
      continue;
    }
    unpacked += data.length;
    if (unpacked > MAX_UNPACKED_BYTES) throw new ZipReadError('unpacked_too_large');
    files.set(name, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  }
  return { files, unreadable };
}

// A stored (uncompressed) zip, built in memory. Used to zip a folder for the command-line import, and by the tests.
export function writeZip(files: Record<string, Uint8Array | string>): Uint8Array {
  const DOS_TIME = 12 << 11;
  const DOS_DATE = ((2026 - 1980) << 9) | (11 << 5) | 19;
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  const names = Object.keys(files).sort();
  for (const name of names) {
    const content = files[name];
    const data = typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content);
    const nameBuffer = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    const record = Buffer.concat([local, nameBuffer, data]);
    locals.push(record);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuffer]));
    offset += record.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}
