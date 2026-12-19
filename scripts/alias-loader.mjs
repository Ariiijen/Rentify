// Resolves the project's "@/..." alias so domain modules can be exercised
// directly with node --experimental-strip-types. Dev-only helper.
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

const SRC = resolvePath(process.cwd(), 'src');

export function resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) {
    const base = resolvePath(SRC, specifier.slice(2));
    for (const candidate of [`${base}.ts`, `${base}.tsx`, resolvePath(base, 'index.ts')]) {
      if (existsSync(candidate)) {
        return next(pathToFileURL(candidate).href, context);
      }
    }
  }
  return next(specifier, context);
}
