// Builds an extension's script (<package>/entry.ts with its src/ops and editor-common/ops) to
// <package>/dist/<name>.js, the one module the client's JavaScript runtime loads, and puts the manifest
// beside it. dist/ is then the whole package: what a release packs, and the folder to link in developer
// mode. (A linked source folder would not do: the runtime reads every script under a linked folder,
// node_modules and all.)
// Run from the package's ui/ folder:  node ../../editor-common/ui/scripts/build-entry.mjs <name>
import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

const name = process.argv[2];
if (!name) throw new Error('usage: build-entry.mjs <name>  (the script is dist/<name>.js)');
const root = resolve(process.cwd(), '..');
await build({
  absWorkingDir: root,
  entryPoints: ['entry.ts'],
  outfile: `dist/${name}.js`,
  bundle: true,
  format: 'esm',
  target: 'es2020',
  platform: 'neutral',
  charset: 'utf8',
  legalComments: 'none',
});
copyFileSync(resolve(root, 'mudpackage.json'), resolve(root, 'dist/mudpackage.json'));
