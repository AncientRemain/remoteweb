// Builds the installer and publishes it as a GitHub release, which is where installed copies
// of the app look for updates (see "build.publish" in package.json).
//
//   npm run release                       build, then publish v<version from package.json>
//   npm run release -- --no-build         publish what is already in dist/
//   npm run release -- --notes-file=CHANGES.md
//   npm run release -- --mac=<folder>     also publish the Mac app: the folder holds the .dmg of this version,
//                                         downloaded from the "Mac app" run on GitHub's Actions page
//   npm run release -- --dry-run          show what would happen, change nothing
//
// Needs a GitHub token with permission to create releases on the repository: GH_TOKEN or
// GITHUB_TOKEN, or the one Git already uses for github.com (Git Credential Manager).
// The token is never printed.
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const pub = (pkg.build.publish || []).find(p => p.provider === 'github');
if (!pub) fail('package.json has no GitHub entry in build.publish.');
const { owner, repo } = pub;
const version = pkg.version;
const tag = `v${version}`;
const args = process.argv.slice(2);
const has = f => args.includes(f);
const arg = k => (args.find(a => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);
const DRY = has('--dry-run');

function fail(msg) { console.error(`\n${msg}`); process.exit(1); }
const log = msg => console.log(msg);

function token() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  // Ask Git for the github.com credential without ever showing a sign-in window.
  const r = spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  const m = /^password=(.+)$/m.exec(r.stdout || '');
  return m ? m[1].trim() : '';
}

function request(method, url, { body, headers = {}, file } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const h = {
      'User-Agent': 'beam-remote-release', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
      Authorization: `Bearer ${TOKEN}`, ...headers,
    };
    let data = null;
    if (body !== undefined) { data = Buffer.from(JSON.stringify(body)); h['Content-Type'] = 'application/json'; h['Content-Length'] = data.length; }
    if (file) { h['Content-Type'] = 'application/octet-stream'; h['Content-Length'] = fs.statSync(file).size; }
    const req = https.request({ method, hostname: u.hostname, path: u.pathname + u.search, headers: h }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (data) req.end(data);
    else if (file) {
      const size = fs.statSync(file).size;
      let sent = 0, shown = 0;
      const rs = fs.createReadStream(file);
      rs.on('data', c => {
        sent += c.length;
        const pct = Math.floor((sent / size) * 100);
        if (pct >= shown + 10) { shown = pct; process.stdout.write(` ${pct}%`); }
      });
      rs.on('end', () => process.stdout.write('\n'));
      rs.pipe(req);
    } else req.end();
  });
}

const WINDOWS = `Beam-Remote-Windows-${version}.exe`;
const MAC = `Beam-Remote-Mac-${version}.dmg`;

// The list Mac copies read to hear about a new version.
function macList(dmg) {
  const data = fs.readFileSync(dmg);
  const sha512 = crypto.createHash('sha512').update(data).digest('base64');
  return [`version: ${version}`, 'files:', `  - url: ${path.basename(dmg)}`, `    sha512: ${sha512}`, `    size: ${data.length}`,
    `path: ${path.basename(dmg)}`, `sha512: ${sha512}`, `releaseDate: '${new Date().toISOString()}'`, ''].join('\n');
}

// What the release page shows for each file, so nobody has to guess which one is for them.
function label(name) {
  if (name === WINDOWS) return `Windows: ${name}`;
  if (name === MAC) return `Mac: ${name}`;
  return `For automatic updates, not a download: ${name}`;
}

// The first thing on the release page.
function downloads(mac) {
  const link = name => `[**${name}**](https://github.com/${owner}/${repo}/releases/download/${tag}/${name})`;
  return ['| Your computer | Download |', '| --- | --- |', `| **Windows** 10 or 11 | ${link(WINDOWS)} |`,
    ...(mac ? [`| **Mac** with Apple or Intel chip, macOS 13 or newer | ${link(MAC)} |`] : []), ''].join('\n');
}

let TOKEN = '';

async function main() {
  log(`Beam Remote ${version} -> github.com/${owner}/${repo} (${tag})`);

  if (!has('--no-build')) {
    log('\nBuilding the installer...');
    if (!DRY) {
      const r = spawnSync('npm', ['run', 'dist'], { cwd: ROOT, stdio: 'inherit', shell: true });
      if (r.status !== 0) fail('The build failed.');
    }
  }

  const dist = path.join(ROOT, 'dist');
  const files = [WINDOWS, `${WINDOWS}.blockmap`, 'latest.yml'].map(n => path.join(dist, n));
  for (const f of files) if (!fs.existsSync(f) && !DRY) fail(`Missing ${path.relative(ROOT, f)}. Build first (npm run release without --no-build).`);
  if (!DRY) {
    const yml = fs.readFileSync(files[2], 'utf8');
    if (!yml.includes(`version: ${version}`) || !yml.includes(WINDOWS)) fail('dist/latest.yml does not match this version. Build again.');
  }

  // A false alarm would delete the installer on people's PCs and stop their updates, so better to know before.
  const defender = path.join(process.env.ProgramFiles || '', 'Windows Defender', 'MpCmdRun.exe');
  if (fs.existsSync(defender) && fs.existsSync(files[0])) {
    const scan = spawnSync(defender, ['-Scan', '-ScanType', '3', '-File', files[0], '-DisableRemediation'], { encoding: 'utf8' });
    if (scan.status === 2) fail(`Windows Security takes the installer for a threat, so it isn't published:\n${scan.stdout}`);
    log(scan.status === 0 ? 'Windows Security finds nothing wrong with the installer.' : 'Windows Security could not check the installer.');
  }

  if (arg('mac')) {
    const dmg = path.join(path.resolve(arg('mac')), MAC), list = path.join(dist, 'latest-mac.yml');
    if (!fs.existsSync(dmg)) fail(`Missing ${dmg}. Download the .dmg of this version from the "Mac app" run.`);
    if (!DRY) fs.writeFileSync(list, macList(dmg));
    files.push(dmg, list);
  }

  TOKEN = token();
  if (!TOKEN) fail('No GitHub token. Set GH_TOKEN, or sign in to GitHub with Git on this PC first.');

  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const repoInfo = await request('GET', api);
  if (repoInfo.status !== 200) fail(`Can't reach the repository (${repoInfo.status}). Check the name and that the token can access it.`);

  let notes = `Beam Remote ${version}`;
  const nf = arg('notes-file');
  if (nf) notes = fs.readFileSync(path.resolve(nf), 'utf8');
  notes = `${downloads(!!arg('mac'))}\n${notes}`;

  // The page stays a draft until every file is there: people and installed copies only see it when it's complete.
  const found = await request('GET', `${api}/releases/tags/${tag}`);
  if (found.status !== 200 && found.status !== 404) fail(`Looking up the release failed (${found.status}).`);
  let release = found.status === 200 ? found.json : ((await request('GET', `${api}/releases?per_page=10`)).json || []).find(r => r.draft && r.tag_name === tag);
  log(release ? `\nRelease ${tag} exists; replacing its files.` : `\nPreparing release ${tag}...`);
  if (DRY) { log('(dry run: stopping here)'); return; }
  if (!release) {
    const made = await request('POST', `${api}/releases`, { body: { tag_name: tag, target_commitish: repoInfo.json.default_branch, name: `Beam Remote ${version}`, body: notes, draft: true } });
    if (made.status !== 201) fail(`Creating the release failed (${made.status}): ${(made.json && made.json.message) || made.text.slice(0, 200)}`);
    release = made.json;
  }

  for (const f of files) {
    const name = path.basename(f);
    const old = (release.assets || []).find(a => a.name === name);
    if (old) await request('DELETE', `${api}/releases/assets/${old.id}`);
    process.stdout.write(`Uploading ${name} (${(fs.statSync(f).size / 1048576).toFixed(1)} MB)`);
    const up = await request('POST', `https://uploads.github.com/repos/${owner}/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}&label=${encodeURIComponent(label(name))}`, { file: f });
    if (up.status !== 201) fail(`Upload of ${name} failed (${up.status}): ${(up.json && up.json.message) || up.text.slice(0, 200)}`);
  }
  if (release.draft) {
    const done = await request('PATCH', `${api}/releases/${release.id}`, { body: { draft: false, prerelease: false, make_latest: 'true', body: notes } });
    if (done.status !== 200) fail(`Every file is uploaded, but publishing failed (${done.status}): ${(done.json && done.json.message) || done.text.slice(0, 200)}`);
    release = done.json;
  }
  log(`\nPublished: ${release.html_url}`);
  log('Installed copies pick it up within a few hours (or at once with "Check now").');
}

if (require.main === module) main().catch(e => fail(e.stack || String(e)));
else module.exports = { macList, label, downloads };
