// Builds the extension's script (../entry.ts with ../src/ops) to ../dist/object-editor.js, the one
// module the client's JavaScript runtime loads, and puts the manifest beside it. dist/ is then the
// whole package: what a release packs, and the folder to link in developer mode. (A linked source
// folder would not do: the runtime reads every script under a linked folder, node_modules and all.)
import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
await build({
  absWorkingDir: root,
  entryPoints: ['entry.ts'],
  outfile: 'dist/object-editor.js',
  bundle: true,
  format: 'esm',
  target: 'es2020',
  platform: 'neutral',
  charset: 'utf8',
  legalComments: 'none',
});
copyFileSync(resolve(root, 'mudpackage.json'), resolve(root, 'dist/mudpackage.json'));
