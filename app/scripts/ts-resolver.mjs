// Lets Node load the TypeScript import code with no build step and no new dependency. Node strips the types itself.
// This hook maps "@/..." to src/, and adds ".ts" to an extension-less relative import. Nothing else changes.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));

export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const file = path.join(srcDir, `${specifier.slice(2)}.ts`);
    if (existsSync(file)) return nextResolve(pathToFileURL(file).href, context);
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && path.extname(specifier) === '') {
    const candidate = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
  }
  return nextResolve(specifier, context);
}
