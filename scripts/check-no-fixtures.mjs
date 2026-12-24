// Fails if the production build carries anything dev-only: the “Demo data /
// Worst case” switch (src/dev/) or the made-up data itself
// (@memex/core/memory). Run after `npm run build`; CI does.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not URL.pathname: a checkout under a folder with a space in its
// name ("Projects - Active") would otherwise look for "Projects%20-%20Active".
const dir = fileURLToPath(new URL('../dist/assets/', import.meta.url));
const bundle = readdirSync(dir)
  .filter((file) => file.endsWith('.js'))
  .map((file) => readFileSync(join(dir, file), 'utf8'))
  .join('\n');

if (!bundle.includes('Everything')) throw new Error('check is broken: the Cards page is missing from dist/');
const leaked = ['memex-data-switch', 'memex.dev.data', 'Worst case', 'Donaudampf', 'OAuth is not available with demo data'].filter((text) => bundle.includes(text));
if (leaked.length) {
  console.error(`Dev-only code in the production build: ${leaked.join(', ')}`);
  process.exit(1);
}
console.log('No made-up data in the build.');
