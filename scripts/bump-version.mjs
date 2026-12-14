#!/usr/bin/env node
// Stamp a new app version on version.json and on every ?v= in index.html, js/ and css/,
// so phones and the GitHub Pages cache always fetch the new files after a release.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('..', import.meta.url).pathname;
const d = new Date(), p = (n) => String(n).padStart(2, '0');
const v = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.${p(d.getHours())}${p(d.getMinutes())}`;
const files = ['index.html', ...readdirSync(join(root, 'js')).map((f) => 'js/' + f)];
for (const f of files) {
  const path = join(root, f);
  let s = readFileSync(path, 'utf8');
  const before = s;
  s = s.replace(/\?v=[0-9.]+/g, `?v=${v}`).replace(/const APP_VERSION = '[^']*'/, `const APP_VERSION = '${v}'`);
  if (s !== before) writeFileSync(path, s);
}
writeFileSync(join(root, 'version.json'), JSON.stringify({ version: v }) + '\n');
console.log(v);
