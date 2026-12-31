import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipInImports } from '../../mcp/guards';

// Zip files may be read only from the project's imports/ folder. A link inside it that points outside is refused.
let root: string;
let imports: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'mcp-guards-'));
  imports = path.join(root, 'imports');
  await mkdir(imports);
  await mkdir(path.join(root, 'outside'));
  await writeFile(path.join(imports, 'client-a.zip'), 'zip');
  await writeFile(path.join(imports, 'notes.txt'), 'text');
  await writeFile(path.join(root, 'outside', 'client-b.zip'), 'zip');
  await symlink(path.join(root, 'outside', 'client-b.zip'), path.join(imports, 'link.zip'));
  await mkdir(path.join(imports, 'nested'));
  await writeFile(path.join(imports, 'nested', 'client-c.zip'), 'zip');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('zipInImports', () => {
  it('accepts a bare name inside imports/ and returns its real path', async () => {
    const result = await zipInImports('client-a.zip', imports);
    expect(result).toEqual({ ok: true, path: path.join(await realpath(imports), 'client-a.zip') });
  });

  it('accepts a path inside imports/, given relative or absolute', async () => {
    expect((await zipInImports('nested/client-c.zip', imports)).ok).toBe(true);
    expect((await zipInImports(path.join(imports, 'client-a.zip'), imports)).ok).toBe(true);
  });

  it('refuses a file outside imports/, by an absolute path or by a relative climb', async () => {
    expect(await zipInImports(path.join(root, 'outside', 'client-b.zip'), imports)).toMatchObject({ ok: false });
    expect(await zipInImports('../outside/client-b.zip', imports)).toMatchObject({ ok: false });
  });

  it('refuses a symbolic link inside imports/ that points outside it', async () => {
    expect(await zipInImports('link.zip', imports)).toMatchObject({ ok: false });
  });

  it('refuses anything that is not a .zip, even inside imports/', async () => {
    expect(await zipInImports('notes.txt', imports)).toMatchObject({ ok: false });
    expect(await zipInImports('client-a', imports)).toMatchObject({ ok: false });
  });

  it('refuses a file that does not exist, and a missing imports folder', async () => {
    expect(await zipInImports('missing.zip', imports)).toMatchObject({ ok: false });
    expect(await zipInImports('client-a.zip', path.join(root, 'no-such-folder'))).toMatchObject({ ok: false });
  });
});
