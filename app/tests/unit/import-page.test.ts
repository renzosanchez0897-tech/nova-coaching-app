import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { canUseImport, OWNER_ONLY_MESSAGE } from '@/lib/import/access';
import { batchStatusLabel, clientStatusLabel, IMPORT_TEMPLATE_HREF, TYPE_LABELS } from '@/lib/import/labels';
import { DATA_TYPES } from '@/lib/import/types';

const APP = process.cwd();
const read = (relative: string): string => readFileSync(path.join(APP, relative), 'utf8');

function filesUnder(relative: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(path.join(APP, relative));
  return out;
}

describe('who may import: the account owner only', () => {
  it('the owner may; a coach on the team may not; a client and a signed-out visitor may not', () => {
    expect(canUseImport({ role: 'coach', isOwner: true })).toEqual({ ok: true });
    expect(canUseImport({ role: 'coach', isOwner: false })).toEqual({ ok: false, code: 'owner_only' });
    expect(canUseImport({ role: 'client', isOwner: false })).toEqual({ ok: false, code: 'not_a_coach' });
    expect(canUseImport(null)).toEqual({ ok: false, code: 'not_a_coach' });
    expect(OWNER_ONLY_MESSAGE).toBe('Only the account owner can import.');
  });

  it('every import action checks the owner before doing anything, except the photo view link', () => {
    const source = read('src/app/_actions/import.ts');
    const actions = [...source.matchAll(/export async function (\w+)/g)].map((match) => match[1]);
    expect(actions).toEqual(expect.arrayContaining(['createImportUpload', 'dryRunImport', 'runImportFromUpload', 'rollbackImportBatch', 'getPhotoViewUrl']));
    for (const name of actions.filter((action) => action !== 'getPhotoViewUrl')) {
      const body = source.slice(source.indexOf(`export async function ${name}`));
      const first = body.slice(0, body.indexOf('\n}\n') > 0 ? body.indexOf('\n}\n') : body.length);
      expect(first, name).toMatch(/ownerAccount\(\)/);
    }
  });

  it('the import page and the clients nav use the same owner rule', () => {
    expect(read('src/app/coach/import/page.tsx')).toMatch(/canUseImport\(\{ role: 'coach', isOwner: viewer\.isOwner \}\)/);
    expect(read('src/app/coach/settings/page.tsx')).toMatch(/viewer\.isOwner/);
  });
});

describe('labels: the status of imported clients, the template link, and every type has a plain name', () => {
  it('a client who came in through an import shows "Imported · not invited"', () => {
    expect(clientStatusLabel('imported')).toBe('Imported · not invited');
    expect(clientStatusLabel('invited')).toBe('Invited');
    expect(clientStatusLabel('active')).toBe('Active');
  });

  it('the template link points at the sample zip, and the zip is in the public folder', () => {
    expect(IMPORT_TEMPLATE_HREF).toBe('/templates/import-sample.zip');
    expect(existsSync(path.join(APP, 'public', IMPORT_TEMPLATE_HREF))).toBe(true);
    expect(read('src/app/coach/import/page.tsx')).toContain('IMPORT_TEMPLATE_HREF');
  });

  it('every data type has a plain name, and every batch status has a word', () => {
    expect(Object.keys(TYPE_LABELS).sort()).toEqual([...DATA_TYPES].sort());
    expect(batchStatusLabel('applied')).toBe('Imported');
    expect(batchStatusLabel('rolled_back')).toBe('Rolled back');
  });

  it('the import pages keep the disclaimer', () => {
    expect(read('src/app/coach/import/page.tsx')).toContain('Educational wellness tool, not medical advice.');
  });
});

describe('nothing sends an email or a notification to a client', () => {
  it('no import or media file calls a mail or notification service', () => {
    const pattern = /\bsend(Email|Mail)\b|nodemailer|resend\.|inviteUserByEmail|signInWithOtp|resetPasswordForEmail|sendNotification/;
    const files = [
      ...filesUnder('src/lib/import'),
      ...filesUnder('src/lib/media'),
      path.join(APP, 'src/app/_actions/import.ts'),
      ...filesUnder('src/app/coach/import'),
      path.join(APP, 'scripts/import.mjs'),
      path.join(APP, 'scripts/ts-resolver.mjs'),
    ];
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), path.relative(APP, file)).not.toMatch(pattern);
    }
  });
});
