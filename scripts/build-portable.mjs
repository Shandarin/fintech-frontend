/** Package the production Vite entry, styles and icons as one locally openable HTML file. */
import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';

const result = await build({
  build: {
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
});
const { output } = result;
const entry = output.find(asset => asset.type === 'chunk' && asset.isEntry);
const stylesheet = output.find(asset => asset.type === 'asset' && asset.fileName.endsWith('.css'));
const document = output.find(asset => asset.fileName === 'index.html');
if (!entry || !stylesheet || !document) throw new Error('Missing portable entry, stylesheet or document');

const favicon = await readFile(new URL('../public/marketdots.png', import.meta.url));
const html = String(document.source)
  .replace(/^[ \t]*<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>\r?\n/m, '')
  .replace('</body>', () => '<script>' + entry.code.replaceAll(/<\/script/gi, '<\\/script') + '</script></body>')
  .replace(/<link\b[^>]*rel="stylesheet"[^>]*>/, () => '<style>' + String(stylesheet.source).replaceAll(/<\/style/gi, '<\\/style') + '</style>')
  .replace('"./marketdots.png"', '"data:image/png;base64,' + favicon.toString('base64') + '"');
if (/<(?:script\b[^>]+src=|link\b[^>]+rel="stylesheet")/i.test(html.slice(0, html.indexOf('</head>')))) {
  throw new Error('Portable document still references external application assets');
}
await writeFile(new URL('../RegimeLab-preview.html', import.meta.url), html);
console.log('Built RegimeLab-preview.html from the production entry.');
