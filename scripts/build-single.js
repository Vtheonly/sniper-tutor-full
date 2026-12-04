'use strict';
// Generate the offline PC edition from the same sources as index.html.
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(base, file), 'utf8');
const models = Object.fromEntries(['person', 'SR', 'AR'].map((key, i) => [key,
  fs.readFileSync(path.join(base, 'assets/models', ['Soldier.glb', 'sniper-rifle.glb', 'assault-rifle.glb'][i])).toString('base64')]));
let html = read('index.html')
  // Math still has a plain-text fallback; no remote requests in the offline build.
  .replace(/\s*<(?:link|script)[^>]*(?:href|src)="https:[^"]*"[^>]*>(?:<\/script>)?/g, '')
  .replace(/<link rel="stylesheet" href="([^"]+)"\s*\/>/g, (_, file) => `<style>\n${read(file)}\n</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, file) => `<script>\n${read(file).replace(/<\/script/gi, '<\\/script')}\n</script>`);
html = html.replace('<script>', `<script>window.ST_EMBEDDED_MODELS = ${JSON.stringify(models)};</script>\n<script>`);
fs.writeFileSync(path.join(base, 'sniper-tutor-single.html'), html);
console.log('Built sniper-tutor-single.html (offline PC edition)');
