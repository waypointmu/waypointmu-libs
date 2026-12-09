/// <reference types="vitest" />
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The whole screen as one HTML document (../dist/editor.html): script, style and pictures inline.
 * The client frames it with no origin and no network, so nothing may be left to fetch.
 */
function singleFile(): Plugin {
  return {
    name: 'object-editor-single-file',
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
        '<title>Object Editor</title>',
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

export default defineConfig({
  plugins: [react(), singleFile()],
  define: process.env.VITEST ? {} : { 'process.env.NODE_ENV': '"production"' },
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
