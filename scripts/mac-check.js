// Tries Beam Remote on a real Mac. GitHub's Macs run it for every Mac build (.github/workflows/mac.yml):
//   node scripts/mac-check.js source        the app from source, used the way a visitor uses it: picture,
//                                           mouse, keyboard, shortcuts, typing, copy and paste, sound, remote access
//   node scripts/mac-check.js app <path>    the finished app: signed, right processor, opens
// It really moves the mouse and types, so don't run it on a Mac someone is using. The program it's
// started from needs Screen Recording and Accessibility. Pictures and logs end up in mac-check/.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'mac-check');
const PORT = 8477, DEBUG_PORT = 9377;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let failed = 0;
function check(what, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`);
  if (!ok) failed++;
  return !!ok;
}
async function until(fn, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    try { if (await fn()) return true; } catch { /* not yet */ }
  }
  return false;
}
const photo = name => spawnSync('screencapture', ['-x', path.join(OUT, `${name}.png`)]); // the whole screen
// The middle of a button of the question macOS has on the screen, if there is one.
function questionButton(name) {
  const r = spawnSync('osascript', ['-e', `tell application "System Events" to tell process "UserNotificationCenter" to get {position, size} of button "${name}" of window 1`], { encoding: 'utf8', timeout: 8000 });
  const [x, y, w, h] = (r.stdout || '').split(',').map(Number);
  return h ? { x: x + w / 2, y: y + h / 2 } : (questionButton.problem = (r.stderr || '').trim(), null);
}
const get = url => new Promise((resolve, reject) => {
  http.get(url, res => { let s = ''; res.on('data', d => { s += d; }); res.on('end', () => resolve(s)); }).on('error', reject);
});

// ---------------------------------------------------------------- the visitor (runs in Electron)
// A window to click and type in. Its colours show whether the picture arrives, live and in the right place.
const MAGENTA = '#ff00ff', GREEN = '#00ff00';
const TARGET = `<!doctype html><title>Beam Remote check</title><style>
  body { margin: 0; background: ${MAGENTA}; font: 16px sans-serif; user-select: none; overflow: hidden }
  #text, #button, #slider, #list { position: absolute; left: 20px; width: 300px; box-sizing: border-box; margin: 0 }
  #text { top: 20px; height: 90px } #button { top: 130px; height: 40px } #slider { top: 190px }
  #list { top: 230px; height: 100px; overflow-y: scroll; background: #fff }
</style><textarea id="text" spellcheck="false"></textarea><button id="button">Button</button>
<input id="slider" type="range" value="0"><div id="list"><div style="height: 4000px"></div></div>
<script>
  window.seen = { move: [0, 0], clicks: 0, double: 0, right: 0 };
  addEventListener('mousemove', e => { seen.move = [e.clientX, e.clientY]; });
  button.addEventListener('click', () => { seen.clicks++; });
  button.addEventListener('dblclick', () => { seen.double++; });
  addEventListener('contextmenu', e => { e.preventDefault(); seen.right++; });
</script>`;

async function visitor() {
  const { app, BrowserWindow, screen, clipboard } = require('electron');
  setTimeout(() => { check('finished in time', false); photo('timed-out'); app.exit(1); }, 150000);
  app.setPath('userData', path.join(process.env.BEAM_CHECK_DIR, 'visitor'));
  await app.whenReady();
  const area = screen.getPrimaryDisplay().bounds;
  const spot = { x: area.x + 120, y: area.y + 200 };
  const target = new BrowserWindow({ ...spot, width: 560, height: 360, frame: false, resizable: false, title: 'Beam Remote check' });
  target.setAlwaysOnTop(true, 'screen-saver');
  await target.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(TARGET)}`);
  app.focus({ steal: true });
  target.focus();
  const there = code => target.webContents.executeJavaScript(code);
  const paint = colour => there(`document.body.style.background = '${colour}'; true`);

  // The page as a visitor sees it, off-screen and shaped like the screen, so the picture fills it exactly.
  const width = 1280, height = Math.round(width * area.height / area.width);
  const page = new BrowserWindow({ width, height, useContentSize: true, show: false, webPreferences: { offscreen: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
  page.webContents.setAudioMuted(true); // it listens, but what it plays would be streamed again
  const pageErrors = [];
  page.webContents.on('console-message', e => { if (e.level === 'error') pageErrors.push(e.message); });
  const js = code => page.webContents.executeJavaScript(code, true);
  const onPage = (x, y) => [(spot.x + x - area.x) / area.width * width, (spot.y + y - area.y) / area.height * height];

  async function connect(transport) {
    await page.loadURL(`http://127.0.0.1:${PORT}/`);
    await js(`fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ${JSON.stringify(process.env.BEAM_CHECK_PASSWORD)}, remember: true }) }).then(r => r.ok)`);
    const prefs = { transport, client: { stats: 'off', lowAway: false, autoQuality: false, pauseHidden: false, pauseIdle: 0, ctrlAsCmd: true } };
    const loaded = new Promise(r => page.webContents.once('did-finish-load', r));
    await js(`localStorage.setItem('beam.debug', '1'); localStorage.setItem('beam.prefs.v1', ${JSON.stringify(JSON.stringify(prefs))}); location.reload(); true`);
    await loaded;
    return until(() => js(`!!(window.beamDebug && beamDebug.gotFrame && document.getElementById('overlay').classList.contains('gone'))`), 25000);
  }
  // The colour the visitor sees at a spot of the window.
  async function colourAt(x, y) {
    const img = await page.webContents.capturePage();
    const size = img.getSize(), bmp = img.toBitmap(), scale = Math.sqrt(bmp.length / 4 / (size.width * size.height));
    const [px, py] = onPage(x, y).map(v => Math.round(v * scale));
    const i = (py * Math.round(size.width * scale) + px) * 4;
    return [bmp[i + 2], bmp[i + 1], bmp[i]];
  }
  const like = (rgb, hex) => rgb.every((v, i) => (parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) ? v > 160 : v < 110));
  const shows = colour => until(async () => like(await colourAt(450, 60), colour), 10000);

  const mouse = (type, x, y, more = {}) => {
    const [clientX, clientY] = onPage(x, y);
    const kind = type === 'wheel' ? 'WheelEvent' : type.startsWith('pointer') ? 'PointerEvent' : 'MouseEvent';
    return js(`document.getElementById('stage').dispatchEvent(new ${kind}('${type}', ${JSON.stringify({ bubbles: true, cancelable: true, pointerType: 'mouse', clientX, clientY, ...more })})); true`);
  };
  const move = (x, y) => mouse('pointerrawupdate', x, y);
  async function click(x, y, { times = 1, button = 0 } = {}) {
    await move(x, y); await sleep(80);
    for (let i = 0; i < times; i++) { await mouse('mousedown', x, y, { button }); await sleep(40); await mouse('mouseup', x, y, { button }); await sleep(60); }
    await sleep(300);
  }
  const key = (type, code, name, more) => js(`document.body.dispatchEvent(new KeyboardEvent('${type}', ${JSON.stringify({ code, key: name, bubbles: true, cancelable: true, ...more })})); true`);
  async function press(code, name, holding) {
    const [modCode, modName, flags] = holding || [];
    if (holding) await key('keydown', modCode, modName, flags);
    await key('keydown', code, name, flags); await sleep(40); await key('keyup', code, name, flags);
    if (holding) await key('keyup', modCode, modName);
    await sleep(200);
  }
  const SHIFT = ['ShiftLeft', 'Shift', { shiftKey: true }], CTRL = ['ControlLeft', 'Control', { ctrlKey: true }];
  const value = () => there('text.value');
  // A cloud Mac can be slow, so each result gets up to 3 seconds to arrive.
  async function comes(what, read, right, ms = 3000) {
    let got;
    const ok = await until(async () => { got = await read(); return right(got); }, ms);
    return check(what, ok, got);
  }

  // ---- through the web connection
  if (!check('a visitor gets the picture', await connect('websocket'))) {
    console.log('INFO  the page says:', JSON.stringify(await js(`document.getElementById('overlay').innerText`)));
    photo('no-picture');
    return app.exit(1);
  }
  // Sound: macOS asks about it on the Mac's own screen, and the visitor answers there, like someone far away would.
  target.hide(); // the question can come up behind it
  let allow;
  const asked = await until(() => { allow = questionButton('Allow'); return allow; }, 15000);
  photo('sound-asked');
  if (check('macOS asks about sound', asked, asked ? undefined : questionButton.problem)) {
    await sleep(1500); // it ignores a click that comes at once
    await click(allow.x - spot.x, allow.y - spot.y);
    check('the visitor can press Allow', await until(() => !questionButton('Allow'), 5000));
  }
  target.show(); app.focus({ steal: true }); target.focus();
  await there(`(() => { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.3; o.connect(g).connect(c.destination); o.start(); return true; })()`);
  await comes('the sound reaches the app', () => js('[beamDebug.hostStats.audio, beamDebug.hostStats.audioLevel]'), ([state, level]) => state === 'on' && level > 0.05, 15000);
  const loudest = () => js(`(S => { if (!S.mix) return 0; S.ear = S.ear || S.actx.createAnalyser(); S.mix.connect(S.ear); const d = new Float32Array(2048); S.ear.getFloatTimeDomainData(d); return Math.max(...d); })(beamDebug)`);
  await comes('and the visitor hears it', loudest, level => level > 0.05, 15000);

  photo('screen');
  check('it shows this screen, in the right place', await shows(MAGENTA), await colourAt(450, 60));
  await paint(GREEN);
  check('and it is live', await shows(GREEN), await colourAt(450, 60));

  const misses = [];
  for (const [x, y] of [[450, 60], [530, 330], [360, 300]]) {
    await move(x, y);
    let at;
    const right = await until(async () => { at = await there('seen.move'); return Math.abs(at[0] - x) <= 2 && Math.abs(at[1] - y) <= 2; }, 3000);
    if (!right) misses.push({ sent: [x, y], got: at });
  }
  check('the pointer goes where it is sent', !misses.length, misses);
  await click(170, 150);
  await comes('click', () => there('seen.clicks'), n => n === 1);
  await sleep(600);
  await click(170, 150, { times: 2 });
  await comes('double click', () => there('seen.double'), n => n === 1);
  await click(450, 100, { button: 2 });
  await comes('right click', () => there('seen.right'), n => n === 1);
  const slider = await there(`(r => [r.left, r.top + r.height / 2, r.width])(slider.getBoundingClientRect())`);
  await move(slider[0] + 8, slider[1]); await sleep(80);
  await mouse('mousedown', slider[0] + 8, slider[1]);
  for (let i = 1; i <= 10; i++) { await move(slider[0] + 8 + i * (slider[2] - 16) / 10, slider[1]); await sleep(30); }
  await mouse('mouseup', slider[0] + slider[2] - 8, slider[1]);
  await comes('drag', () => there('slider.value'), v => Number(v) > 80);
  await move(170, 280); await sleep(80);
  await mouse('wheel', 170, 280, { deltaY: 100 });
  await comes('scrolling down', () => there('list.scrollTop'), v => v > 0);

  await click(170, 60);
  await press('KeyH', 'h'); await press('KeyI', 'I', SHIFT);
  await comes('keys, and Shift', value, v => v === 'hI');
  const text = ' é 你好 😀';
  await js(`(k => { k.value = '  ' + ${JSON.stringify(text)}; k.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: ${JSON.stringify(text)} })); return true; })(document.getElementById('kbd'))`);
  await comes('text from a phone keyboard', value, v => v === `hI${text}`);
  clipboard.writeText('');
  await press('KeyA', 'a', CTRL); await press('KeyC', 'c', CTRL);
  await comes('Ctrl works as Command: select all, copy', async () => clipboard.readText(), v => v === `hI${text}`);
  await press('ArrowRight', 'ArrowRight'); await press('KeyV', 'v', CTRL);
  await comes('arrow keys and paste', value, v => v === `hI${text}hI${text}`);
  fs.writeFileSync(path.join(OUT, 'visitor.png'), (await page.webContents.capturePage()).toPNG());

  // ---- straight from this Mac to the visitor
  check('a direct connection works too', (await connect('webrtc')) && (await js('beamDebug.transport')) === 'webrtc', await js('beamDebug.transport'));
  await paint(MAGENTA);
  check('with a live picture', await shows(MAGENTA), await colourAt(450, 60));
  const heard = () => js(`beamDebug.pc.getStats().then(r => { let level = 0; r.forEach(s => { if (s.type === 'inbound-rtp' && s.kind === 'audio') level = s.audioLevel; }); return level; })`);
  await comes('with sound, without another question', heard, level => level > 0.05, 15000);
  const clicks = await there('seen.clicks');
  await click(170, 150);
  await comes('and clicks', () => there('seen.clicks'), n => n === clicks + 1);
  console.log('INFO  stream:', JSON.stringify(await js('(s => s && { fps: s.fps, w: s.w, h: s.h, codec: s.codec, encoder: s.encoder })(beamDebug.hostStats)')));

  await js(`document.querySelector('#toolbar [data-act="pcpower"]').click(); document.querySelector('#pop [data-fix="unfreeze"]').click(); true`);
  await sleep(1500); await paint(GREEN);
  check('Unfreeze brings the picture back', await shows(GREEN), await colourAt(450, 60));

  check('no errors on the page', !pageErrors.length, pageErrors.slice(0, 5));
  app.exit(failed ? 1 : 0);
}

// ---------------------------------------------------------------- the app from source
async function source() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beam-check-'));
  const password = crypto.randomBytes(18).toString('base64url');
  const settings = { server: { port: PORT, bindAddress: '127.0.0.1' }, app: { streaming: true, updates: 'off' }, network: { tunnel: 'none' } };
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(settings));
  const { Auth } = require('../src/main/auth');
  new Auth(dir, () => undefined).setPassword(password);

  const electron = require('electron');
  // A copy run from source counts as activated with these two, and never talks to the activation server.
  const env = { ...process.env, BEAM_LICENSE_HUB: 'http://127.0.0.1:9', BEAM_LICENSE_CUTOFF: '2100-01-01', BEAM_NO_NOTIFY: '1', BEAM_NO_BROWSER: '1', ELECTRON_ENABLE_LOGGING: '1', ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
  const proc = start(electron, [ROOT, `--data-dir=${dir}`], env, 'app-from-source');
  if (check('the app starts and serves its page', await until(() => get(`http://127.0.0.1:${PORT}/`), 40000))) {
    await sleep(3000);
    photo('dashboard');
    const code = await new Promise(resolve => {
      spawn(electron, [__filename, '--visitor'], { stdio: 'inherit', env: { ...env, BEAM_CHECK_DIR: dir, BEAM_CHECK_PASSWORD: password } }).on('exit', resolve);
    });
    if (code) failed++;
    await remoteAccess(dir);
  } else photo('not-started');
  const errors = path.join(dir, 'error.log');
  check('no errors in the app', !fs.existsSync(errors), fs.existsSync(errors) ? fs.readFileSync(errors, 'utf8').slice(0, 1500) : undefined);
  await stop(proc);
}

// Remote access the way the app does it: Cloudflare's tool is downloaded, unpacked and started, and its link leads here.
async function remoteAccess(dir) {
  const { Tunnel } = require('../src/main/tunnel');
  const tunnel = new Tunnel(path.join(dir, 'bin'));
  tunnel.start({ provider: 'cloudflare', port: PORT });
  await until(() => ['online', 'error'].includes(tunnel.status.state), 90000);
  const { url, message } = tunnel.status, title = html => (/<title>(.*?)<\/title>/.exec(html) || [])[1];
  if (check('remote access gives a link', !!url, url ? undefined : message)) {
    // A new address takes a moment to be known, and a computer that asks too early believes for a while that there is none.
    const known = async () => (await (await fetch(`https://cloudflare-dns.com/dns-query?type=A&name=${new URL(url).hostname}`, { headers: { accept: 'application/dns-json' } })).json()).Status === 0;
    await until(async () => (await known()) || sleep(2000), 60000);
    const here = title(await get(`http://127.0.0.1:${PORT}/`));
    let there;
    await until(async () => { there = title(await (await fetch(url, { signal: AbortSignal.timeout(8000) })).text()); return there === here; }, 60000);
    check('and the link opens the sign-in page', !!here && there === here, there);
  }
  const { proc } = tunnel;
  tunnel.stop();
  check('turning it off ends the tool', !proc || await until(() => proc.exitCode !== null || proc.signalCode !== null, 8000));
}

function start(file, args, env, name) {
  const log = fs.createWriteStream(path.join(OUT, `${name}.log`));
  const proc = spawn(file, args, { env });
  proc.stdout.pipe(log, { end: false }); proc.stderr.pipe(log, { end: false });
  proc.ended = new Promise(resolve => proc.on('exit', () => resolve(true)));
  return proc;
}
async function stop(proc) {
  proc.kill('SIGTERM');
  if (!check('it quits when asked', await Promise.race([proc.ended, sleep(8000)]))) proc.kill('SIGKILL');
}

// ---------------------------------------------------------------- the finished app
// Runs a line of code in the app's window, through Chromium's debugging port.
async function ask(port, code) {
  const page = JSON.parse(await get(`http://127.0.0.1:${port}/json`)).find(p => /src\/app\/index\.html/.test(p.url));
  if (!page) throw new Error('no window yet');
  const WebSocket = require('ws');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  try {
    return await new Promise((resolve, reject) => {
      ws.on('error', reject);
      ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } })));
      ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) resolve(d.result.result.value); });
    });
  } finally { ws.close(); }
}

async function finished(appPath) {
  const run = (file, ...args) => { const r = spawnSync(file, args, { encoding: 'utf8' }); return { ok: r.status === 0, text: `${r.stdout || ''}${r.stderr || ''}`.trim() }; };
  const { version } = require('../package.json');
  const info = JSON.parse(run('plutil', '-convert', 'json', '-o', '-', path.join(appPath, 'Contents', 'Info.plist')).text);
  check('version', info.CFBundleShortVersionString === version, info.CFBundleShortVersionString);
  check('says why it needs sound and the local network', !!(info.NSAudioCaptureUsageDescription && info.NSLocalNetworkUsageDescription));
  const signed = run('codesign', '--verify', '--deep', '--strict', appPath);
  check('signature is whole', signed.ok, signed.text || undefined);
  const program = path.join(appPath, 'Contents', 'MacOS', info.CFBundleExecutable);
  const want = process.arch === 'arm64' ? 'arm64' : 'x86_64', archs = run('lipo', '-archs', program).text;
  check('made for this processor', archs.split(' ').includes(want), archs);
  console.log('INFO  needs macOS', info.LSMinimumSystemVersion);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beam-check-'));
  const proc = start(program, [`--data-dir=${dir}`, `--remote-debugging-port=${DEBUG_PORT}`], process.env, 'finished-app');
  const words = () => ask(DEBUG_PORT, 'document.body.innerText');
  if (check('it opens', await until(async () => (await words()).length > 80, 40000))) {
    await sleep(1500);
    console.log('INFO  first page:', JSON.stringify((await words()).replace(/\s+/g, ' ').slice(0, 300)));
    const inputError = await ask(DEBUG_PORT, 'beam.getState().then(s => s.inputError)');
    check('mouse and keyboard code loads', !inputError || /Accessibility/.test(inputError), inputError);
  }
  photo('finished-app');
  const errors = path.join(dir, 'error.log');
  check('no errors in the app', !fs.existsSync(errors), fs.existsSync(errors) ? fs.readFileSync(errors, 'utf8').slice(0, 1500) : undefined);
  await stop(proc);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const [mode, appPath] = process.argv.slice(2);
  if (mode === 'source') await source();
  else if (mode === 'app' && appPath) await finished(path.resolve(appPath));
  else { console.error('Use: node scripts/mac-check.js source, or: node scripts/mac-check.js app <path to Beam Remote.app>'); process.exit(2); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nEverything works');
  process.exit(failed ? 1 : 0);
}

if (process.argv.includes('--visitor')) visitor().catch(e => { console.log('FAIL ', e.stack || e); require('electron').app.exit(1); });
else if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
else module.exports = { ask };
