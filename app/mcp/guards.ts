import { realpath } from 'node:fs/promises';
import path from 'node:path';

// The only zip the tools may read: a .zip file inside the project's imports/ folder. Symbolic links are followed first,
// so a link inside imports/ that points elsewhere is refused. A bare name is looked up inside imports/.
// On success the real path is returned, and that is the path the import reads.
export async function zipInImports(
  zipPath: string,
  importsDir: string,
): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  const refused = { ok: false as const, message: 'The zip must be a .zip file inside the imports folder. Nothing was read.' };
  if (!zipPath.toLowerCase().endsWith('.zip')) return refused;

  let root: string;
  let target: string;
  try {
    root = await realpath(importsDir);
    target = await realpath(path.isAbsolute(zipPath) ? zipPath : path.join(importsDir, zipPath));
  } catch {
    return { ok: false, message: 'That file could not be found in the imports folder. Nothing was read.' };
  }
  if (!target.startsWith(root + path.sep)) return refused;
  return { ok: true, path: target };
}
