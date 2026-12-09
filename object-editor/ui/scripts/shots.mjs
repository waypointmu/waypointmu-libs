// Screenshots of the built screen (dist/editor.html) in headless Chrome, framed as the client frames
// it, over the test mock game. node scripts/shots.mjs <folder> (CHROME=path to override).
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ui = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(ui, 'shots'));
mkdirSync(out, { recursive: true });
const page = readFileSync(join(ui, '../dist/editor.html'), 'utf8');
const host = await build({
  entryPoints: [join(ui, 'scripts/shots-host.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  define: { PAGE: JSON.stringify(page) },
});
const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#070b17}iframe{border:0;width:100%;height:100%;display:block}</style><body><script>${host.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>`;
writeFileSync(join(out, 'host.html'), html);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const tab = await browser.newPage();
await tab.setViewport({ width: 1200, height: 760 });
const problems = [];
tab.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
tab.on('pageerror', (e) => problems.push(String(e)));
await tab.goto('file://' + join(out, 'host.html'));
const frame = await (await tab.waitForSelector('iframe')).contentFrame();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await frame.waitForSelector('.cm-content', { timeout: 15000 });
await wait(800);
await tab.screenshot({ path: join(out, 'extension-attribute.png') });
await frame.click('.ew-pin');
await frame.waitForSelector('[data-testid="details-pane"] h3, [data-testid="details-pane"] section');
await wait(800);
await tab.screenshot({ path: join(out, 'extension-details.png') });
await browser.close();
console.log(out, problems.length ? problems : 'no page errors');
