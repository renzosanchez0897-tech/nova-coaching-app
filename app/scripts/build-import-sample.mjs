// Builds app/public/templates/import-sample.zip from the sample files in app/templates/import-sample/.
// The photos are generated here: plain synthetic images, not pictures of anyone. Their paths come from the
// path column of check_in_media.csv, so the zip always has a file for every path.
// No new dependencies: the PNG and the zip are written with node:zlib and a small CRC-32.
// Run from app/:  node scripts/build-import-sample.mjs

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, deflateSync } from 'node:zlib';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.join(appDir, 'templates', 'import-sample');
const outFile = path.join(appDir, 'public', 'templates', 'import-sample.zip');

// Fixed date and time for every zip entry, so the same sources always give the same bytes.
const DOS_TIME = 12 << 11; // 12:00:00
const DOS_DATE = ((2026 - 1980) << 9) | (11 << 5) | 19; // 2026-11-19

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Quote-aware CSV reader for the sample's own files. Same rules as the format document.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, crc]);
}

// A synthetic image: a vertical gradient with a plain block in the middle, in the given colour.
function makePng(width, height, [red, green, blue]) {
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0; // filter type: none
    for (let x = 0; x < width; x += 1) {
      const inBlock = x > width / 3 && x < (2 * width) / 3 && y > height / 5 && y < (4 * height) / 5;
      const shade = Math.round((y / height) * 96);
      const offset = 1 + x * 3;
      row[offset] = inBlock ? 255 - red : Math.min(255, red / 2 + shade);
      row[offset + 1] = inBlock ? 255 - green : Math.min(255, green / 2 + shade);
      row[offset + 2] = inBlock ? 255 - blue : Math.min(255, blue / 2 + shade);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.concat(rows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Writes a zip with deflated entries, in the order given.
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuffer = Buffer.from(name, 'utf8');
    const compressed = deflateRawSync(data);
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    const record = Buffer.concat([local, nameBuffer, compressed]);
    locals.push(record);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30); // extra length
    central.writeUInt16LE(0, 32); // comment length
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attributes
    central.writeUInt32LE(0, 38); // external attributes
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuffer]));
    offset += record.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuffer, end]);
}

// The photos: one generated image per path in check_in_media.csv, in a colour chosen by position.
const PALETTE = [
  [60, 120, 170],
  [170, 90, 60],
  [80, 150, 90],
];
const mediaRows = parseCsv(readFileSync(path.join(sourceDir, 'check_in_media.csv'), 'utf8')).slice(1);
const photoPaths = [...new Set(mediaRows.map((row) => row[3]))].sort();
const photos = photoPaths.map((photoPath, index) => ({
  name: `media/${photoPath}`,
  data: makePng(120, 160, PALETTE[index % PALETTE.length]),
}));

const sourceEntries = readdirSync(sourceDir)
  .filter((name) => !name.startsWith('.'))
  .sort()
  .map((name) => ({ name, data: readFileSync(path.join(sourceDir, name)) }));

const entries = [...sourceEntries, ...photos].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, makeZip(entries));
console.log(`Wrote ${path.relative(appDir, outFile)} with ${entries.length} files.`);
