// Regenerates tests/fixtures/umpp/*.golden from the real umpp.pl (needs perl):
//   node scripts/umpp-golden.mjs [/path/to/umpp.pl]
// The goldens are committed, so the parser tests need neither perl nor umpp.pl.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
const umpp = process.argv[2] ?? `${homedir()}/mush/softcode/code/umpp.pl`;
const dir = 'tests/fixtures/umpp';
for (const f of JSON.parse(readFileSync(`${dir}/index.json`, 'utf8'))) {
  const label = f.label ?? f.name;
  const p = spawnSync('perl', [umpp, ...f.args, `${dir}/${f.name}`], { encoding: 'latin1' });
  // stderr: "tests/fixtures/umpp/x.umpp:3: WARNING: text" lines, kept to compare the diagnostics
  const err = p.stderr.split('\n').filter((l) => /: (WARNING|ERROR): /.test(l)).join('\n');
  writeFileSync(`${dir}/${label}.golden`, p.stdout, 'latin1');
  writeFileSync(`${dir}/${label}.stderr`, err, 'latin1');
  console.log(label, p.status);
}
