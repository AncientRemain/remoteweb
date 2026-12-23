// Makes one Mac app possible for both kinds of Mac (Apple chip and Intel). The keyboard and mouse library has a part
// for each, and npm only installs the one for the Mac it runs on, so this adds the other, checked against package-lock.json.
//   node scripts/mac-both.js
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const lock = require(path.join(ROOT, 'package-lock.json')).packages;

(async () => {
  for (const arch of ['arm64', 'x64']) {
    const name = `node_modules/@koromix/koffi-darwin-${arch}`;
    const dir = path.join(ROOT, name);
    if (fs.existsSync(path.join(dir, 'package.json'))) { console.log(`${name}: there`); continue; }
    const { resolved, integrity } = lock[name];
    const res = await fetch(resolved);
    if (!res.ok) throw new Error(`${resolved}: ${res.status}`);
    const file = Buffer.from(await res.arrayBuffer());
    if (`sha512-${crypto.createHash('sha512').update(file).digest('base64')}` !== integrity) throw new Error(`${resolved} isn't the file in package-lock.json`);
    fs.mkdirSync(dir, { recursive: true });
    const tgz = path.join(dir, 'part.tgz');
    fs.writeFileSync(tgz, file);
    execFileSync('tar', ['-xzf', 'part.tgz', '--strip-components=1'], { cwd: dir });
    fs.unlinkSync(tgz);
    console.log(`${name}: added`);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
