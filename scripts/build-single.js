'use strict';
// Generate the offline PC edition from the same sources as index.html.
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(base, file), 'utf8');
const inlineCss = file => read(file).replace(/url\(([^)]+\.woff2)\)/g, (_, font) =>
  `url(data:font/woff2;base64,${fs.readFileSync(path.resolve(base, path.dirname(file), font)).toString('base64')})`);
const models = Object.fromEntries(['person', 'SR', 'AR'].map((key, i) => [key,
  fs.readFileSync(path.join(base, 'assets/models', ['Soldier.glb', 'sniper-rifle.glb', 'assault-rifle.glb'][i])).toString('base64')]));
let html = read('index.html')
  // Math still has a plain-text fallback; no remote requests in the offline build.
  .replace(/\s*<(?:link|script)[^>]*(?:href|src)="https:[^"]*"[^>]*>(?:<\/script>)?/g, '')
  .replace(/<link rel="stylesheet" href="([^"]+)"\s*\/>/g, (_, file) => `<style>\n${inlineCss(file)}\n</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, file) => `<script>\n${read(file).replace(/<\/script/gi, '<\\/script')}\n</script>`);
html = html.replace('<script>', `<script>window.ST_EMBEDDED_MODELS = ${JSON.stringify(models)};</script>\n<script>`);
const output = path.join(base, 'sniper-tutor-single.html');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(output) || fs.readFileSync(output, 'utf8') !== html) {
    throw new Error('Offline edition is missing or stale. Run npm run build and commit sniper-tutor-single.html.');
  }
  console.log('Offline edition matches the modular sources and models');
} else {
  fs.writeFileSync(output, html);
  console.log('Built sniper-tutor-single.html (offline PC edition)');
}
