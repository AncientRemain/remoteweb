// Beam Remote: the desktop app. Owns the settings, the web server, the hidden capture
// window, keyboard/mouse injection, the tunnel, the tray icon and the dashboard window.
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const fixes = require('./fixes');
const power = require('./power');
const { spawn, execFile, execFileSync } = require('child_process');
const {
  app, BrowserWindow, Tray, systemPreferences, Menu, ipcMain, session, desktopCapturer, screen, shell,
  powerSaveBlocker, powerMonitor, Notification, clipboard, nativeImage, dialog, nativeTheme,
} = require('electron');

// Let Windows' graphics-card H.264 encoders handle WebRTC's baseline profile too.
app.commandLine.appendSwitch('enable-features', 'MediaFoundationH264CbpEncoding');
// The capture window is hidden: never let Chromium slow it down as a "background" page.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// Offer this PC's real address to WebRTC instead of a random ".local" name: phones on the
// same Wi-Fi can then connect directly even if their browser can't look .local names up.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
// Lowest-latency mode: video frames are marked "show immediately" (zero playout delay), like
// cloud-gaming services do. Only viewers whose session negotiates it are affected (capture.js).
app.commandLine.appendSwitch('force-fieldtrials', 'WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:0/');

// Optional separate data folder (handy for testing): --data-dir=C:\somewhere
const dataArg = process.argv.find(a => a.startsWith('--data-dir='));
if (dataArg) app.setPath('userData', path.resolve(dataArg.slice('--data-dir='.length)));

const { ConfigStore, SCHEMA, DEFAULTS } = require('./config');
const { Auth } = require('./auth');
const { StreamServer } = require('./server');
const { Tunnel, download } = require('./tunnel');
const input = require('./input');
const { SystemAudio } = require('./audio');
const cloudflare = require('./cloudflare');
const { Updater } = require('./updater');
const { PrivacyScreen, LABELS: COVER_LABELS } = require('./cover');
const boost = require('./boost');
const { Gamepads, installDriver: installPadDriver } = require('./gamepad');
const { License } = require('./license');
const QRCode = require('qrcode');
const { MAC, WINDOWS } = require('./platform');
const words = MAC ? require('../web/mac').text : s => s; // "this PC" -> "this Mac" in notifications

const APP_DIR = path.join(__dirname, '..', '..');
const WEB_DIR = path.join(APP_DIR, 'src', 'web');
const ASSETS = path.join(APP_DIR, 'assets');
const VERSION = require(path.join(APP_DIR, 'package.json')).version;
// --updated: started again by the installer after an automatic update (nobody may be at the PC).
const justUpdated = process.argv.includes('--updated');
const startHidden = process.argv.includes('--hidden') || justUpdated;
// BEAM_DEBUG=1 writes step-by-step markers to debug.log in the data folder (always written, even if the app hangs).
const dbg = (...a) => { if (process.env.BEAM_DEBUG) try { fs.appendFileSync(path.join(app.getPath('userData'), 'debug.log'), `${new Date().toISOString().slice(11, 23)} ${a.join(' ')}\n`); } catch { /* ignore */ } };

let config, auth, server, tunnel, tray, win, capWin, sysAudio, updater, cover, pads, license;
let firewall = { state: 'unknown' };
let live = null;              // stream settings in use right now (config + browser changes)
let capInfo = {};
let lastWsConfig = null, lastAudioConfig = null;
let powerId = null;
let lastClipboard = '';
let wsScale = 1, cleanRuns = 0;
let quitting = false;
let trayHintShown = false;
const hostStats = new Map();  // client id -> capture-side stats
const capLog = [];

// An unexpected error must never pop up Electron's blocking error box: that would freeze
// the stream for whoever is connected. Log it to error.log in the data folder instead.
function logError(kind, err) {
  const text = `${new Date().toISOString()} ${kind}: ${err && err.stack || err}\n`;
  console.error(text);
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'error.log'), text); } catch { /* ignore */ }
}
process.on('uncaughtException', e => logError('uncaughtException', e));
process.on('unhandledRejection', e => logError('unhandledRejection', e));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Started again by Windows (at sign-in, after a restart or a timed wake): keep the window as it is.
  app.on('second-instance', (e, argv) => { if (!(argv || []).some(a => a === '--woke' || a === '--hidden')) showWindow(); });
  if (process.platform === 'win32') app.setAppUserModelId('app.beamremote.desktop');
  app.whenReady().then(boot).catch(e => {
    dialog.showErrorBox('Beam Remote could not start', String(e && e.stack || e));
    app.exit(1);
  });
}

// ------------------------------------------------------------------ boot
async function boot() {
  const USER_DIR = app.getPath('userData');
  config = new ConfigStore(USER_DIR);
  config.watch();
  auth = new Auth(USER_DIR, p => config.get(p));
  // Paid copies (license.js): activated, a founder, a seller, or the owner's activation server.
  // The test switches only work when running from source, never in the installed app.
  const dev = !app.isPackaged;
  license = new License({
    dir: USER_DIR, log: dbg, version: VERSION,
    onHubEvent: text => auth.record('license', text),
    // A copy run from source never talks to the real activation server unless told which one to use.
    ...(dev ? { hubUrl: process.env.BEAM_LICENSE_HUB || 'http://127.0.0.1:9' } : {}),
    ...(dev && process.env.BEAM_LICENSE_PUBKEY ? { publicKey: process.env.BEAM_LICENSE_PUBKEY } : {}),
    ...(dev && process.env.BEAM_LICENSE_CUTOFF ? { cutoff: Date.parse(process.env.BEAM_LICENSE_CUTOFF) } : {}),
  });
  license.load();
  dbg('license', license.kind);
  license.on('change', () => sendToWindow('beam:state', state()));
  ensureCustomCss();
  resetLive();

  setupCaptureHandler();
  createCaptureWindow();

  // Packaged apps can't run programs from inside app.asar, so the helper is unpacked next to it.
  sysAudio = new SystemAudio(path.join(ASSETS, 'beam-audio.exe').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`));
  sysAudio.on('pcm', m => capSend('cap:pcm', m));
  sysAudio.on('log', line => dbg('[audio]', line));

  server = new StreamServer({
    config, auth, webDir: WEB_DIR, assetsDir: ASSETS, userDir: USER_DIR, version: VERSION, getWelcome: welcomeFor, mac: MAC,
  });
  server.isActivated = () => license.activated;
  server.isStreaming = () => config.get('app.streaming') !== false;
  server.isRevoked = () => !!license.public().revoked;
  server.licenseHub = license.hub;
  // Copies set up before paid copies existed ask the activation server to let them sell.
  const askToSell = () => { if (license.kind === 'founder') license.registerFounder(); };
  setTimeout(askToSell, 6000);
  setInterval(askToSell, 10 * 60000);
  // Access requests: a copy waiting to be unlocked checks every 20 s; sellers look for new
  // requests every few minutes; the owner's PC hears about them the moment they arrive.
  setInterval(() => { if (license.kind === 'none') license.checkRequest(); }, 20000);
  setInterval(() => { if (license.kind === 'seller') license.seller('info').catch(() => {}); }, 3 * 60000);
  setTimeout(() => { if (license.kind === 'seller') license.seller('info').catch(() => {}); }, 15000);
  const appName = () => config.get('appearance.appName');
  license.on('request', r => notifyPc(`${appName()}: ${r.name} is asking for access`, r.message ? `"${r.message}" Unlock it as paid or free in the Seller tab.` : 'Unlock it as paid or free in the Seller tab.', openSeller));
  license.on('requests', list => notifyPc(`${appName()}: ${list.length === 1 ? `${list[0].name} is asking for access` : `${list.length} people are asking for access`}`, 'Unlock as paid or free in the Seller tab.', openSeller));
  license.on('unlocked', () => notifyPc(`${appName()} is unlocked`, 'Your copy is ready. Open the app to finish setting it up.', showWindow));
  // Activated copies check in with the activation server, so the owner sees them and can change
  // what they may do. A copy whose access was removed locks: nobody connected stays connected.
  setTimeout(() => license.checkIn(), 10000);
  setInterval(() => license.checkIn(), 15 * 60000);
  license.on('revoked', () => {
    auth.record('license', 'The owner removed this copy\'s access. Remote access was turned off and connected devices were disconnected.');
    server.kickAll('This copy of Beam Remote no longer has access.');
    tunnel.stop();
    notifyPc(`${appName()} was locked`, 'The owner removed this copy\'s access. Talk to the person you got it from.', showWindow);
  });
  license.on('restored', () => {
    auth.record('license', 'The owner gave this copy its access back.');
    notifyPc(`${appName()} is unlocked again`, 'Your access is back. Turn on remote access to connect from other devices.', showWindow);
  });
  // Game controllers -> virtual Xbox controllers (helper + driver; see gamepad.js).
  pads = new Gamepads({ exe: path.join(ASSETS, 'beam-pad.exe').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`), log: dbg });
  pads.on('pad', p => server.send(p.clientId, { t: 'pad', i: p.index, player: p.player || 0, error: p.error || null }));
  pads.on('rumble', r => server.send(r.clientId, { t: 'rumble', i: r.index, l: r.large, s: r.small }));
  pads.on('status', () => { server.broadcast({ t: 'controllers', ...controllersInfo() }); sendToWindow('beam:status', status()); });
  if (!MAC) setTimeout(() => pads.recheck(), 5000); // finds out whether the driver is installed

  cover = new PrivacyScreen({
    appDir: APP_DIR, userDir: USER_DIR, log: dbg,
    getConfig: k => config.get(k),
    getSession: () => {
      const c = [...server.clients.values()].find(x => x.transport);
      return c ? { device: c.device, since: c.connectedAt } : null;
    },
    getStreamedDisplay: currentDisplay,
    onPeek: peek => {
      server.broadcast({ t: 'cover', ...cover.publicState(), notice: peek ? 'Someone at the PC pressed Ctrl+Alt+Shift+H: its monitor now shows the screen.' : 'The PC\'s monitor is covered again.' });
      auth.record('privacy', peek ? 'Someone at the PC uncovered the monitor (Ctrl+Alt+Shift+H).' : 'The monitor was covered again (Ctrl+Alt+Shift+H).');
    },
  });
  wireServer();
  await startServer();

  tunnel = new Tunnel(path.join(USER_DIR, 'bin'));
  tunnel.on('status', s => {
    dbg('tunnel', s.state, s.url || '');
    try { server.tunnelHost = s.url ? new URL(s.url).host.toLowerCase() : null; } catch { server.tunnelHost = null; }
    updateTray();
    sendToWindow('beam:status', status());
  });

  updater = new Updater({
    app, version: VERSION, log: dbg, openPage: openExternal,
    getMode: () => config.get('app.updates'),
    // Someone streaming, or you working in this window right now: don't restart under them.
    isBusy: () => server.clients.size > 0 || !!(win && !win.isDestroyed() && win.isVisible() && win.isFocused()),
    // Pages show "updating" and keep retrying until the new version is up. Quitting itself
    // (tunnel, sound) is handled by before-quit, so a failed install leaves the app running.
    beforeInstall: () => {
      server.broadcast({ t: 'notice', kind: 'updating', message: 'The PC is installing an update and will be back in a moment.' });
      try { input.releaseAll(); } catch { /* ignore */ }
      // Remember whether remote access was on, so the new version turns it back on by itself
      // (otherwise an update while you're away would lock you out).
      const on = ['online', 'starting', 'downloading'].includes(tunnel.status.state);
      try { fs.writeFileSync(path.join(USER_DIR, 'update-resume.json'), JSON.stringify({ tunnel: on, at: Date.now() })); } catch { /* ignore */ }
    },
    installFailed: message => server.broadcast({ t: 'notice', kind: 'update-failed', message }),
  });
  updater.on('status', onUpdateStatus);
  updater.start();
  if (justUpdated && Notification.isSupported()) {
    new Notification({ title: config.get('appearance.appName'), body: `Updated to version ${VERSION}.`, icon: path.join(ASSETS, 'icon.png') }).show();
  }
  setTimeout(checkFirewall, 4000);

  config.onChange(onConfigChanged);
  watchFront();
  auth.onRecord(e => sendToWindow('beam:log', e));
  screen.on('display-added', () => {
    sendToWindow('beam:state', state());
    // A monitor that woke up again: pick the picture back up for anyone waiting.
    if (server.clients.size) capSend('cap:reacquire');
    cover.update();
  });
  screen.on('display-removed', () => { sendToWindow('beam:state', state()); input.refreshVirtual(); cover.update(); });
  screen.on('display-metrics-changed', () => { input.refreshVirtual(); cover.update(); });

  // Without this menu, copy, paste and quit shortcuts don't work in a Mac app.
  if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  createTray();
  const atLogin = MAC && app.getLoginItemSettings().wasOpenedAtLogin;
  if (!(startHidden || atLogin || config.get('app.startMinimized'))) showWindow();
  if (MAC) {
    watchMacPermissions();
    app.on('activate', showWindow); // the Dock icon was clicked
  }
  applyLoginItem();
  input.setOptions({ blockWinKey: config.get('security.blockWinKey') });
  if (!input.available()) console.error('Input injection unavailable:', input.loadError());

  // Back from an automatic update: put remote access back the way it was.
  let resumed = null;
  const resumeFile = path.join(USER_DIR, 'update-resume.json');
  try { resumed = JSON.parse(fs.readFileSync(resumeFile, 'utf8')); fs.unlinkSync(resumeFile); } catch { /* not after an update */ }
  // Back from a restart asked for on the stream page (within 3 hours, even with Windows updates).
  let afterRestart = null;
  const restartFile = path.join(USER_DIR, 'restart-resume.json');
  try { afterRestart = JSON.parse(fs.readFileSync(restartFile, 'utf8')); fs.unlinkSync(restartFile); } catch { /* not after a restart */ }
  if (afterRestart && !(Date.now() - afterRestart.at < 3 * 3600e3)) afterRestart = null;
  if (afterRestart) auth.record('restart', `Back after the restart${afterRestart.tunnel ? '. Remote access was turned back on' : ''}.`);
  const tunnelWasOn = !!(resumed && resumed.tunnel && Date.now() - resumed.at < 30 * 60000) || !!(afterRestart && afterRestart.tunnel);
  const streamingOn = config.get('app.streaming') !== false || license.kind === 'hub';
  if ((config.get('network.tunnelAutoStart') || tunnelWasOn) && config.get('network.tunnel') !== 'none' && auth.passwordSet && streamingOn) startTunnel();
  powerMonitor.on('resume', onResume);
  refreshPower().then(() => sendToWindow('beam:state', state()));

  setInterval(tick, 1000);
  setInterval(adaptBitrate, 2000);
  setInterval(sampleCpu, 2000);
}

function ensureCustomCss() {
  const f = path.join(app.getPath('userData'), 'custom.css');
  if (!fs.existsSync(f)) {
    fs.writeFileSync(f, [
      '/* Beam Remote custom style. Anything here is added to both the browser page and the app.',
      '   Save the file and refresh the page to see changes. Examples:',
      '',
      '   :root { --accent: #ff4f81; --radius: 20px; }',
      '   .login-card h1 { letter-spacing: 0.08em; }',
      '   #stats { font-size: 13px; }',
      '*/',
      '',
    ].join('\n'));
  }
}

async function httpsCreds() {
  if (!config.get('server.https')) return null;
  const dir = path.join(app.getPath('userData'), 'cert');
  const keyFile = path.join(dir, 'key.pem'), certFile = path.join(dir, 'cert.pem');
  const ips = lanAddresses().map(a => a.address);
  const metaFile = path.join(dir, 'names.json');
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { /* none */ }
  const fresh = meta && JSON.stringify(meta.ips) === JSON.stringify(ips) && fs.existsSync(keyFile) && fs.existsSync(certFile);
  if (!fresh) {
    const selfsigned = require('selfsigned');
    const notAfter = new Date(); notAfter.setFullYear(notAfter.getFullYear() + 10);
    const pems = await selfsigned.generate([{ name: 'commonName', value: os.hostname() }], {
      keySize: 2048, algorithm: 'sha256', notAfterDate: notAfter,
      extensions: [
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true },
        { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 2, value: os.hostname() }, { type: 7, ip: '127.0.0.1' }, ...ips.map(ip => ({ type: 7, ip }))] },
      ],
    });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(keyFile, pems.private);
    fs.writeFileSync(certFile, pems.cert);
    fs.writeFileSync(metaFile, JSON.stringify({ ips }));
  }
  return { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
}

async function startServer() {
  let creds = null;
  dbg('startServer: https', config.get('server.https'));
  try { creds = await httpsCreds(); } catch (e) { logError('HTTPS certificate', e); }
  dbg('startServer: creds', !!creds);
  let st = await server.start(creds);
  dbg('startServer: started', JSON.stringify(st));
  // Right after "Restart as administrator" the old copy may still hold the port briefly.
  for (let i = 0; i < 6 && st.error && /already in use/.test(st.error); i++) {
    await new Promise(r => setTimeout(r, 1000));
    st = await server.start(creds);
  }
  if (st.error) console.error(st.error);
  sendToWindow('beam:status', status());
}

// ------------------------------------------------------------------ Mac permissions
// macOS asks the user before an app may see the screen or use the keyboard and mouse. Both are
// switched on in System Settings; this only opens the right page and notices when it's done.
function macPermissions() {
  if (process.platform !== 'darwin') { // a copy only pretending to be on a Mac (platform.js)
    const ok = String(process.env.BEAM_TEST_MACPERMS || '');
    return { screen: ok.includes('screen'), accessibility: ok.includes('accessibility') };
  }
  return { screen: systemPreferences.getMediaAccessStatus('screen') === 'granted', accessibility: systemPreferences.isTrustedAccessibilityClient(false) };
}
function openMacPermission(which) {
  if (!MAC || !['screen', 'accessibility'].includes(which)) return false;
  if (process.platform !== 'darwin') { console.log('[mac permission]', which); return true; }
  // Asking once puts Beam Remote on that page's list.
  if (which === 'screen') screenSources(); else systemPreferences.isTrustedAccessibilityClient(true);
  shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?Privacy_${which === 'screen' ? 'ScreenCapture' : 'Accessibility'}`);
  return true;
}
function watchMacPermissions() {
  let last = JSON.stringify(macPermissions());
  setInterval(() => {
    const now = JSON.stringify(macPermissions());
    if (now === last) return;
    last = now;
    sendToWindow('beam:state', state());
    for (const c of server.clients.values()) server.send(c.id, { t: 'config', ...welcomeFor(c) });
  }, 3000);
}

// ------------------------------------------------------------------ displays & capture
function displayList() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    name: d.label || `Screen ${i + 1}`,
    primary: d.id === primary.id,
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor),
    refresh: Math.round(d.displayFrequency || 60),
  }));
}

function currentDisplay() {
  const all = screen.getAllDisplays();
  const want = live && live.display;
  return all.find(d => String(d.id) === String(want)) || screen.getPrimaryDisplay();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const screenSources = () => desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => []);

// Wakes a sleeping monitor with a one-pixel mouse wiggle (counts as activity for Windows).
function wakeDisplay() {
  if (process.env.BEAM_INPUT_DRYRUN) { console.log('[input] wake display'); return; }
  input.nudge();
}

function setupCaptureHandler() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    // Electron throws if this is answered twice, or answered with no screen, so answer once, safely.
    let answered = false;
    const reply = streams => {
      if (answered) return;
      answered = true;
      try { callback(streams); } catch (e) { if (!/no video stream was provided/i.test(e.message)) logError('capture reply', e); }
    };
    try {
      if (MAC && !macPermissions().screen) {
        screenSources(); // puts Beam Remote on the list in System Settings
        server.broadcast({ t: 'error', code: 'no-screen', message: 'macOS hasn\'t let Beam Remote see the screen yet. On the Mac, open System Settings, Privacy & Security, Screen Recording, turn on Beam Remote, then reopen it.' });
        return reply({});
      }
      const d = currentDisplay();
      let sources = await screenSources();
      if (!sources.length) {
        // No screen at all: the monitor is asleep or off (many disappear from Windows when they
        // sleep). Wake it and give it a few seconds to come back.
        server.broadcast({ t: 'notice', kind: 'waking', message: 'Your PC\'s screen is asleep. Waking it up…' });
        for (let i = 0; i < 8 && !sources.length; i++) {
          wakeDisplay();
          await sleep(1000);
          sources = await screenSources();
        }
        dbg('handler: after waking, sources', sources.length);
      }
      const all = screen.getAllDisplays();
      const src = sources.find(s => String(s.display_id) === String(d.id))
        || sources[all.findIndex(x => String(x.id) === String(d.id))] || sources[0];
      if (!src) {
        server.broadcast({ t: 'error', code: 'no-screen', message: 'Your PC\'s screen is off and couldn\'t be woken up. It may be switched off at the monitor.' });
        return reply({});
      }
      // Macs place the pointer in points, Windows in real pixels.
      try { input.setTarget(process.platform === 'darwin' ? d.bounds : screen.dipToScreenRect(null, d.bounds)); } catch { input.setTarget(null); }
      // Windows sound comes from the beam-audio helper instead.
      reply(MAC && request.audioRequested ? { video: src, audio: 'loopback' } : { video: src });
    } catch (e) {
      logError('capture handler', e);
      reply({});
    }
  }, { useSystemPicker: false });
}

function createCaptureWindow() {
  capWin = new BrowserWindow({
    show: false, width: 320, height: 240, skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-capture.js'), contextIsolation: true, sandbox: true,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
    },
  });
  capWin.loadFile(path.join(APP_DIR, 'src', 'capture', 'capture.html'));
  capWin.webContents.on('render-process-gone', (_e, d) => {
    console.error('capture window crashed', d.reason);
    if (!quitting) setTimeout(() => {
      try { capWin.destroy(); } catch { /* ignore */ }
      createCaptureWindow();
      server.broadcast({ t: 'restart', message: 'The streamer restarted.' });
    }, 1000);
  });
  capWin.on('close', e => { if (!quitting) e.preventDefault(); });
}

function capSend(ch, data) { if (capWin && !capWin.isDestroyed()) capWin.webContents.send(ch, data); }
// WebSocket encoding rests while every WebSocket viewer has paused its picture.
let wsIdle = false;
function updateWsIdle() {
  const ws = [...server.clients.values()].filter(x => x.transport === 'websocket');
  const idle = ws.length > 0 && ws.every(x => x.paused);
  if (idle !== wsIdle) { wsIdle = idle; capSend('cap:ws-idle', { idle }); }
}
// soundWithPicture: a Mac hands its sound over with the picture; Windows has the beam-audio helper.
function pushCaptureConfig() { capSend('cap:config', { settings: live, ice: config.get('network.iceServers'), soundWithPicture: MAC }); updateAudio(); }

// System sound runs only while someone is actually streaming with sound on.
function updateAudio() {
  if (!sysAudio || !server) return;
  const streaming = [...server.clients.values()].some(c => c.transport);
  if (streaming && live.audio !== 'off' && !MAC) sysAudio.start({ mute: live.audio === 'loopbackWithMute' });
  else sysAudio.stop();
  updatePriority(); // the helper may have a new process
}
function resetLive() { live = { ...config.get('stream') }; wsScale = 1; }

ipcMain.on('cap:ready', (e, info) => { if (e.sender !== capWin?.webContents) return; capInfo = info; pushCaptureConfig(); });
ipcMain.on('cap:signal', (e, { id, data }) => { if (e.sender === capWin?.webContents) server.send(id, { t: 'signal', data }); });
let mediaCount = 0;
ipcMain.on('cap:media', (e, m) => {
  if (e.sender !== capWin?.webContents) return;
  if (++mediaCount <= 3 || mediaCount % 300 === 0) dbg('media', mediaCount, m.kind, m.key, m.data && m.data.byteLength, m.data && m.data.constructor && m.data.constructor.name);
  server.media(m.kind, m.key, m.ts, m.data, m.fps);
  if (mediaCount <= 3) dbg('media sent', mediaCount);
});
ipcMain.on('cap:wsconfig', (e, cfg) => {
  if (e.sender !== capWin?.webContents) return;
  lastWsConfig = cfg;
  for (const c of server.clients.values()) if (c.transport === 'websocket') server.send(c.id, { t: 'wsconfig', ...cfg });
});
ipcMain.on('cap:audioconfig', (e, cfg) => {
  if (e.sender !== capWin?.webContents) return;
  lastAudioConfig = cfg;
  for (const c of server.clients.values()) if (c.transport === 'websocket') server.send(c.id, { t: 'audioconfig', ...cfg });
});
ipcMain.on('cap:input', (e, { id, e: ev }) => { if (e.sender === capWin?.webContents) handleInput(server.clients.get(id), ev); });
ipcMain.on('cap:stats', (e, { id, stats }) => {
  if (e.sender !== capWin?.webContents) return;
  hostStats.set(id, stats);
  server.send(id, { t: 'hoststats', s: stats });
});
ipcMain.on('cap:state', (e, { id, state: st }) => {
  if (e.sender !== capWin?.webContents) return;
  // The page's socket already dropped and now its video link died too: it's really gone.
  if (st === 'failed' || st === 'closed') server.endIfDetached(id);
});
ipcMain.on('cap:error', (e, { id, code, message }) => {
  if (e.sender !== capWin?.webContents) return;
  dbg('[capture error]', code || '', message);
  const msg = { t: 'error', code: code || 'stream', message };
  if (id) server.send(id, msg); else server.broadcast(msg);
  if (code !== 'capture') sendToWindow('beam:toast', { kind: 'error', text: message });
});
ipcMain.on('cap:log', (e, line) => {
  if (e.sender !== capWin?.webContents) return;
  capLog.push(`${new Date().toLocaleTimeString()}  ${line}`);
  if (capLog.length > 200) capLog.shift();
  dbg('[capture]', line);
});

function handleInput(c, ev) {
  if (!c || !server.clients.has(c.id) || !config.get('security.allowControl') || !Array.isArray(ev)) return;
  if (ev[0] === 'g' || ev[0] === 'gc' || ev[0] === 'gd') { handlePad(c, ev); return; }
  if (ev[0] === 'r') pads.neutral(c.id); // "let go of everything"
  if (process.env.BEAM_INPUT_DRYRUN) { console.log('[input]', JSON.stringify(ev)); return; } // testing without touching the real PC
  input.handle(ev);
}

// gc = controller connected, g = its full state, gd = disconnected.
function handlePad(c, ev) {
  if (MAC || !config.get('security.allowControllers')) return;
  if (process.env.BEAM_PAD_DRYRUN) { console.log('[pad]', JSON.stringify(ev)); return; }
  if (ev[0] === 'gc') pads.connect(c.id, ev[1], ev[2]);
  else if (ev[0] === 'g') pads.update(c.id, ev[1], ev[2], ev.slice(3));
  else pads.disconnect(c.id, ev[1]);
}

function controllersInfo() {
  return { allowed: !MAC && !!(config.get('security.allowControl') && config.get('security.allowControllers')), driver: pads ? pads.driver : 'unknown' };
}

// ------------------------------------------------------------------ browser connections
function clientSchema() {
  const out = {};
  for (const [k, v] of Object.entries(SCHEMA)) if (k.startsWith('client.') || k.startsWith('stream.')) out[k] = v;
  return out;
}

function welcomeFor(c) {
  return {
    appName: config.get('appearance.appName'),
    appearance: config.get('appearance'),
    client: config.get('client'),
    presets: config.get('presets'),
    stream: live,
    displays: displayList(),
    display: String(currentDisplay().id),
    ice: config.get('network.iceServers'),
    control: config.get('security.allowControl') && input.available(),
    device: c.device,
    ip: c.ip, // lets the page remember per network whether direct connections work
    version: VERSION,
    schema: clientSchema(),
    secureTunnel: c.tunnel,
    update: updatePublic(),
    cover: cover.publicState(),
    controllers: controllersInfo(),
    restart: restartInfo(c),
    // Apps this device's custom buttons may open (names only; the paths stay on this PC).
    launch: config.get('security.allowControl') ? (config.get('launchApps') || []).map(a => ({ id: a.id, name: a.name })) : [],
    front: frontNow(),
  };
}

// ------------------------------------------------------------------ app in front (profiles)
// The stream page can switch to one of its profiles while a chosen app is in front, so pages are
// told the program in front (only its .exe name) whenever it changes, while anyone is connected.
let frontExe = '';
function frontNow() {
  if (!WINDOWS || !fixes.available()) return '';
  try { const w = fixes.foreground(); return (w && w.exe) || ''; } catch { return ''; }
}
function watchFront() {
  const t = setInterval(() => {
    if (!server || !server.clients.size) return;
    const exe = frontNow();
    if (!exe || exe === frontExe) return; // nothing in front (lock screen, switching): keep the last one
    frontExe = exe;
    server.broadcast({ t: 'front', exe });
  }, 1500);
  if (t.unref) t.unref();
}

// ------------------------------------------------------------------ apps for the stream page's buttons
// A custom button on the stream page can open an app on this PC, but only one the owner put on the
// list in the app (Browser controls, Apps for buttons). A copy run from source only says what it would open.
function launchApp(c, id) {
  const reply = (ok, message) => server.send(c.id, { t: 'launch-result', ok, message });
  if (!config.get('security.allowControl')) return reply(false, 'This device can only watch.');
  const a = (config.get('launchApps') || []).find(x => x.id === id);
  if (!a) return reply(false, 'That app is no longer on this PC\'s list. Add it in the app on the PC: Browser controls, Apps for buttons.');
  if (!app.isPackaged) return reply(true, `Test copy: would open ${a.name}.`);
  shell.openPath(a.path).then(err => {
    if (err) return reply(false, `${a.name} didn't open: ${err}`);
    auth.record('launch', `${c.device} opened ${a.name} from the stream page.`, c.ip);
    reply(true, `Opening ${a.name}…`);
  }).catch(e => reply(false, `${a.name} didn't open: ${e.message}`));
}

// ------------------------------------------------------------------ streaming on/off (Home)
// Off: everyone is disconnected and nobody can connect. Remote access stops too, except on the
// activation server, which other copies still need. On: remote access starts again if it's set up.
function applyStreaming() {
  const on = config.get('app.streaming') !== false;
  if (on) {
    auth.record('streaming', 'Streaming was turned on.');
    if (config.get('network.tunnel') !== 'none' && auth.passwordSet && ['stopped', 'error'].includes(tunnel.status.state)) startTunnel();
  } else {
    auth.record('streaming', 'Streaming was turned off. Connected devices were disconnected.');
    server.streamingOff();
    if (license.kind !== 'hub') tunnel.stop();
  }
  updateTray();
  sendToWindow('beam:state', state());
  sendToWindow('beam:status', status());
}

// ------------------------------------------------------------------ Windows power settings
// What remote restarts and timed sleeps need from Windows (power.js reads it, no admin needed).
// Changing the power plan needs admin, so changes go through Windows' own prompt, and every change
// is read back afterwards: "ok" means Windows really has the new value.
let powerCache = null, powerReading = null;
// Tests only (copies run from source): a pretend PC, so every state can be seen without changing this one.
const powerFake = !app.isPackaged && process.env.BEAM_TEST_POWER ? JSON.parse(process.env.BEAM_TEST_POWER) : null;

const powerSettings = () => (WINDOWS ? powerCache || { supported: true, loading: true } : { supported: false });

// Will Windows really start the app at sign-in? Task Manager's startup list can switch it off separately.
function startsAtSignIn() {
  const on = config.get('app.startWithWindows');
  if (!on || !WINDOWS || !app.isPackaged) return on;
  try { return app.getLoginItemSettings().executableWillLaunchAtLogin; } catch { return on; }
}

// fresh: after a change, so a reading that began before it doesn't count.
async function refreshPower(fresh = false) {
  if (fresh && powerReading) await powerReading.catch(() => {});
  if (!powerReading) {
    powerReading = (powerFake ? Promise.resolve({ supported: true, ...powerFake }) : power.read()).then(read => {
      const p = { starts: startsAtSignIn(), ...read };
      const changed = JSON.stringify(p) !== JSON.stringify(powerCache);
      powerCache = p;
      if (changed && server) for (const c of server.clients.values()) server.send(c.id, { t: 'power', restart: restartInfo(c) });
      return p;
    }).finally(() => { powerReading = null; });
  }
  return powerReading;
}

// Runs powercfg commands as administrator, behind one Windows prompt. 'ok', 'cancelled' or 'failed'.
function runElevated(commands) {
  if (!app.isPackaged) { console.log('[power] dry run: would run as administrator:', commands.map(a => a.join(' ')).join(' ; ')); return Promise.resolve(powerFake ? powerFake.answer || 'ok' : 'dry-run'); }
  const ps = s => `'${String(s).replace(/'/g, "''")}'`;
  const script = commands.map(a => `& ${ps(a[0])} ${a.slice(1).map(ps).join(' ')}; if ($LASTEXITCODE) { exit $LASTEXITCODE }`).join('\n') + '\nexit 0';
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const outer = `try { $p = Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'; exit $p.ExitCode } catch { exit 1223 }`;
  return new Promise(resolve => {
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', outer], { windowsHide: true, timeout: 180000 }, err => {
      if (!err) return resolve('ok');
      resolve(err.code === 1223 ? 'cancelled' : 'failed');
    });
  });
}

async function setPowerSetting(what, on) {
  if (what === 'starts') {
    startAtSignIn(on);
    const p = await refreshPower(true);
    return { result: p.starts === on ? 'ok' : 'unchanged', power: p };
  }
  const commands = power.setCommands(what, on);
  if (!commands.length) return { result: 'failed', power: await refreshPower() };
  let result = await runElevated(commands);
  if (powerFake && result === 'ok' && !powerFake.stuck) powerFake[what] = on;
  const p = await refreshPower(true);
  if (result === 'ok' && p[what] !== on) result = 'unchanged';
  if (result === 'ok') auth.record('power', `Windows setting changed: ${what === 'signInOnWake' ? 'sign-in after waking' : 'wake timers'} ${on ? 'on' : 'off'}.`);
  return { result, power: p };
}

// Saves the choice and tells Windows again, which also switches it back on in Task Manager's startup list.
function startAtSignIn(on) {
  config.update({ 'app.startWithWindows': on });
  applyLoginItem();
  if (powerFake && 'starts' in powerFake && !powerFake.stuck) powerFake.starts = on;
}

// The setup button: everything a restart or a timed sleep needs to come back by itself. Beam
// Remote's own settings first, then the power plan (one prompt, and only if something is wrong),
// then Windows' own window for automatic sign-in, the one step that is done in Windows.
let settingUp = null;
function powerSetup() {
  if (!settingUp) settingUp = runPowerSetup().finally(() => { settingUp = null; });
  return settingUp;
}
async function runPowerSetup() {
  config.update({ 'security.allowRestart': true, ...(config.get('network.tunnel') !== 'none' ? { 'network.tunnelAutoStart': true } : {}) });
  startAtSignIn(true);
  let p = await refreshPower(true), result = 'ok';
  const commands = power.setupCommands(p);
  if (commands.length) {
    result = await runElevated(commands);
    if (powerFake && result === 'ok' && !powerFake.stuck) Object.assign(powerFake, { signInOnWake: false, wakeTimers: true });
    p = await refreshPower(true);
  }
  if (result === 'ok' && (power.setupCommands(p).length || !p.starts)) result = 'unchanged';
  if (result === 'ok') auth.record('power', 'This PC was set up for restarts and timed sleeps from a connected device.');
  const signIn = p.autoSignIn ? 'on' : result === 'cancelled' ? 'skipped' : await openAutoSignIn();
  return { result, signIn, power: p };
}

// Automatic sign-in is changed in Windows' own window (netplwiz), so the Windows password is only
// ever typed into Windows. It needs admin, so Windows asks first.
function openAutoSignIn() {
  if (!app.isPackaged) { console.log('[power] dry run: would open netplwiz as administrator'); return Promise.resolve('dry-run'); }
  return new Promise(resolve => {
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', 'try { Start-Process netplwiz -Verb RunAs } catch { exit 1223 }'], { windowsHide: true, timeout: 180000 },
      err => resolve(!err ? 'ok' : err.code === 1223 ? 'cancelled' : 'failed'));
  });
}

// ------------------------------------------------------------------ sleep until a time
// From the stream page: a Windows task set to wake the PC at that time, then sleep (or hibernate).
// Beam Remote keeps running through it, so remote access comes back on its own after the wake.
const WAKE_TASK = 'Beam Remote wake';
let sleepPlan = null, awakeHoldId = null, awakeHoldTimer = null;

function localIso(ms) {
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
const xmlText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function createWakeTask(until, cb) {
  const args = [...(app.isPackaged ? [] : [`"${APP_DIR}"`]), ...(dataArg ? [`"${dataArg}"`] : []), '--hidden', '--woke'].join(' ');
  const xml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Wakes this PC at the time chosen in Beam Remote. Removed after the wake.</Description></RegistrationInfo>
  <Triggers><TimeTrigger><StartBoundary>${localIso(until)}</StartBoundary><Enabled>true</Enabled></TimeTrigger></Triggers>
  <Settings>
    <WakeToRun>true</WakeToRun>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT5M</ExecutionTimeLimit>
  </Settings>
  <Actions><Exec><Command>${xmlText(process.execPath)}</Command><Arguments>${xmlText(args)}</Arguments></Exec></Actions>
</Task>`;
  const file = path.join(os.tmpdir(), `beam-wake-${process.pid}.xml`);
  try { fs.writeFileSync(file, '\ufeff' + xml, 'utf16le'); } catch (e) { cb(e); return; }
  execFile('schtasks', ['/Create', '/TN', WAKE_TASK, '/XML', file, '/F'], { windowsHide: true }, err => {
    try { fs.unlinkSync(file); } catch { /* ignore */ }
    cb(err);
  });
}

async function sleepPc(c, { until, hibernate }) {
  if (process.platform !== 'win32' || !config.get('security.allowControl') || !config.get('security.allowRestart')) {
    server.send(c.id, { t: 'notice', kind: 'info', message: 'Sleeping this PC from a device is turned off in the app on the PC.' });
    return;
  }
  const problem = power.wakeTimeProblem(until);
  if (problem) { server.send(c.id, { t: 'notice', kind: 'info', message: problem }); return; }
  const p = await refreshPower();
  if (!p.wakeTimers) {
    server.send(c.id, { t: 'notice', kind: 'info', message: 'Wake timers are off, so this PC couldn\'t wake itself. It stayed on. Press "Set up this PC" in the app on the PC: Power & sign-in.' });
    return;
  }
  const mode = hibernate && p.hibernate ? 'hibernate' : 'sleep';
  sleepPlan = { until, mode, tunnel: ['online', 'starting', 'downloading'].includes(tunnel.status.state) };
  const when = new Date(until).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  auth.record('sleep', `${c.device} put this PC to ${mode} until ${when}.`, c.ip);
  server.broadcast({ t: 'notice', kind: 'sleeping', until, mode, signInOnWake: p.signInOnWake });
  try { input.releaseAll(); } catch { /* ignore */ }
  // A copy run from source (tests) never sleeps the PC or adds a task.
  if (!app.isPackaged) { console.log(`[sleep] dry run: would add the wake task for ${localIso(until)} and ${mode}`); return; }
  createWakeTask(until, err => {
    if (err) {
      // No wake-up, no sleep: you'd be locked out until someone pressed the power button.
      sleepPlan = null;
      auth.record('sleep', `The wake-up time could not be set (${err.message}), so the PC stayed on.`);
      server.broadcast({ t: 'notice', kind: 'info', message: 'The PC could not set its wake-up time, so it stayed on.' });
      return;
    }
    const state = mode === 'hibernate' ? 'Hibernate' : 'Suspend';
    setTimeout(() => execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('${state}', $false, $false)`], { windowsHide: true }, () => {}), 3000);
  });
}

// Back from sleep or hibernate. After a timed wake Windows counts as "unattended" and would sleep
// again within about 2 minutes, so the screen is woken and the PC held awake for 10 minutes.
function onResume() {
  const plan = sleepPlan;
  sleepPlan = null;
  if (!plan) return;
  execFile('schtasks', ['/Delete', '/TN', WAKE_TASK, '/F'], { windowsHide: true }, () => {});
  auth.record('sleep', Date.now() >= plan.until - 120000 ? 'Woke up at the set time.' : 'Woke up early.');
  wakeDisplay();
  setTimeout(wakeDisplay, 15000);
  holdAwake(10 * 60000);
  if (plan.tunnel) setTimeout(() => { if (tunnel.status.state !== 'online') { tunnel.stop(); startTunnel(); } }, 60000);
}

function holdAwake(ms) {
  clearTimeout(awakeHoldTimer);
  if (awakeHoldId === null) awakeHoldId = powerSaveBlocker.start('prevent-display-sleep');
  awakeHoldTimer = setTimeout(() => { if (awakeHoldId !== null) { powerSaveBlocker.stop(awakeHoldId); awakeHoldId = null; } }, ms);
}

// ------------------------------------------------------------------ fix a stuck PC
// From the stream page (its PC power menu, or shortcuts set on the device): force-close the window
// in front or every app, show the desktop, or unfreeze (let go of every key and button, take the
// screen again). They run here, not as simulated keys, so they work even when a window Windows
// shields from simulated input (a passkey or security prompt) is in front and the mouse seems stuck.
// A copy run from source only says what it would close.
function runFix(c, action) {
  if (!config.get('security.allowControl')) { server.send(c.id, { t: 'fix-result', action, ok: false, message: 'This device can only watch.' }); return; }
  const reply = r => {
    server.send(c.id, { t: 'fix-result', action, ok: !!r.ok, message: r.message });
    if (r.ok && !r.dryRun && action !== 'unfreeze') auth.record('fix', `${c.device}: ${r.message}`, c.ip);
  };
  const opts = { ownExe: process.execPath, dryRun: !app.isPackaged };
  if (!WINDOWS && action !== 'unfreeze') return reply({ ok: false, message: 'Only on Windows.' });
  if (action === 'close-front') return reply(fixes.closeFront(opts));
  if (action === 'close-all') return fixes.closeAll(opts, reply);
  if (action === 'desktop') return fixes.showDesktop(opts, reply);
  if (action === 'unfreeze') {
    try { input.releaseAll(); } catch { /* ignore */ }
    wakeDisplay();
    capSend('cap:reacquire');
    let msg = 'Let go of every key and mouse button and restarted the picture.';
    const w = WINDOWS ? fixes.foreground() : null;
    if (w && w.pid && !fixes.keepReason(w, process.execPath)) {
      const name = w.title ? w.title.slice(0, 60) : w.exe.replace(/\.exe$/i, '');
      if (/credentialuibroker|consent|securityhealth|lockapp/i.test(w.exe) || !w.file) msg += ` A Windows window (${name}) is in front and may be blocking clicks: try "Force-close the app in front".`;
    }
    return reply({ ok: true, message: msg });
  }
  reply({ ok: false, message: 'Unknown action.' });
}

// ------------------------------------------------------------------ restart Beam Remote
// From the stream page's PC power menu: Beam Remote closes and opens again (hidden), with remote
// access back on if it was on, and the page reconnects by itself within seconds.
let restartingApp = false;
function restartApp(c) {
  if (!config.get('security.allowControl')) {
    server.send(c.id, { t: 'notice', kind: 'info', message: 'This device can only watch, so it can\'t restart Beam Remote.' });
    return;
  }
  if (restartingApp) return;
  restartingApp = true;
  const on = ['online', 'starting', 'downloading'].includes(tunnel.status.state);
  try { fs.writeFileSync(path.join(app.getPath('userData'), 'update-resume.json'), JSON.stringify({ tunnel: on, at: Date.now() })); } catch { /* ignore */ }
  auth.record('app', `${c.device} restarted Beam Remote from the stream page.`, c.ip);
  server.broadcast({ t: 'notice', kind: 'restarting-app' });
  setTimeout(() => {
    const args = process.argv.slice(1).filter(a => !['--updated', '--woke', '--hidden'].includes(a));
    app.relaunch({ args: [...args, '--hidden'] });
    quit();
  }, 600);
}

// ------------------------------------------------------------------ restart this PC
// From the stream page's power menu. Beam Remote opens once after Windows signs in (a RunOnce
// entry, so "Start when I sign in to Windows" can stay off) and turns remote access back on if it
// was on, so the page that asked reconnects by itself. Windows has to sign in on its own for that
// (automatic sign-in); otherwise the PC waits at the sign-in screen until someone signs in.
const RUNONCE_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce';
const RUNONCE_NAME = 'BeamRemoteAfterRestart';
let restartingPc = false;

function restartInfo(c) {
  const p = powerSettings();
  return {
    supported: WINDOWS,
    allowed: WINDOWS && !!config.get('security.allowControl') && !!config.get('security.allowRestart'),
    autoSignIn: !!p.autoSignIn,
    wakeTimers: p.wakeTimers,
    signInOnWake: p.signInOnWake,
    hibernate: p.hibernate,
    // A quick tunnel gets a new address after a restart; your own domain, the home network and Tailscale keep theirs.
    sameAddress: !(c && c.tunnel && config.get('network.tunnel') === 'cloudflare'),
  };
}

async function restartPc(c) {
  if (restartingPc) return;
  if (!WINDOWS || !config.get('security.allowControl') || !config.get('security.allowRestart')) {
    server.send(c.id, { t: 'notice', kind: 'info', message: 'Restarting this PC from a device is turned off in the app on the PC.' });
    return;
  }
  restartingPc = true;
  const { autoSignIn } = await refreshPower().catch(powerSettings);
  const tunnelOn = ['online', 'starting', 'downloading'].includes(tunnel.status.state);
  try { fs.writeFileSync(path.join(app.getPath('userData'), 'restart-resume.json'), JSON.stringify({ tunnel: tunnelOn, at: Date.now() })); } catch (e) { dbg('restart: could not save the resume note:', e.message); }
  const start = [`"${process.execPath}"`, ...(app.isPackaged ? [] : [`"${APP_DIR}"`]), ...(dataArg ? [`"${dataArg}"`] : []), '--hidden'].join(' ');
  auth.record('restart', `${c.device} restarted this PC from the stream page.`, c.ip);
  server.broadcast({ t: 'notice', kind: 'restarting', autoSignIn: !!autoSignIn });
  try { input.releaseAll(); } catch { /* ignore */ }
  // A copy run from source (tests) never restarts the PC or touches the registry.
  if (!app.isPackaged) {
    console.log(`[restart] dry run: would add RunOnce ${RUNONCE_NAME} = ${start} and run "shutdown /r /t 5"`);
    restartingPc = false;
    return;
  }
  execFile('reg', ['add', RUNONCE_KEY, '/v', RUNONCE_NAME, '/t', 'REG_SZ', '/d', start, '/f'], { windowsHide: true }, err => {
    if (err) dbg('restart: could not add the RunOnce entry:', err.message); // restart anyway
    execFile('shutdown', ['/r', '/t', '5', '/c', 'Beam Remote is restarting this PC for a connected device.'], { windowsHide: true }, err2 => {
      if (!err2) return;
      restartingPc = false;
      try { fs.unlinkSync(path.join(app.getPath('userData'), 'restart-resume.json')); } catch { /* ignore */ }
      auth.record('restart', `The restart did not start: ${err2.message}`);
      server.broadcast({ t: 'notice', kind: 'info', message: 'The PC could not restart. Try again, or restart it from the Start menu.' });
    });
  });
}

const QUALITY_KEYS = ['resolution', 'fps', 'bitrateKbps', 'codec', 'audio', 'audioQuality', 'contentHint', 'degradation', 'transport', 'keyframeSeconds', 'hardwareEncoding'];

function wireServer() {
  server.on('signin', ({ ip, device }) => {
    auth.s.signedInOnce = true; auth.save();
    if (config.get('security.notifyOnSignIn') && Notification.isSupported()) {
      new Notification({ title: `${config.get('appearance.appName')}: new sign-in`, body: `${device} signed in from ${ip}. Not you? Open the app and change your password.`, icon: path.join(ASSETS, 'icon.png') }).show();
    }
  });

  server.on('client-join', (c, info = {}) => {
    const drop = info.drop && info.drop.code ? ` Its previous connection dropped (code ${info.drop.code}).` : '';
    auth.record('connect', `${c.device} connected from ${c.ip}${c.tunnel ? ' (through the tunnel)' : ''}.${drop}`, c.ip);
    if (server.clients.size === 1) readClipboard().then(t => { lastClipboard = t; });
    setLatency(c.latency);
    updatePower();
    updateTray();
    refreshPower();
  });

  const WHY = { lost: 'connection lost', kicked: 'disconnected from here or replaced', 'signed out': 'signed out', replaced: 'reopened the page', left: 'closed the page' };
  server.on('client-leave', (c, why = 'left') => {
    setTimeout(updateWsIdle, 0);
    capSend('cap:leave', { id: c.id });
    pads.releaseClient(c.id);
    hostStats.delete(c.id);
    input.releaseAll();
    auth.record('leave', `${c.device} disconnected after ${duration(Date.now() - c.connectedAt)} (${WHY[why] || why}).`, c.ip);
    if (!server.clients.size) { resetLive(); pushCaptureConfig(); }
    if (![...server.clients.values()].some(x => x.transport)) cover.endSession(); else cover.update();
    updatePower();
    updateTray();
  });

  // The page's socket dropped: keep its stream going for a moment so it can resume.
  server.on('client-detach', (c, info) => {
    dbg('detach', c.id, info && info.code);
    pads.neutral(c.id); // its button-ups may never arrive
    if (c.transport === 'websocket') input.releaseAll(); // its key-ups may never arrive
  });
  server.on('client-resume', (c, info = {}) => {
    auth.record('network', `${c.device}'s connection dropped and came back after ${((info.away || 0) / 1000).toFixed(1)} s, without restarting the stream.`, c.ip);
    if (c.transport === 'websocket') {
      // Settings sent while it was away were lost: send them again, then a fresh keyframe.
      if (lastWsConfig) server.send(c.id, { t: 'wsconfig', ...lastWsConfig });
      if (lastAudioConfig) server.send(c.id, { t: 'audioconfig', ...lastAudioConfig });
      capSend('cap:keyframe');
    }
    setLatency(c.latency);
  });
  server.on('latency', c => {
    capSend('cap:latency', { id: c.id, latency: c.latency });
    setLatency(c.latency);
  });

  server.on('start', (c, m) => {
    dbg('start', c.id, m.transport, c.latency, m.reason || '');
    if (m.reason === 'stuck') auth.record('network', `${c.device}'s picture stopped updating, so its stream restarted by itself.`, c.ip);
    hostStats.delete(c.id);
    setLatency(c.latency);
    if (m.transport === 'websocket') {
      const codecs = Array.isArray(m.codecs) ? m.codecs.filter(x => ['H264', 'H265', 'VP9', 'AV1', 'VP8'].includes(x)) : [];
      capSend('cap:start-ws', { id: c.id, codecs, latency: c.latency });
      c.paused = false;
      updateWsIdle();
      if (lastAudioConfig) server.send(c.id, { t: 'audioconfig', ...lastAudioConfig });
    } else {
      capSend('cap:start-webrtc', { id: c.id, latency: c.latency });
    }
    updateAudio();
    cover.update();
    // Some helper processes (e.g. Chromium's audio service) only start once streaming does.
    setTimeout(updatePriority, 4000);
  });

  server.on('restart-pc', c => restartPc(c));
  server.on('restart-app', c => restartApp(c));
  server.on('fix', (c, action) => runFix(c, action));
  server.on('launch', (c, id) => launchApp(c, id));
  server.on('sleep-pc', (c, opts) => sleepPc(c, opts));

  // "Install now" from the stream page (the person connected is normally this PC's owner).
  server.on('update-install', c => {
    if (!updater || MAC) return; // a Mac gets new versions by hand, at the Mac
    const u = updater.status;
    if (!u.latest || !['available', 'downloading', 'ready'].includes(u.state)) return;
    auth.record('update', `${c.device} asked to install version ${u.latest} now.`, c.ip);
    if (u.state === 'ready') updater.installNow();
    else { installWhenReady = true; if (u.state === 'available') updater.download(); }
  });

  // The streaming device picks what this PC's monitor shows (for this session only).
  server.on('cover', (c, mode) => {
    if (!config.get('privacy.browserCanChange') || !cover.setOverride(mode)) return;
    server.broadcast({ t: 'cover', ...cover.publicState() });
    auth.record('privacy', `${c.device} set this PC's monitor to: ${COVER_LABELS[mode] || mode}.`, c.ip);
  });

  server.on('signal', (c, data) => capSend('cap:signal', { id: c.id, data }));
  server.on('input', (c, ev) => handleInput(c, ev));
  server.on('keyframe', () => capSend('cap:keyframe'));
  // A page paused its picture (hidden tab or nobody using it). WebRTC: stop that viewer's video;
  // WebSocket: when every viewer is paused, stop encoding altogether.
  server.on('pause', c => {
    if (c.transport === 'webrtc') capSend('cap:pause', { id: c.id, paused: !!c.paused });
    updateWsIdle();
  });
  // A page's picture stayed frozen even after its stream restarted: capture the screen afresh.
  let lastRecapture = 0;
  server.on('recapture', c => {
    if (Date.now() - lastRecapture < 10000) return;
    lastRecapture = Date.now();
    auth.record('network', `${c.device}'s picture stayed frozen, so the screen capture was restarted.`, c.ip);
    capSend('cap:reacquire');
  });
  server.on('stats', () => {});

  server.on('quality', (c, m) => {
    const changes = {};
    const src = m.changes && typeof m.changes === 'object' ? m.changes : {};
    for (const k of QUALITY_KEYS) {
      if (!(k in src)) continue;
      const v = checkValue(`stream.${k}`, src[k]);
      if (v !== undefined) changes[k] = v;
    }
    if (!Object.keys(changes).length) return;
    const codecChanged = changes.codec && changes.codec !== live.codec;
    live = { ...live, ...changes };
    if (m.save) {
      const toSave = {};
      for (const [k, v] of Object.entries(changes)) toSave[`stream.${k}`] = v;
      config.update(toSave);
    }
    pushCaptureConfig();
    server.broadcast({ t: 'live', stream: live });
    if (codecChanged) for (const x of server.clients.values()) if (x.transport === 'webrtc') server.send(x.id, { t: 'restart', message: 'Switching codec...' });
    sendToWindow('beam:status', status());
  });

  server.on('display', (c, id) => {
    if (!screen.getAllDisplays().some(d => String(d.id) === String(id))) return;
    live.display = String(id);
    capSend('cap:reacquire');
    server.broadcast({ t: 'live', stream: live, display: String(id) });
    cover.update();
  });

  server.on('clipboard', (c, text) => {
    if (!config.get('client.clipboardSync')) return;
    lastClipboard = text;
    writeClipboard(text);
  });
}

// ------------------------------------------------------------------ update notifications
// Everyone hears about new versions: a Windows notification once per version (saying what
// will happen in the chosen update mode), the Home page, the tray, and the stream page.
let installWhenReady = false;
const notifiedFile = () => path.join(app.getPath('userData'), 'update-notified.json');
function readNotified() { try { return JSON.parse(fs.readFileSync(notifiedFile(), 'utf8')) || {}; } catch { return {}; } }

function updatePublic() {
  const u = updater && !MAC ? updater.status : {}; // pages offer to install it, which a Mac can't
  return { state: u.state || 'disabled', latest: u.latest || null, current: VERSION, progress: u.progress || 0, mode: config.get('app.updates') };
}

function openUpdates() {
  showWindow();
  setTimeout(() => sendToWindow('beam:goto', { page: 'app', target: 'update-box' }), 400);
}

function openSeller() {
  showWindow();
  setTimeout(() => sendToWindow('beam:goto', { page: 'seller', target: 'requests' }), 400);
}

// A Windows notification, unless the app's window is in front (it shows there already).
function notifyPc(title, body, onClick) {
  if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) return;
  if (process.env.BEAM_NO_NOTIFY) { dbg('[notify]', title, '|', body); return; } // tests: nothing on screen
  try {
    const n = new Notification({ title, body: words(body), icon: path.join(ASSETS, 'icon.png') });
    if (onClick) n.on('click', onClick);
    n.show();
  } catch { /* notifications unavailable */ }
}

function onUpdateStatus(u) {
  updateTray();
  sendToWindow('beam:status', status());
  if (!MAC && ['available', 'downloading', 'ready', 'installing'].includes(u.state)) server.broadcast({ t: 'update', ...updatePublic() });
  if (installWhenReady && u.state === 'ready') { installWhenReady = false; updater.installNow(); return; }
  if (!u.latest || !['available', 'ready'].includes(u.state) || !Notification.isSupported()) return;
  const mode = config.get('app.updates');
  if (u.state === 'ready' && mode === 'auto') return; // it installs by itself; "Updated to ..." follows
  const seen = readNotified();
  if (seen[u.state] === u.latest) return;
  seen[u.state] = u.latest;
  try { fs.writeFileSync(notifiedFile(), JSON.stringify(seen)); } catch { /* ignore */ }
  const name = config.get('appearance.appName');
  const body = MAC ? 'Open the app to get it.'
    : u.state === 'ready' ? 'Downloaded. Restart the app to finish (App & updates).'
    : mode === 'auto' ? 'It downloads and installs by itself once nobody is connected.'
      : mode === 'download' ? "Downloading now. You'll be asked to restart when it's ready."
        : 'Open the app to download and install it.';
  const n = new Notification({ title: `${name}: version ${u.latest} ${u.state === 'ready' ? 'is ready' : 'is available'}`, body, icon: path.join(ASSETS, 'icon.png') });
  n.on('click', openUpdates);
  if (process.env.BEAM_NO_NOTIFY) { dbg('[notify]', n.title, '|', body); return; } // tests: nothing on screen
  n.show();
}

// The capture side follows the latency mode of whoever connected or changed it last.
function setLatency(mode) {
  if (!mode || !live || live.latency === mode) return;
  live.latency = mode;
  pushCaptureConfig();
}

// ------------------------------------------------------------------ Windows Firewall
// Other devices on the network can only connect if Windows Firewall lets this app accept
// connections on the kind of network the PC is on (Private / Public). Windows asks once;
// answering "Cancel" or only ticking one kind silently blocks phones on the Wi-Fi.
function runPowerShell(script) {
  return new Promise(resolve => {
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { windowsHide: true });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.on('error', () => resolve(null));
    p.on('exit', () => resolve(out.trim()));
    setTimeout(() => { try { p.kill(); } catch { /* ignore */ } resolve(null); }, 30000);
  });
}

const psQuote = s => `'${String(s).replace(/'/g, "''")}'`;

async function checkFirewall() {
  if (!WINDOWS) return firewall;
  if (config.get('server.bindAddress') === '127.0.0.1') { firewall = { state: 'ok', detail: 'Only this PC can connect, so the firewall doesn\'t matter.' }; return firewall; }
  const exe = process.execPath.toLowerCase();
  // Rules for this program, or for the web server's port; filters are read in bulk (fast).
  const out = await runPowerShell(`
    $exe = ${psQuote(exe)}
    $port = ${psQuote(String(config.get('server.port')))}
    $nets = @(Get-NetConnectionProfile | ForEach-Object { [string]$_.NetworkCategory })
    $byId = @{}
    Get-NetFirewallRule -Direction Inbound -Enabled True -ErrorAction SilentlyContinue | ForEach-Object { $byId[$_.InstanceID] = $_ }
    $rules = @()
    Get-NetFirewallApplicationFilter -All -ErrorAction SilentlyContinue | Where-Object { $_.Program -and ([Environment]::ExpandEnvironmentVariables($_.Program)).ToLower() -eq $exe } | ForEach-Object {
      $r = $byId[$_.InstanceID]; if ($r) { $rules += ([string]$r.Action + '|' + [string]$r.Profile) }
    }
    Get-NetFirewallPortFilter -All -ErrorAction SilentlyContinue | Where-Object { $_.Protocol -eq 'TCP' -and (@($_.LocalPort) -contains $port) } | ForEach-Object {
      $r = $byId[$_.InstanceID]; if ($r) { $rules += ([string]$r.Action + '|' + [string]$r.Profile) }
    }
    @{ nets = $nets; rules = $rules } | ConvertTo-Json -Compress`);
  let data = null;
  try { data = JSON.parse(out); } catch { firewall = { state: 'unknown' }; return firewall; }
  const nets = [...new Set([].concat(data.nets || []).filter(Boolean).map(n => (n === 'DomainAuthenticated' ? 'Domain' : n)))];
  const rules = [].concat(data.rules || []).map(r => { const [action, profile] = String(r).split('|'); return { action, profile } });
  const covers = (rule, net) => /Any/i.test(rule.profile) || new RegExp(net, 'i').test(rule.profile);
  const blocked = nets.filter(n => rules.some(r => /Block/i.test(r.action) && covers(r, n)) || !rules.some(r => /Allow/i.test(r.action) && covers(r, n)));
  firewall = blocked.length
    ? { state: 'blocked', nets: blocked, detail: `Windows Firewall stops other devices on your ${blocked.join('/').toLowerCase()} network from connecting to this PC.` }
    : { state: 'ok', nets, detail: 'Other devices on your network are allowed to connect.' };
  sendToWindow('beam:status', status());
  return firewall;
}

// Adds an allow rule for this app (the user approves the Windows administrator prompt).
function fixFirewall() {
  const exe = process.execPath;
  const inner = `
    $exe = ${psQuote(exe)}
    Get-NetFirewallRule -Direction Inbound -ErrorAction SilentlyContinue | Where-Object { $_.Action -eq 'Block' } | Where-Object {
      $f = $_ | Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue; $f -and $f.Program -and $f.Program.ToLower() -eq $exe.ToLower()
    } | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName ${psQuote(`${config.get('appearance.appName')} (stream page)`)} -Direction Inbound -Program $exe -Action Allow -Profile Any | Out-Null`;
  const enc = Buffer.from(inner, 'utf16le').toString('base64');
  const outer = `Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-EncodedCommand','${enc}'`;
  return runPowerShell(outer).then(() => checkFirewall());
}

function checkValue(p, v) {
  const { normalize, set } = require('./config');
  const raw = {};
  set(raw, p, v);
  const { cfg, problems } = normalize(raw);
  if (problems.length) return undefined;
  return p.split('.').reduce((o, k) => o[k], cfg);
}

// Electron 45 made the clipboard asynchronous; older versions return the text directly.
async function readClipboard() {
  try { const r = clipboard.readText(); const t = typeof r === 'string' ? r : await r; return typeof t === 'string' ? t : ''; } catch { return ''; }
}
function writeClipboard(text) {
  try { Promise.resolve(clipboard.writeText(String(text))).catch(() => {}); } catch { /* ignore */ }
}

let clipBusy = false;
async function pollClipboard() {
  if (clipBusy) return;
  clipBusy = true;
  try {
    const t = await readClipboard();
    if (t && t !== lastClipboard) {
      lastClipboard = t;
      server.broadcast({ t: 'clipboard', text: t.slice(0, 100000) });
    }
  } finally { clipBusy = false; }
}

function tick() {
  if (server.clients.size && config.get('client.clipboardSync')) pollClipboard();
  if (win && !win.isDestroyed() && win.isVisible()) sendToWindow('beam:status', status());
}

// WebSocket mode only: lower the bitrate when frames have to be skipped, raise it back
// slowly when the connection keeps up. (WebRTC does this by itself.)
function adaptBitrate() {
  const ws = [...server.clients.values()].filter(c => c.transport === 'websocket');
  if (!ws.length) return;
  let dropped = 0;
  for (const c of ws) { dropped += c.dropped - (c.lastDropped || 0); c.lastDropped = c.dropped; }
  const before = wsScale;
  if (dropped > 3) { wsScale = Math.max(0.15, wsScale * 0.7); cleanRuns = 0; } else if (++cleanRuns >= 3 && wsScale < 1) { wsScale = Math.min(1, wsScale * 1.15); cleanRuns = 0; }
  if (wsScale !== before) capSend('cap:bitrate-scale', { scale: wsScale });
}

// CPU used by all of the app's processes (shown in Diagnostics; logged with BEAM_DEBUG).
let cpuNow = null;
function sampleCpu() {
  try {
    const m = app.getAppMetrics();
    const capPid = capWin && !capWin.isDestroyed() ? capWin.webContents.getOSProcessId() : -1;
    const by = {};
    let total = 0;
    for (const p of m) {
      const name = p.pid === capPid ? 'capture' : p.type;
      by[name] = Math.round(((by[name] || 0) + p.cpu.percentCPUUsage) * 10) / 10;
      total += p.cpu.percentCPUUsage;
    }
    cpuNow = { total: Math.round(total * 10) / 10, by };
    if (server && server.clients.size) dbg('cpu', JSON.stringify(cpuNow));
  } catch { /* ignore */ }
}

function updatePower() {
  const want = server.clients.size > 0 && config.get('app.keepAwake');
  if (want && powerId === null) powerId = powerSaveBlocker.start('prevent-display-sleep');
  if (!want && powerId !== null) { powerSaveBlocker.stop(powerId); powerId = null; }
  updatePriority();
}

// While someone is connected, the processes that capture, encode and send the stream
// (and the sound helper) run "above normal", so a heavy game can't starve the stream.
let boosted = false;
function updatePriority() {
  const want = !!server && server.clients.size > 0 && config.get('app.streamPriority') === 'high';
  const level = want ? os.constants.priority.PRIORITY_ABOVE_NORMAL : os.constants.priority.PRIORITY_NORMAL;
  if (want === boosted && !want) return;
  boosted = want;
  const pids = new Set([process.pid]);
  const gpuPids = [process.pid]; // screen capture runs in this process; encoding in the GPU process
  try {
    for (const m of app.getAppMetrics()) {
      if (m.type === 'GPU' || m.type === 'Utility') pids.add(m.pid);
      if (m.type === 'GPU') gpuPids.push(m.pid);
    }
    if (capWin && !capWin.isDestroyed()) pids.add(capWin.webContents.getOSProcessId());
    if (sysAudio && sysAudio.proc && sysAudio.proc.pid) pids.add(sysAudio.proc.pid);
  } catch { /* ignore */ }
  for (const pid of pids) { try { os.setPriority(pid, level); } catch { /* ignore */ } }
  // No power/timer throttling, and priority on the graphics card, while someone watches.
  const r = boost.apply({ pids: [...pids], gpuPids }, want);
  dbg('boost', want ? 'on' : 'off', JSON.stringify(r));
}

function duration(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'less than a minute';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

// ------------------------------------------------------------------ settings changes
function onConfigChanged(changed, fromFile) {
  if (changed.some(p => p.startsWith('server.'))) startServer();
  if (changed.includes('app.streaming')) applyStreaming();
  if (changed.includes('security.allowControllers') || changed.includes('security.allowControl')) {
    if (!config.get('security.allowControllers') || !config.get('security.allowControl')) for (const c of server.clients.values()) pads.releaseClient(c.id);
    server.broadcast({ t: 'controllers', ...controllersInfo() });
  }
  if (changed.some(p => p.startsWith('privacy.') || p === 'appearance.appName')) {
    cover.update();
    server.broadcast({ t: 'cover', ...cover.publicState() });
  }
  if (changed.some(p => p.startsWith('stream.'))) {
    if (!server.clients.size) resetLive();
    else for (const p of changed) if (p.startsWith('stream.')) live[p.slice(7)] = config.get(p);
    pushCaptureConfig();
    server.broadcast({ t: 'live', stream: live });
  }
  if (changed.includes('network.iceServers')) pushCaptureConfig();
  if (changed.includes('security.blockWinKey')) input.setOptions({ blockWinKey: config.get('security.blockWinKey') });
  if (changed.includes('app.startWithWindows')) applyLoginItem();
  if (changed.includes('security.allowRestart') || changed.includes('security.allowControl')) for (const c of server.clients.values()) server.send(c.id, { t: 'power', restart: restartInfo(c) });
  if (changed.includes('app.keepAwake') || changed.includes('app.streamPriority')) updatePower();
  if (changed.some(p => p.startsWith('client.') || p.startsWith('appearance.') || p === 'presets' || p === 'launchApps' || p === 'security.allowControl')) {
    for (const c of server.clients.values()) server.send(c.id, { t: 'config', ...welcomeFor(c) });
  }
  if (changed.includes('appearance.theme') || changed.includes('appearance.accent')) applyTitleBar();
  sendToWindow('beam:state', state());
  if (fromFile) {
    sendToWindow('beam:toast', config.problems.length
      ? { kind: 'error', text: config.problems[0] }
      : { kind: 'ok', text: 'Settings reloaded from config.json.' });
  }
}

function applyLoginItem() {
  const open = config.get('app.startWithWindows');
  try {
    if (!app.isPackaged) console.log('[login item] dry run: start at sign-in', open ? 'on' : 'off');
    else if (MAC) app.setLoginItemSettings({ openAtLogin: open });
    else app.setLoginItemSettings({ openAtLogin: open, args: ['--hidden'] });
  } catch (e) { console.error('login item', e); }
}

// ------------------------------------------------------------------ tunnel
function startTunnel() {
  if (!license.activated) {
    sendToWindow('beam:toast', { kind: 'error', text: 'Activate this copy first. Remote access stays off until it is.' });
    return;
  }
  if (!auth.passwordSet) {
    sendToWindow('beam:toast', { kind: 'error', text: 'Choose a password first. Remote access stays off until the PC is protected.' });
    return;
  }
  const provider = config.get('network.tunnel');
  const opts = { provider, port: config.get('server.port'), command: config.get('network.tunnelCommand') };
  if (provider === 'cloudflare-domain') {
    const cf = auth.getSecret('cloudflare') || {};
    opts.hostname = cf.hostname || config.get('network.domain');
    if (cf.token) opts.token = cf.token;
    else if (cf.id && cf.credFile && fs.existsSync(cf.credFile)) {
      // Rewritten every start, so a changed port is picked up.
      opts.configFile = cloudflare.writeConfig({ dir: cfDir(), id: cf.id, credFile: cf.credFile, hostname: opts.hostname, port: opts.port });
    }
  }
  tunnel.start(opts);
}

const cfDir = () => path.join(app.getPath('userData'), 'cloudflare');

function domainState() {
  const cf = auth.getSecret('cloudflare');
  return { hostname: (cf && cf.hostname) || config.get('network.domain'), mode: cf ? (cf.token ? 'token' : cf.id ? 'named' : 'none') : 'none', tunnelId: cf ? (cf.id || cf.tunnelId || '') : '' };
}

let domainBusy = false;
async function setupDomain({ hostname, overwrite = false, forceLogin = false }) {
  const host = cloudflare.cleanHostname(hostname);
  if (!host) return { ok: false, error: 'That doesn\'t look like a web address. Use something like pc.yourdomain.com.' };
  if (!auth.passwordSet) return { ok: false, error: 'Choose a password first.' };
  if (domainBusy) return { ok: false, error: 'Setup is already running.' };
  domainBusy = true;
  const step = s => sendToWindow('beam:domain', s);
  try {
    tunnel.stop();
    step({ step: 'tool', message: 'Getting Cloudflare\'s tunnel tool ready…' });
    const bin = await tunnel.ensureCloudflared();
    tunnel.set({ state: 'stopped', message: '', progress: 0 });
    const r = await cloudflare.setupDomain({ bin, hostname: host, dir: cfDir(), overwrite, forceLogin, onStep: step });
    if (!r.ok) { step({ step: 'ask', message: r.message, needOverwrite: r.needOverwrite }); return r; }
    auth.setSecret('cloudflare', { hostname: host, id: r.id, name: r.name, credFile: r.credFile });
    config.update({ 'network.domain': host, 'network.tunnel': 'cloudflare-domain' });
    step({ step: 'done', message: `Done. ${host} now points to this PC.` });
    startTunnel();
    return { ok: true, hostname: host };
  } catch (e) {
    step({ step: 'error', message: e.message });
    return { ok: false, error: e.message };
  } finally {
    domainBusy = false;
    sendToWindow('beam:state', state());
  }
}

// ------------------------------------------------------------------ addresses
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const [x, y] = a.address.split('.').map(Number);
      const tailscale = /tailscale/i.test(name) || (x === 100 && y >= 64 && y <= 127);
      if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|docker/i.test(name) && !tailscale) continue;
      out.push({ name, address: a.address, tailscale });
    }
  }
  return out;
}

function urls() {
  const port = config.get('server.port');
  const list = [{ kind: 'local', label: 'This PC', url: `http://localhost:${port}` }];
  if (config.get('server.bindAddress') !== '127.0.0.1') {
    for (const a of lanAddresses()) {
      list.push({ kind: a.tailscale ? 'tailscale' : 'lan', label: a.tailscale ? 'Tailscale' : `Home network (${a.name})`, url: `http://${a.address}:${port}` });
      if (server.status.https) list.push({ kind: a.tailscale ? 'tailscale' : 'lan', label: `${a.tailscale ? 'Tailscale' : 'Home network'} (HTTPS)`, url: `https://${a.address}:${config.get('server.httpsPort')}` });
    }
  }
  if (tunnel && tunnel.status.url) list.push({ kind: 'remote', label: config.get('network.tunnel') === 'cloudflare-domain' ? 'Anywhere (your domain)' : 'Anywhere (tunnel)', url: tunnel.status.url });
  const pub = config.get('network.publicUrl');
  if (pub) list.push({ kind: 'remote', label: 'Anywhere (your address)', url: pub });
  return list;
}

// ------------------------------------------------------------------ dashboard
function status() {
  return {
    server: server ? server.status : {},
    tunnel: tunnel ? tunnel.status : { state: 'stopped' },
    urls: server ? urls() : [],
    clients: server ? [...server.clients.values()].map(c => ({
      id: c.id, device: c.device, ip: c.ip, tunnel: c.tunnel, connectedAt: c.connectedAt, transport: c.transport,
      stats: c.stats, host: hostStats.get(c.id) || null, dropped: c.dropped,
      detached: !!c.detachedAt, latency: c.latency, resumes: c.resumes || 0,
    })) : [],
    live,
    wsScale,
    input: input.available(),
    audio: sysAudio ? sysAudio.status : { state: 'off' },
    cpu: cpuNow,
    update: updater ? updater.status : { state: 'disabled' },
    controllers: pads ? { ...pads.status(), pads: pads.status().pads.map(p => ({ ...p, device: (server.clients.get(p.clientId) || {}).device || '' })) } : { driver: 'unknown', pads: [] },
    firewall,
  };
}

function state() {
  return {
    version: VERSION,
    config: config.get(),
    schema: SCHEMA,
    problems: config.problems,
    displays: displayList(),
    auth: { passwordSet: auth.passwordSet, totpEnabled: auth.totpEnabled, signedInOnce: !!auth.s.signedInOnce, sessions: auth.s.sessions.map(s => ({ id: s.id, device: s.device, ip: s.ip, created: s.created, expires: s.expires })) },
    userDir: app.getPath('userData'),
    domain: domainState(),
    defaults: DEFAULTS,
    customCss: readCustomCss(),
    capInfo,
    inputError: input.available() ? null : input.loadError(),
    packaged: app.isPackaged,
    mac: MAC ? macPermissions() : null,
    coverSupported: cover ? cover.supported : false,
    license: license ? license.public() : { kind: 'none', activated: false, canSell: false },
    power: powerSettings(),
  };
}

function readCustomCss() {
  try { return fs.readFileSync(path.join(app.getPath('userData'), 'custom.css'), 'utf8').slice(0, 200000); } catch { return ''; }
}

function sendToWindow(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }

function themeColors() {
  const t = config.get('appearance.theme');
  const dark = t === 'dark' || (t === 'system' && nativeTheme.shouldUseDarkColors);
  return dark ? { bg: '#0b0c0e', fg: '#e7e8ea' } : { bg: '#efeff1', fg: '#17181b' };
}
function applyTitleBar() {
  if (!win || win.isDestroyed()) return;
  const c = themeColors();
  try { win.setTitleBarOverlay({ color: '#00000000', symbolColor: c.fg, height: 40 }); } catch { /* ignore */ }
  win.setBackgroundColor(c.bg);
}

function showWindow() {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  const c = themeColors();
  win = new BrowserWindow({
    width: 1220, height: 820, minWidth: 900, minHeight: 600, show: false,
    title: config.get('appearance.appName'), icon: path.join(ASSETS, 'icon.png'), backgroundColor: c.bg,
    ...(MAC ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 13 } } : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: c.fg, height: 40 } }),
    // BEAM_SHOT_OFFSCREEN renders the dashboard off-screen (screenshots without a window popping up).
    webPreferences: { preload: path.join(__dirname, 'preload-app.js'), contextIsolation: true, sandbox: true, offscreen: !!process.env.BEAM_SHOT_OFFSCREEN, additionalArguments: MAC ? ['--beam-mac'] : [] },
  });
  win.loadFile(path.join(APP_DIR, 'src', 'app', 'index.html'));
  win.once('ready-to-show', async () => {
    if (!process.env.BEAM_SHOT_OFFSCREEN) win.show();
    // Developer aids: BEAM_DEV_SCRIPT runs a script in the dashboard, BEAM_SHOT_DIR saves pictures of it.
    if (process.env.BEAM_DEV_SCRIPT) {
      await new Promise(r => setTimeout(r, 1500));
      try { console.log('[dev-script]', JSON.stringify(await win.webContents.executeJavaScript(fs.readFileSync(process.env.BEAM_DEV_SCRIPT, 'utf8')))); } catch (e) { console.log('[dev-script] error', e.message); }
    }
    if (process.env.BEAM_SHOT_DIR) screenshotPages(process.env.BEAM_SHOT_DIR);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); openExternal(url); } });
  win.on('close', e => {
    if (quitting || !config.get('app.closeToTray')) return;
    e.preventDefault();
    win.hide();
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true;
      const where = MAC ? 'Still running in the menu bar, so you can connect any time. Click its icon there to quit.' : 'Still running in the tray, so you can connect any time. Right-click the tray icon to quit.';
      new Notification({ title: config.get('appearance.appName'), body: where, icon: path.join(ASSETS, 'icon.png') }).show();
    }
  });
  win.on('closed', () => { win = null; if (!config.get('app.closeToTray') && !quitting) quit(); });
}

function openExternal(url) {
  if (process.env.BEAM_NO_BROWSER) { console.log('[open]', url); return; }
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

// Developer aid: BEAM_SHOT_DIR=<folder> saves a picture of every dashboard page.
async function screenshotPages(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(Number(process.env.BEAM_SHOT_DELAY) || 1500);
  const shot = async name => fs.writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  if (!auth.passwordSet) { await shot('wizard'); return; }
  // An entry like "security#embed-box" also scrolls that element into view.
  for (const entry of (process.env.BEAM_SHOT_PAGES || 'home,remote,quality,security,browser,appearance,app,guide').split(',')) {
    // "search:words" types into the search box; "open:words" also opens the best match.
    if (/^(search|open):/.test(entry)) {
      const [kind, words] = [entry.slice(0, entry.indexOf(':')), entry.slice(entry.indexOf(':') + 1)];
      await win.webContents.executeJavaScript(`(() => { const b = document.getElementById('search'); b.focus(); b.value = ${JSON.stringify(words)}; b.dispatchEvent(new Event('input')); ${kind === 'open' ? "b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));" : ''} })()`);
      await wait(kind === 'open' ? 650 : 500);
      await shot(`${kind}-${words.replace(/\W+/g, '-')}`);
      continue;
    }
    const [id, sel] = entry.split('#');
    await win.webContents.executeJavaScript(`document.querySelector('[data-page="${id}"]').click()`);
    await wait(700);
    if (sel) { await win.webContents.executeJavaScript(`(document.getElementById(${JSON.stringify(sel)}) || document.querySelector(${JSON.stringify(sel)})).scrollIntoView({ block: 'center' })`); await wait(300); }
    await shot(sel ? `${id}-${sel}` : id);
  }
  console.log('[shots] saved to', dir);
}

function trayImage() {
  const img = nativeImage.createFromPath(path.join(ASSETS, 'icon.png'));
  if (img.isEmpty()) return img;
  const at = size => img.resize({ width: size, height: size, quality: 'best' });
  if (!MAC) return at(16);
  // The menu bar has room for 18 points; sharp screens get a second picture with twice the detail.
  const both = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) both.addRepresentation({ scaleFactor, width: 18 * scaleFactor, height: 18 * scaleFactor, dataURL: at(18 * scaleFactor).toDataURL() });
  return both;
}

function createTray() {
  tray = new Tray(trayImage());
  if (!MAC) tray.on('click', showWindow); // on a Mac a click opens the icon's menu
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const n = server ? server.clients.size : 0;
  const t = tunnel ? tunnel.status : { state: 'stopped' };
  const name = config.get('appearance.appName');
  const line = n ? `Streaming to ${n} device${n > 1 ? 's' : ''}` : auth.passwordSet ? 'Ready' : 'Not set up yet';
  tray.setToolTip(`${name}: ${line}${t.state === 'online' ? ' · remote access on' : ''}`);
  const streamingOn = config.get('app.streaming') !== false;
  const items = [
    { label: `${name}: ${streamingOn ? line : 'Streaming is off'}`, enabled: false },
    { label: streamingOn ? 'Turn off streaming' : 'Turn on streaming', click: () => config.update({ 'app.streaming': !streamingOn }) },
    { type: 'separator' },
    { label: 'Open', click: showWindow },
    { label: 'Open stream page in browser', click: () => openExternal(`http://localhost:${config.get('server.port')}`) },
  ];
  if (t.url) items.push({ label: 'Copy remote link', click: () => writeClipboard(t.url) });
  if (config.get('network.tunnel') !== 'none') {
    items.push(t.state === 'stopped' || t.state === 'error'
      ? { label: 'Turn on remote access', click: startTunnel }
      : { label: 'Turn off remote access', click: () => tunnel.stop() });
  }
  if (n) items.push({ label: 'Disconnect all devices', click: () => server.kickAll('The PC owner ended the session.') });
  const u = updater ? updater.status : {};
  if (u.state === 'ready') items.push({ type: 'separator' }, { label: `Restart to update to ${u.latest}`, click: () => updater.installNow() });
  else if (u.latest && (u.state === 'available' || u.state === 'downloading')) items.push({ type: 'separator' }, { label: `Update ${u.latest} available…`, click: () => openUpdates() });
  items.push({ type: 'separator' }, { label: 'Quit', click: quit });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

function quit() {
  quitting = true;
  try { sysAudio && sysAudio.stop(); } catch { /* ignore */ }
  try { tunnel && tunnel.stop(true); } catch { /* ignore */ }
  try { input.releaseAll(); } catch { /* ignore */ }
  app.quit();
}

app.on('before-quit', () => {
  quitting = true;
  try { pads && pads.stop(); } catch { /* ignore */ }
  try { sysAudio && sysAudio.stop(); } catch { /* ignore */ }
  try { tunnel && tunnel.stop(true); } catch { /* ignore */ }
});
app.on('window-all-closed', () => { /* keep running in the tray */ });

// ------------------------------------------------------------------ dashboard API
const fromApp = e => win && e.sender === win.webContents;
function handle(ch, fn) {
  ipcMain.handle(ch, async (e, ...args) => {
    if (!fromApp(e)) throw new Error('not allowed');
    return fn(...args);
  });
}

handle('beam:getState', () => ({ ...state(), status: status(), log: auth.log.slice(0, 100) }));
handle('beam:updateConfig', changes => ({ changed: config.update(changes) }));
// Browser controls, Apps for buttons: pick a program or shortcut (the Start menu's are a good start).
handle('beam:launchPick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose an app the stream page\'s buttons may open',
    defaultPath: MAC ? '/Applications' : path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    properties: ['openFile'],
    filters: [MAC ? { name: 'Apps', extensions: ['app'] } : { name: 'Apps and shortcuts', extensions: ['exe', 'lnk', 'url', 'bat', 'cmd'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return null;
  const file = r.filePaths[0];
  return { path: file, name: path.basename(file).replace(/\.(exe|lnk|url|bat|cmd|app)$/i, '') };
});
handle('beam:resetConfig', () => { config.reset(); return true; });
handle('beam:setPassword', pw => {
  try { auth.setPassword(pw); server.kickAll('The password was changed. Sign in again.'); sendToWindow('beam:state', state()); updateTray(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
handle('beam:totpStart', async () => {
  const t = auth.startTotp(config.get('appearance.appName'));
  return { ...t, qr: await QRCode.toDataURL(t.uri, { margin: 1, width: 220 }) };
});
handle('beam:totpConfirm', code => { const ok = auth.confirmTotp(code); sendToWindow('beam:state', state()); return ok; });
handle('beam:totpDisable', () => { auth.disableTotp(); sendToWindow('beam:state', state()); return true; });
handle('beam:signOutAll', () => { auth.signOutAll(); server.kickAll('You were signed out from the PC.'); sendToWindow('beam:state', state()); return true; });
handle('beam:kick', id => { server.kick(id, 'The PC owner disconnected you.'); return true; });
handle('beam:tunnelStart', () => { startTunnel(); return true; });
handle('beam:setStreaming', on => { config.update({ 'app.streaming': !!on }); return config.get('app.streaming'); });
handle('beam:macPermission', which => openMacPermission(String(which)));
handle('beam:powerSettings', () => refreshPower());
handle('beam:powerSet', (what, value) => setPowerSetting(String(what), !!value));
handle('beam:powerSetup', () => powerSetup());
handle('beam:openAutoSignIn', () => openAutoSignIn());
handle('beam:tunnelStop', () => { tunnel.stop(); return true; });
handle('beam:tunnelLog', () => tunnel.lines.slice(-60));
handle('beam:domainSetup', opts => setupDomain(opts || {}));
handle('beam:domainToken', ({ token, hostname } = {}) => {
  const host = cloudflare.cleanHostname(hostname);
  if (!host) return { ok: false, error: 'Enter the address you set up in Cloudflare, e.g. pc.yourdomain.com.' };
  const t = cloudflare.parseToken(token);
  if (!t) return { ok: false, error: 'No tunnel token found. Paste Cloudflare\'s install command, or just the long code in it that starts with "ey".' };
  auth.setSecret('cloudflare', { hostname: host, token: t.token, tunnelId: t.tunnelId });
  config.update({ 'network.domain': host, 'network.tunnel': 'cloudflare-domain' });
  startTunnel();
  sendToWindow('beam:state', state());
  return { ok: true };
});
handle('beam:domainForget', () => {
  tunnel.stop();
  auth.setSecret('cloudflare', null);
  config.update({ 'network.tunnel': 'cloudflare' });
  sendToWindow('beam:state', state());
  return true;
});
handle('beam:qr', text => QRCode.toDataURL(String(text).slice(0, 500), { margin: 1, width: 240, color: { dark: '#0b0d13', light: '#ffffff' } }));
handle('beam:openExternal', url => { openExternal(url); return true; });
handle('beam:copy', text => { writeClipboard(text); return true; });
handle('beam:capLog', () => capLog.slice(-120));
handle('beam:openPath', which => {
  const dir = app.getPath('userData');
  const map = { folder: dir, config: path.join(dir, 'config.json'), css: path.join(dir, 'custom.css'), log: path.join(dir, 'security-log.txt') };
  const p = map[which];
  if (!p) return false;
  if (!fs.existsSync(p) && which === 'log') fs.writeFileSync(p, '');
  if (which === 'folder') shell.openPath(p); else shell.openPath(p).then(err => { if (err) shell.showItemInFolder(p); });
  return true;
});
handle('beam:exportConfig', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Export settings', defaultPath: 'beam-remote-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, JSON.stringify(config.get(), null, 2));
  return true;
});
handle('beam:importConfig', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import settings', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  try {
    const raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    const { normalize } = require('./config');
    const { cfg, problems } = normalize(raw);
    config.cfg = cfg; config.save(); config.emit(Object.keys(SCHEMA).concat('presets'));
    return { ok: true, problems };
  } catch (e) { return { ok: false, error: e.message }; }
});
handle('beam:restartAdmin', () => {
  const args = app.isPackaged ? [] : [APP_DIR];
  if (dataArg) args.push(dataArg);
  const list = args.map(a => `'${a.replace(/'/g, "''")}'`).join(',');
  const cmd = `Start-Process -FilePath '${process.execPath.replace(/'/g, "''")}' ${list ? `-ArgumentList ${list}` : ''} -Verb RunAs`;
  app.releaseSingleInstanceLock();
  const p = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', cmd], { windowsHide: true, detached: true, stdio: 'ignore' });
  p.on('exit', code => { if (code === 0) quit(); else app.requestSingleInstanceLock(); });
  return true;
});
handle('beam:testInBrowser', () => { openExternal(`http://localhost:${config.get('server.port')}`); return true; });
// Opens a page on 127.0.0.1 that frames the given address (a different site from "localhost"),
// so embedding can be tried exactly like another website would do it.
handle('beam:embedTest', url => {
  const port = config.get('server.port');
  const src = /^https?:\/\//i.test(String(url || '')) ? String(url) : `http://localhost:${port}/`;
  openExternal(`http://127.0.0.1:${port}/embed-test?src=${encodeURIComponent(src)}`);
  return true;
});
handle('beam:updateCheck', () => updater.check(true));
handle('beam:updateDownload', () => { updater.download(); return true; });
handle('beam:updateInstall', () => updater.installNow());
handle('beam:firewallCheck', () => checkFirewall());
// Privacy screen: pick a picture (copied into the settings folder), remove it, or preview a cover.
handle('beam:coverPicture', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a picture for the privacy screen', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  if (fs.statSync(src).size > 40 * 1048576) return { error: 'That picture is over 40 MB. Choose a smaller one.' };
  const dir = app.getPath('userData');
  for (const f of fs.readdirSync(dir)) if (/^cover-picture\./i.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* in use */ } }
  const name = `cover-picture${path.extname(src).toLowerCase()}`;
  fs.copyFileSync(src, path.join(dir, name));
  config.update({ 'privacy.picture': name });
  return { name };
});
handle('beam:coverClearPicture', () => {
  const file = cover.pictureFile();
  if (file && path.dirname(file) === app.getPath('userData')) { try { fs.unlinkSync(file); } catch { /* ignore */ } }
  config.update({ 'privacy.picture': '' });
  return true;
});
// Appearance: the sign-in page's wallpaper and logo, copied into the settings folder under a new name each time.
const LOGIN_PICS = {
  wallpaper: { re: /^login-wallpaper-[a-f0-9]{8}\.(png|jpe?g|webp|gif)$/, key: 'appearance.wallpaper', prefix: 'login-wallpaper-', maxMb: 15, thumb: 480, title: 'Choose a wallpaper for the sign-in page' },
  logo: { re: /^login-logo-[a-f0-9]{8}\.(png|jpe?g|webp|gif)$/, key: 'appearance.logoFile', prefix: 'login-logo-', maxMb: 4, thumb: 160, title: 'Choose a logo for the sign-in page' },
};
function loginPicThumb(kind) {
  const k = LOGIN_PICS[kind]; if (!k) return '';
  const name = config.get(k.key);
  if (!k.re.test(name || '')) return '';
  try { const img = nativeImage.createFromPath(path.join(app.getPath('userData'), name)); return img.isEmpty() ? '' : img.resize({ width: Math.min(k.thumb, img.getSize().width) }).toDataURL(); } catch { return ''; }
}
function isPicture(file) {
  const b = Buffer.alloc(12);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, b, 0, 12, 0); } finally { fs.closeSync(fd); }
  return (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') || (b[0] === 0xff && b[1] === 0xd8) ||
    b.toString('latin1', 0, 4) === 'GIF8' || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP');
}
// Copies a picture in (used by the dialog below; separate so tests can call it).
function saveLoginPic(kind, src) {
  const k = LOGIN_PICS[kind]; if (!k) return { error: 'Unknown picture.' };
  const ext = path.extname(src).toLowerCase().replace('.jpeg', '.jpg');
  if (!['.jpg', '.png', '.webp', '.gif'].includes(ext)) return { error: 'Choose a JPG, PNG, WebP or GIF picture.' };
  if (fs.statSync(src).size > k.maxMb * 1048576) return { error: `That picture is over ${k.maxMb} MB. Choose a smaller one so the sign-in page loads quickly.` };
  if (!isPicture(src)) return { error: 'That file isn\'t a picture this page can show.' };
  const dir = app.getPath('userData');
  const name = `${k.prefix}${crypto.randomBytes(4).toString('hex')}${ext}`;
  fs.copyFileSync(src, path.join(dir, name));
  for (const f of fs.readdirSync(dir)) if (k.re.test(f) && f !== name) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* in use */ } }
  config.update(kind === 'wallpaper' ? { [k.key]: name, 'appearance.background': 'image' } : { [k.key]: name, 'appearance.logo': 'custom' });
  return { name, thumb: loginPicThumb(kind) };
}
handle('beam:loginPicPick', async kind => {
  const k = LOGIN_PICS[kind]; if (!k) return null;
  const r = await dialog.showOpenDialog(win, { title: k.title, properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return saveLoginPic(kind, r.filePaths[0]);
});
handle('beam:loginPicRemove', kind => {
  const k = LOGIN_PICS[kind]; if (!k) return false;
  const dir = app.getPath('userData');
  for (const f of fs.readdirSync(dir)) if (k.re.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* ignore */ } }
  const ch = { [k.key]: '' };
  if (kind === 'wallpaper' && config.get('appearance.background') === 'image') ch['appearance.background'] = 'solid';
  if (kind === 'logo' && config.get('appearance.logo') === 'custom') ch['appearance.logo'] = 'app';
  config.update(ch);
  return true;
});
handle('beam:loginPicThumb', kind => loginPicThumb(kind));
if (process.env.BEAM_TEST_LOGINPIC) app.whenReady().then(() => setTimeout(() => {
  // Test copies only: BEAM_TEST_LOGINPIC="wallpaper=C:\a.jpg;logo=C:\b.png" runs the same copy step as the dialog.
  for (const part of process.env.BEAM_TEST_LOGINPIC.split(';')) { const [kind, file] = part.split('='); if (kind && file) console.log('[loginpic]', kind, JSON.stringify(saveLoginPic(kind, file)).slice(0, 120)); }
}, 1500));
handle('beam:coverTest', mode => cover.tryMode(mode || config.get('privacy.screen')));
// Controller driver (ViGEmBus): download, check the signature, run its installer as admin.
handle('beam:padDriverInstall', async () => {
  try {
    await installPadDriver({ download, onStep: text => sendToWindow('beam:toast', { kind: '', text }) });
  } catch (e) {
    pads.recheck();
    return { ok: false, error: e.message };
  }
  pads.recheck();
  for (let i = 0; i < 20 && pads.driver !== 'ready'; i++) await new Promise(r => setTimeout(r, 250));
  return { ok: pads.driver === 'ready', driver: pads.driver };
});
handle('beam:padRecheck', () => { pads.recheck(); return true; });
// Paid copies: activate this copy, make and cancel codes, and (owner's PC) run the activation server.
handle('beam:licenseActivate', async code => {
  const r = await license.activate(code);
  if (r.ok) {
    auth.record('license', `This copy was activated as a ${r.kind === 'seller' ? 'seller copy' : 'normal copy'}.`);
    sendToWindow('beam:state', state());
  }
  return r;
});
handle('beam:sellerCodes', (action, extra) => license.seller(String(action || 'info'), extra || {}));
handle('beam:licenseRequest', opts => license.requestAccess(opts || {}));
handle('beam:licenseCheckRequest', async () => { await license.checkRequest(); return license.public(); });
handle('beam:licenseCancelRequest', () => license.cancelRequest());
handle('beam:hubOverview', () => (license.hub ? license.hub.overview() : null));
handle('beam:hubSeller', (sid, changes) => (license.hub ? license.hub.setSeller(String(sid), changes || {}) : false));
handle('beam:hubSettings', changes => (license.hub ? license.hub.setSettings(changes || {}) : null));
handle('beam:hubCopy', (pc, changes) => (license.hub ? license.hub.setCopy(String(pc), changes || {}) : false));
handle('beam:hubPending', (pc, allow) => (license.hub ? (allow ? license.hub.allowPending(String(pc)) : license.hub.dismissPending(String(pc))) : false));
handle('beam:firewallFix', () => fixFirewall());
handle('beam:quit', () => { quit(); return true; });
