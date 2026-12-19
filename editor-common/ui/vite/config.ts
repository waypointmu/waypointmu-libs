/// <reference types="vitest" />
// The vite configuration both screens' pages are built with: React, one HTML document with everything inline
// (editor.html), the test setup. Each package's vite.config.ts says only what its page is called.
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export interface PageOptions {
  /** the page's <title> */
  title: string;
  /** the plugin's name, for build messages */
  name: string;
}

/**
 * The whole screen as one HTML document (../dist/editor.html): script, style and pictures inline.
 * The client frames it with no origin and no network, so nothing may be left to fetch.
 */
export function singleFile(o: PageOptions): Plugin {
  return {
    name: `${o.name}-single-file`,
    enforce: 'post',
    generateBundle(_options, bundle) {
      let script = '';
      let style = '';
      for (const [name, out] of Object.entries(bundle)) {
        if (out.type === 'chunk') script += out.code;
        else if (name.endsWith('.css')) style += String(out.source);
        else this.error(`${name} would be left outside the page`);
        delete bundle[name];
      }
      if (/<\/style/i.test(style)) this.error('the style sheet holds </style');
      const html = [
        '<meta charset="utf-8">',
        `<title>${o.title}</title>`,
        `<style>${style}</style>`,
        '<div id="root"></div>',
        // inside a script element these two sequences end or confuse it
        `<script>${script.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script>`,
        '',
      ].join('\n');
      this.emitFile({ type: 'asset', fileName: 'editor.html', source: html });
    },
  };
}

/** The packages' own copies of these are the ones the page uses, whichever folder imports them. */
const DEDUPE = ['react', 'react-dom', 'zustand', '@codemirror/state', '@codemirror/view', '@codemirror/commands', '@codemirror/language', '@codemirror/lint', '@codemirror/search', '@codemirror/autocomplete'];

/** The page imports the shared code by relative path, from the folder beside the package's own. */
const libs = fileURLToPath(new URL('../../..', import.meta.url));

export function pageConfig(o: PageOptions) {
  return defineConfig({
    plugins: [react(), singleFile(o)],
    define: process.env.VITEST ? {} : { 'process.env.NODE_ENV': '"production"' },
    resolve: { dedupe: DEDUPE },
    server: { fs: { allow: [libs] } },
    build: {
      target: 'es2022',
      outDir: '../dist',
      emptyOutDir: false,
      sourcemap: false,
      cssCodeSplit: false,
      assetsInlineLimit: 100_000_000,
      modulePreload: false,
      chunkSizeWarningLimit: 2000,
      rollupOptions: { input: 'src/frame/main.tsx', output: { format: 'iife', inlineDynamicImports: true } },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['tests/setup.ts'],
      include: ['tests/**/*.test.{ts,tsx}'],
    },
  });
}
