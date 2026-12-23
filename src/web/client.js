// Beam Remote browser client: sign-in, the stream (WebRTC or WebSocket + WebCodecs),
// keyboard / mouse / touch control, the toolbar, the stats overlay and the settings drawer.
'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const r5 = v => Math.round(v * 100000) / 100000;
  const epoch = () => performance.timeOrigin + performance.now();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent); // the device watching
  const macHost = typeof BeamMac === 'object'; // the computer being streamed (server.js adds mac.js then)
  if (macHost) BeamMac.watch();

  const ICONS = {
    gauge: '<path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    command: '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/>',
    mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    volume: '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
    rec: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
    pause: '<rect x="6.5" y="5" width="3.5" height="14" rx="1"/><rect x="14" y="5" width="3.5" height="14" rx="1"/>',
    mute: '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>',
    expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    shrink: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><path d="M12 2v10"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    restart: '<path d="M3 12a9 9 0 1 0 2.64-6.36L3 8"/><path d="M3 3v5h5"/>',
    pin: '<path d="M12 17v5"/><path d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2v.8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    gamepad: '<path d="M6 12h4M8 10v4"/><path d="M15 13h.01M18 11h.01"/><path d="M17.3 6H6.7a4 4 0 0 0-4 3.6l-.9 7.1a2.5 2.5 0 0 0 4.6 1.6L7.5 17h9l1.1 1.3a2.5 2.5 0 0 0 4.6-1.6l-.9-7.1a4 4 0 0 0-4-3.6z"/>',
    eyeoff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A9.6 9.6 0 0 1 12 5c5 0 9 4.6 10 7-.5 1.2-1.4 2.6-2.7 3.9M6.5 6.5C4.3 7.9 2.7 10 2 12c1 2.4 5 7 10 7 1.6 0 3.1-.4 4.4-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    // For the toolbar editor and custom buttons (Settings, Toolbar).
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    heart: '<path d="M12 20s-7-4.4-9.2-8.7C1.3 8.2 3 4.5 6.6 4.5c2.1 0 3.4 1.2 5.4 3.2 2-2 3.3-3.2 5.4-3.2 3.6 0 5.3 3.7 3.8 6.8C19 15.6 12 20 12 20z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5.5 1-8.5z"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    headphones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
    terminal: '<path d="M4 17l6-5-6-5M12 19h8"/>',
    code: '<path d="M16 18l6-6-6-6M8 6l-6 6 6 6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    wifi: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 21h16"/>',
    upload: '<path d="M12 21V9M7 14l5-5 5 5"/><path d="M4 3h16"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 3.1a4 4 0 0 1 0 7.8M22 21a7 7 0 0 0-4-6.3"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>',
    refresh: '<path d="M21 12a9 9 0 0 1-15.4 6.4L3 16M3 12a9 9 0 0 1 15.4-6.4L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
    skip: '<path d="M5 4l10 8-10 8zM19 5v14"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    crosshair: '<circle cx="12" cy="12" r="9"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="1"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    rocket: '<path d="M12 15l-3-3c1-4 4-8 10-9-1 6-5 9-9 10z"/><path d="M9 12l-4 1-2 3 4 1M12 15l-1 4 3 2 1-4"/><circle cx="15" cy="9" r="1.5"/>',
    car: '<path d="M3 16v-3l2.5-5h13L21 13v3"/><path d="M3 13h18M9 17h6"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
    tv: '<rect x="2" y="5" width="20" height="13" rx="2"/><path d="M8 2l4 3 4-3M7 21h10"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M4 12l5 5L20 6"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    scissors: '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5L20 19M8.5 15.5L20 5"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    hand: '<path d="M8 13V5a1.5 1.5 0 0 1 3 0v6M11 10V3.5a1.5 1.5 0 0 1 3 0V10M14 10V5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L2.8 15a1.5 1.5 0 0 1 2.3-2L8 15"/>',
    coffee: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M12 2v3"/>',
    box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M10 10v4"/>',
    dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/>',
    sword: '<path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/>',
  };
  // An icon by name, or "txt:AB" for up to three letters someone chose instead.
  const icon = n => (typeof n === 'string' && n.startsWith('txt:')
    ? `<span class="ic-txt" aria-hidden="true">${esc(n.slice(4, 7))}</span>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.star}</svg>`);

  // ------------------------------------------------------------ this browser's own settings
  const PREFS_KEY = 'beam.prefs.v1';
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { prefs = {}; }
  prefs.client = prefs.client || {};
  const savePrefs = () => { syncProfile(); try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ } };
  const LOCAL_DEFAULTS = { metaAsCtrl: isMac, ctrlAsCmd: !isMac };
  const cfg = k => (k in prefs.client ? prefs.client[k] : (S.client && k in S.client ? S.client[k] : LOCAL_DEFAULTS[k]));
  // Older versions stored a "buffer" choice; it became the latency mode.
  if (prefs.client.buffer && !prefs.client.latency) {
    const was = { low: 'lowest', balanced: 'balanced', smooth: 'smooth' }[prefs.client.buffer];
    if (was) prefs.client.latency = was;
  }
  delete prefs.client.buffer;

  // ------------------------------------------------------------ sign-in token
  // Sent with every request instead of relying on the cookie alone: inside another website's
  // frame, browsers often block cookies, but a token kept by the page itself always works.
  // "Keep me signed in" keeps it in this browser; otherwise only for this tab.
  const TOKEN_KEY = 'beam.token';
  let memToken = '';
  const stores = () => {
    const out = [];
    try { out.push(sessionStorage); } catch { /* blocked, e.g. sandboxed frame */ }
    try { out.push(localStorage); } catch { /* blocked */ }
    return out;
  };
  function getToken() {
    if (memToken) return memToken;
    for (const s of stores()) { try { const t = s.getItem(TOKEN_KEY); if (t) return (memToken = t); } catch { /* blocked */ } }
    return '';
  }
  function setToken(token, remember) {
    memToken = token || '';
    for (const s of stores()) { try { s.removeItem(TOKEN_KEY); } catch { /* blocked */ } }
    if (!token) return;
    try { (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token); } catch { /* kept in memory only */ }
  }
  const authHeaders = () => { const t = getToken(); return t ? { Authorization: `Bearer ${t}` } : {}; };
  async function fetchInfo() {
    const get = headers => fetch('/api/info', { cache: 'no-store', headers }).then(r => r.json());
    let info = await get(authHeaders());
    // A token from before a password change: fall back to the cookie, if there is one.
    if (info && !info.signedIn && getToken()) { setToken(''); info = await get({}); }
    return info;
  }

  // ------------------------------------------------------------ latency mode
  const LATENCY_MODES = ['lowest', 'balanced', 'smooth'];
  const LATENCY_NAMES = { lowest: 'Lowest latency', balanced: 'Balanced', smooth: 'Smoothest' };
  function latencyMode() { const v = cfg('latency'); return LATENCY_MODES.includes(v) ? v : 'lowest'; }

  // ------------------------------------------------------------ state
  const S = {
    info: null, welcome: null, client: {}, stream: {}, presets: [], schema: {}, displays: [], display: null, control: true,
    ws: null, intentional: false, kicked: false, reconnectTries: 0, reconnectTimer: null, reconnectPending: false,
    resume: null, lastDrop: null, lastMsgAt: 0, updating: false, noScreenAt: 0, captureRetries: 0, retryTimer: null,
    transport: null, pc: null, ctl: null, mv: null, remoteSet: false, pendingCandidates: [], fallbackTimer: null, discTimer: null,
    gotFrame: false, announced: false, rvfcToken: 0,
    decoder: null, wsConfig: null, needKey: true, ctx: null, frameMeta: new Map(), audioDecoder: null, actx: null, gain: null, nextAudio: 0,
    dataBytes: 0, // everything received on this visit (shown in the full stats)
    wsFrames: 0, wsBytes: 0, decodeSum: 0, decodeN: 0, latSum: 0, latN: 0, clientDropped: 0,
    rtcLatSum: 0, rtcLatN: 0, prevRtc: null, hostStats: null, hostStatsAt: 0,
    // Frozen-picture recovery (see the watchdog below).
    keyAskedAt: 0, lastDecodedAt: 0, rtcProgressAt: 0, watchFrom: 0, frozenStep: 0, recoveries: [], decErrors: [],
    startTimer: null, startReason: null,
    // Keeping up with PC updates (see matchPcVersion).
    pageVersion: null, reloadedNote: null, versionNoted: null,
    ping: { id: 0, rtt: null, samples: [], offset: 0, synced: false },
    stats: {}, history: { ping: [], lat: [], fps: [] },
    pressed: new Set(), buttons: new Set(), rel: { x: 0, y: 0 }, wheel: { y: 0, x: 0, pending: false },
    cursor: { x: 0.5, y: 0.5 }, view: { zoom: 1, left: 0, top: 0, W: 0, H: 0 },
    tbHover: false, tbTimer: null, popFor: null, panelTab: 'stream', remoteClipboard: '', composing: false,
    // Make it yours: the app in front on the PC, apps buttons may open, editors in Settings.
    front: '', launchApps: [], btnEdit: null, iconPick: null, profRename: null,
  };

  // Opt-in hook for testing tools: localStorage 'beam.debug' = '1' exposes the client state.
  try { if (localStorage.getItem('beam.debug') === '1') window.beamDebug = S; } catch { /* ignore */ }

  // ------------------------------------------------------------ look
  // Sign-in page look from the Appearance settings. The same function is in app.js (preview) and client.js (the page).
  const LOGIN_PIC = { wallpaper: /^login-wallpaper-[a-f0-9]{8}\.(png|jpe?g|webp|gif)$/, logo: /^login-logo-[a-f0-9]{8}\.(png|jpe?g|webp|gif)$/ };
  function loginLook(a, urls) {
    const n = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    const hex = v => /^#[0-9a-f]{6}$/i.test(v || '');
    const wall = a.background === 'image' && LOGIN_PIC.wallpaper.test(a.wallpaper || '') && urls.wallpaper;
    const bg = wall ? 'image' : a.background === 'image' ? 'solid' : (a.background || 'solid');
    const fit = { cover: ['cover', 'no-repeat'], contain: ['contain', 'no-repeat'], center: ['auto', 'no-repeat'], tile: ['auto', 'repeat'] }[a.wallpaperFit] || ['cover', 'no-repeat'];
    const vars = {
      '--wallpaper': wall ? `url("${urls.wallpaper}")` : 'none',
      '--wp-dim': String(n(a.wallpaperDim, 0, 90, 30) / 100),
      '--wp-blur': `${n(a.wallpaperBlur, 0, 30, 0)}px`,
      '--wp-size': fit[0], '--wp-repeat': fit[1],
      '--wp-pos': ({ top: 'center top', bottom: 'center bottom', left: 'left center', right: 'right center' })[a.wallpaperPos] || 'center',
      '--bg-color': hex(a.bgColor) ? a.bgColor : '#0e0f11',
      '--login-w': `${n(a.loginWidth, 280, 560, 360)}px`,
      '--card-alpha': `${n(a.cardOpacity, 0, 100, 100)}%`,
      '--card-blur': `${n(a.cardBlur, 0, 40, 0)}px`,
      '--card-color': a.cardOwnColor && hex(a.cardColor) ? a.cardColor : 'var(--surface)',
      '--logo-size': `${n(a.logoSize, 20, 120, 36)}px`,
      '--title-size': `${n(a.titleSize, 14, 44, 18)}px`,
    };
    const attrs = {
      bg, loginPos: ['left', 'right'].includes(a.loginPos) ? a.loginPos : 'center',
      loginText: ['light', 'dark'].includes(a.loginText) ? a.loginText : 'auto',
      cardBorder: a.cardBorder === false ? '0' : '1', cardShadow: a.cardShadow === false ? '0' : '1',
    };
    const logo = a.logo === 'none' ? '' : (a.logo === 'custom' && LOGIN_PIC.logo.test(a.logoFile || '') && urls.logo) ? urls.logo : urls.icon;
    return { vars, attrs, logo, showName: a.showName !== false, button: String(a.buttonText || '').trim() || 'Connect', footer: String(a.footerText || '').trim() };
  }
  function applyAppearance(a) {
    if (!a) return;
    const st = document.documentElement.style;
    if (a.accent) st.setProperty('--accent', a.accent);
    if (a.accent2) st.setProperty('--accent-2', a.accent2);
    if (a.radius != null) st.setProperty('--radius', `${a.radius}px`);
    if (a.font) st.setProperty('--font', a.font);
    const theme = a.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : (a.theme || 'dark');
    document.documentElement.dataset.theme = theme;
    const look = loginLook(a, { wallpaper: `wallpaper?v=${encodeURIComponent(a.wallpaper || '')}`, logo: `login-logo?v=${encodeURIComponent(a.logoFile || '')}`, icon: 'icon.png' });
    for (const [k, v] of Object.entries(look.vars)) st.setProperty(k, v);
    Object.assign(document.documentElement.dataset, look.attrs);
    const logo = $('#login .logo');
    if (look.logo) { if (logo.getAttribute('src') !== look.logo) logo.src = look.logo; logo.hidden = false; } else logo.hidden = true;
    $('#app-name').hidden = !look.showName;
    S.loginBtn = look.button;
    if (!$('#login-btn').disabled) $('#login-btn').textContent = look.button;
    $('#login-footer').textContent = look.footer; $('#login-footer').hidden = !look.footer;
    if (a.appName) { document.title = a.appName; $('#app-name').textContent = a.appName; }
    if (a.welcomeText != null) $('#welcome').textContent = a.welcomeText;
  }

  function toast(text, kind = '') {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = text;
    $('#toasts').appendChild(t);
    setTimeout(() => t.classList.add('hide'), 3600);
    setTimeout(() => t.remove(), 4000);
  }

  function overlay(title, text = '', spin = true, actions = []) {
    const o = $('#overlay');
    o.classList.remove('gone');
    $('#ov-title').textContent = title;
    $('#ov-text').textContent = text;
    $('#ov-spin').hidden = !spin;
    const box = $('#ov-actions');
    box.innerHTML = '';
    actions.forEach(([label, fn], i) => {
      const b = document.createElement('button');
      b.className = `btn${i === 0 ? ' primary' : ''}`;
      b.textContent = label;
      b.onclick = fn;
      box.appendChild(b);
    });
  }
  const hideOverlay = () => $('#overlay').classList.add('gone');

  // ------------------------------------------------------------ start
  async function boot() {
    let info = null;
    try { info = await fetchInfo(); } catch { /* offline */ }
    if (!info) {
      showLogin();
      $('#login-error').textContent = 'Could not reach your PC. Is the app running?';
      return;
    }
    S.info = info;
    S.pageVersion = info.version || null;
    try { if (sessionStorage.getItem(RELOAD_NOTE_KEY)) { sessionStorage.removeItem(RELOAD_NOTE_KEY); S.reloadedNote = info.version; } } catch { /* blocked */ }
    applyAppearance({ ...info.appearance, appName: info.appName, welcomeText: info.welcomeText });
    if (info.signedIn) startSession(); else showLogin();
  }

  // ------------------------------------------------------------ keeping up with PC updates
  // The page's version is the PC's version when the page loaded. When the PC comes back on a
  // different version (it was updated), the page reloads itself once to get the new page code,
  // and stays signed in (the sign-in is kept in this tab's storage). Where the browser keeps
  // the sign-in in memory only, or can't remember that it already reloaded, the page asks
  // instead, so nobody is signed out and a reload can never repeat.
  const RELOAD_KEY = 'beam.reloadedFor', RELOAD_NOTE_KEY = 'beam.reloadNote';
  function signInSurvivesReload() {
    const t = getToken();
    if (!t) return true; // signed in by cookie
    return stores().some(s => { try { return s.getItem(TOKEN_KEY) === t; } catch { return false; } });
  }
  function matchPcVersion(v) {
    if (!v || !S.pageVersion || v === S.pageVersion) return false;
    let ok = signInSurvivesReload();
    if (ok) {
      try {
        if (sessionStorage.getItem(RELOAD_KEY) === v) ok = false; // reloaded for this version once already
        else { sessionStorage.setItem(RELOAD_KEY, v); sessionStorage.setItem(RELOAD_NOTE_KEY, '1'); ok = sessionStorage.getItem(RELOAD_KEY) === v; }
      } catch { ok = false; }
    }
    if (!ok) {
      if (S.versionNoted !== v) { S.versionNoted = v; toast(`Your PC was updated to ${v}. Reload this page to get its newest version.`); }
      return false;
    }
    S.intentional = true; // a planned reload, not a dropped connection
    const ws = S.ws; S.ws = null;
    try { if (ws) ws.close(1000, 'page update'); } catch { /* ignore */ }
    location.reload();
    return true;
  }

  function showLogin(msg) {
    teardownMedia();
    $('#stream').hidden = true;
    $('#login').hidden = false;
    document.querySelector('.backdrop').hidden = false;
    const activated = !S.info || S.info.activated !== false;
    const setup = (S.info ? S.info.setup : true) && activated;
    $('#not-setup').hidden = setup;
    $('#not-setup').textContent = activated
      ? 'This PC hasn\'t been set up yet. Open the app on the PC, choose a password, then refresh this page.'
      : 'This copy of Beam Remote isn\'t activated yet. Open the app on the PC, enter its activation code, then refresh this page.';
    $('#login-fields').hidden = !setup;
    $('#totp-field').hidden = !(S.info && S.info.totp);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    $('#insecure-note').hidden = location.protocol === 'https:' || local;
    $('#login-error').textContent = msg || '';
    if (setup) setTimeout(() => $('#password').focus(), 60);
  }

  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#login-btn');
    btn.disabled = true; btn.textContent = 'Connecting…';
    $('#login-error').textContent = '';
    unlockAudio();
    try {
      const r = await fetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('#password').value, totp: $('#totp').value.replace(/\s/g, ''), remember: $('#remember').checked }),
      });
      const j = await r.json();
      if (j.ok) {
        setToken(j.token, $('#remember').checked);
        $('#password').value = ''; $('#totp').value = '';
        S.resume = null;
        startSession();
      } else {
        if (j.needTotp) { $('#totp-field').hidden = false; setTimeout(() => $('#totp').focus(), 30); }
        $('#login-error').textContent = j.error || (j.needTotp ? 'Enter the 6-digit code from your authenticator app.' : 'Sign-in failed.');
      }
    } catch {
      $('#login-error').textContent = 'Could not reach your PC.';
    } finally {
      btn.disabled = false; btn.textContent = S.loginBtn || 'Connect';
    }
  });

  function startSession() {
    $('#login').hidden = true;
    $('#stream').hidden = false;
    document.querySelector('.backdrop').hidden = true;
    S.announced = false;
    overlay('Connecting…', 'Reaching your PC');
    openSocket();
  }

  // The page keeps one socket to the PC. If it drops, the page reconnects within a second and
  // asks to resume its session: a WebRTC picture that is still flowing is never interrupted,
  // and a WebSocket stream picks up again at the next keyframe.
  const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

  function openSocket() {
    clearTimeout(S.reconnectTimer);
    S.reconnectPending = false;
    if (S.ws) { const old = S.ws; S.ws = null; try { old.close(); } catch { /* ignore */ } }
    S.intentional = false; S.kicked = false;
    let ws;
    try { ws = new WebSocket(wsUrl()); } catch { scheduleReconnect(false); return; }
    ws.binaryType = 'arraybuffer';
    S.ws = ws;
    let opened = false;
    // A tunnel having a bad moment can leave a socket "connecting" for a long time.
    const openTimer = setTimeout(() => { if (S.ws === ws && ws.readyState === 0) socketLost(ws, { code: 4008, reason: 'connect timeout' }, false); }, 8000);
    ws.onopen = () => {
      clearTimeout(openTimer);
      if (S.ws !== ws) return;
      opened = true;
      S.lastMsgAt = performance.now();
      ws.send(JSON.stringify({ t: 'hello', token: getToken() || undefined, resume: S.resume || undefined, latency: latencyMode(), lastDrop: S.lastDrop || undefined }));
    };
    ws.onmessage = e => {
      if (S.ws !== ws) return;
      S.lastMsgAt = performance.now();
      if (typeof e.data === 'string') {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        onMessage(m);
      } else onBinary(e.data);
    };
    ws.onclose = e => { clearTimeout(openTimer); socketLost(ws, e, opened); };
  }

  async function socketLost(ws, e, opened) {
    if (S.ws !== ws) return;
    S.ws = null;
    try { ws.close(); } catch { /* ignore */ }
    S.lastDrop = { code: e.code || 0, reason: String(e.reason || '').slice(0, 60) };
    if (S.intentional || S.kicked) { teardownMedia(); return; }
    // Keep the picture going while the socket comes back: WebRTC has its own path for picture,
    // sound and input, and a WebSocket stream only needs a fresh keyframe afterwards.
    // (Not when the PC is restarting: that takes minutes, so the page says so instead of freezing.)
    const keep = !S.restarting && !S.sleepUntil && !S.streamingOff && !!S.resume && S.gotFrame && (S.transport === 'websocket' || (S.pc && S.pc.connectionState === 'connected'));
    if (!keep) teardownMedia();
    if (!opened && e.code !== 4008) {
      const info = await fetchInfo().catch(() => null);
      if (S.ws || S.intentional) return; // reconnected or left meanwhile
      if (info && !info.signedIn) { S.info = info; S.resume = null; teardownMedia(); hideNetNote(); showLogin('Please sign in again.'); return; }
    }
    scheduleReconnect(keep);
  }

  function scheduleReconnect(quiet) {
    clearTimeout(S.reconnectTimer);
    const delay = S.streamingOff ? 10000
      : S.sleepUntil && Date.now() < S.sleepUntil - 5000 ? 15000 // asleep: no point asking often until it's due
      : S.updating || S.restarting || S.sleepUntil ? 3000 : [300, 1000, 2000, 4000, 6000, 10000][Math.min(S.reconnectTries, 5)];
    S.reconnectTries++;
    S.reconnectPending = true;
    if (quiet && S.gotFrame) netNote(S.restarting ? (S.restartWhat === 'app' ? 'Beam Remote is restarting on your PC…' : 'Your PC is restarting…') : S.updating ? 'Your PC is installing an update…' : 'Reconnecting…');
    else showOffline(delay);
    S.reconnectTimer = setTimeout(openSocket, delay);
  }

  function showOffline(delay = 0) {
    hideNetNote();
    if (S.updating) {
      overlay('Your PC is updating', 'It will be back in a moment. This page reconnects by itself.', true, [['Sign out', signOut]]);
      return;
    }
    if (S.streamingOff) {
      overlay('Streaming is turned off', `${S.streamingOffText || 'Streaming is turned off on this PC.'} This page connects by itself when it's turned back on.`, true, [['Sign out', signOut]]);
      return;
    }
    if (S.sleepUntil) {
      const due = Date.now() > S.sleepUntil + 3 * 60000;
      let text = due ? 'It should be awake by now. This page keeps trying.' : `It wakes up by itself ${whenText(S.sleepUntil)} (in ${inText(S.sleepUntil)}). This page reconnects by itself after that.`;
      if (S.sleepSignIn) text += ' This PC asks for sign-in after waking, so someone has to sign in before you can use it.';
      else if (due) text += ' Still not back? It may not have woken up; someone at the PC can press the power button.';
      overlay(S.sleepMode === 'hibernate' ? 'Your PC is hibernating' : 'Your PC is asleep', text, true, [['Sign out', signOut]]);
      return;
    }
    if (S.restarting && S.restartWhat === 'app') {
      const sec = Math.round((Date.now() - S.restarting) / 1000);
      overlay('Beam Remote is restarting', `On your PC. This usually takes a few seconds, and this page reconnects by itself${sec > 30 ? '. It is taking longer than usual: the PC may be busy' : ''}.`, true, [['Sign out', signOut]]);
      return;
    }
    if (S.restarting) {
      const min = (Date.now() - S.restarting) / 60000;
      const away = min < 1 ? 'less than a minute' : `${Math.floor(min)} min`;
      let text = `It usually takes 1 to 3 minutes. This page reconnects by itself as soon as Beam Remote is back (${away} so far).`;
      if (!S.restartAuto) text += ' This PC has to be signed in to Windows before Beam Remote can start.';
      else if (min > 6) text += ' Still not back? It may be installing Windows updates, or waiting at the sign-in screen.';
      overlay('Your PC is restarting', text, true, [['Sign out', signOut]]);
      return;
    }
    const when = S.reconnectTries > 3 && delay >= 1000 ? ` Trying again in ${Math.round(delay / 1000)} s.` : '';
    overlay('Reconnecting…', `The connection to your PC dropped.${when}`, true, [['Try now', openSocket], ['Sign out', signOut]]);
  }

  function netNote(text) { const n = $('#netnote'); n.querySelector('span').textContent = text; n.hidden = false; }
  function hideNetNote() { $('#netnote').hidden = true; }

  // No message at all for 12 s (the PC sends one at least every 5 s) means the socket is dead
  // even if the browser hasn't noticed yet: drop it and reconnect. On a page in view the
  // once-a-second pings come back over this socket (unless WebRTC's channel carries them),
  // so there 7 s of silence is already enough.
  setInterval(() => {
    const ws = S.ws;
    const viaWs = !(S.transport === 'webrtc' && S.ctl && S.ctl.readyState === 'open');
    const limit = viaWs && !document.hidden ? 7000 : 12000;
    if (ws && ws.readyState === 1 && performance.now() - S.lastMsgAt > limit) socketLost(ws, { code: 4008, reason: 'silent' }, true);
  }, 1000);
  // Phones freeze background pages; when the page is back (or the network is), check at once.
  function wake() {
    if (document.hidden || $('#stream').hidden || S.intentional || S.kicked) return;
    if (!S.ws) { if (S.reconnectPending) openSocket(); return; }
    if (S.ws.readyState === 1 && performance.now() - S.lastMsgAt > 7000) socketLost(S.ws, { code: 4008, reason: 'page woke up' }, true);
  }
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  addEventListener('pageshow', e => { if (e.persisted) wake(); });

  // "Sleep until…": the PC sleeps (or hibernates) and wakes itself at the chosen time.
  const whenText = ms => {
    const d = new Date(ms), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const days = Math.round((new Date(d.toDateString()) - new Date(new Date().toDateString())) / 86400000);
    return days === 0 ? `today at ${t}` : days === 1 ? `tomorrow at ${t}` : `${d.toLocaleDateString([], { weekday: 'long' })} at ${t}`;
  };
  const inText = ms => {
    const m = Math.max(0, Math.round((ms - Date.now()) / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  };
  // The next time the clock shows the picked hour and minute (today, or tomorrow if that's past).
  // A time that is right now or was just now is most likely meant for today, so it counts as too
  // soon instead of quietly becoming tomorrow.
  function sleepPick() {
    const m = /^(\d{1,2}):(\d{2})/.exec(($('#sleep-time') || {}).value || '');
    if (!m) return { until: 0, tooSoon: false };
    const d = new Date();
    d.setHours(+m[1], +m[2], 0, 0);
    const ahead = d.getTime() - Date.now();
    if (ahead > -15 * 60000 && ahead < 2.5 * 60000) return { until: 0, tooSoon: true };
    if (ahead < 0) d.setDate(d.getDate() + 1);
    return { until: d.getTime(), tooSoon: false };
  }
  function setSleepTime(ms) {
    const d = new Date(Math.ceil(ms / 60000) * 60000), p = n => String(n).padStart(2, '0');
    const input = $('#sleep-time');
    if (input) input.value = `${p(d.getHours())}:${p(d.getMinutes())}`;
    showSleepWhen();
  }
  function showSleepWhen() {
    const out = $('#sleep-when');
    const { until, tooSoon } = sleepPick();
    if (out) out.textContent = until ? `Wakes up ${whenText(until)}, in ${inText(until)}.` : tooSoon ? 'That\'s too soon. Pick a time at least 3 minutes from now.' : 'Pick a time.';
    if (out) out.classList.toggle('warn', tooSoon);
    const go = $('#pop [data-sleep="go"]');
    if (go) go.disabled = !until || (S.restart || {}).wakeTimers === false;
  }
  function sleepHtml() {
    const r = S.restart || {};
    const d = new Date(Date.now() + 60 * 60000), p = n => String(n).padStart(2, '0');
    const notes = [];
    if (r.wakeTimers === false) notes.push('Wake timers are off on this PC, so it couldn\'t wake itself. In the app on the PC, open Power & sign-in and press "Set up this PC".');
    if (r.signInOnWake) notes.push('This PC asks for sign-in after waking, so you couldn\'t use it remotely until someone signs in. In the app on the PC, open Power & sign-in and press "Set up this PC".');
    return `<h4>Sleep until</h4>
      <div class="chips sleep-quick">${[[60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours']].map(([m, l]) => `<button class="chip-btn" data-sleep-for="${m}">${l}</button>`).join('')}</div>
      <div class="pop-pad">
        <label class="sleep-at"><span>Wake up at</span><input type="time" id="sleep-time" value="${p(d.getHours())}:${p(d.getMinutes())}"></label>
        <p class="pop-note" id="sleep-when">Wakes up ${whenText(d.getTime())}, in 1 h.</p>
        ${r.hibernate ? '<label class="sleep-hib"><input type="checkbox" id="sleep-hib"> Hibernate instead (uses no power, wakes a little slower)</label>' : ''}
        ${notes.map(n => `<p class="pop-note warn">${esc(n)}</p>`).join('')}
        <div class="row end"><button class="btn primary small" data-sleep="go" ${r.wakeTimers === false ? 'disabled' : ''}>Sleep</button></div>
      </div>`;
  }
  function confirmSleep() {
    const { until } = sleepPick();
    if (!until) return;
    const hibernate = !!($('#sleep-hib') && $('#sleep-hib').checked);
    let text = `${hibernate ? 'Hibernate' : 'Put'} this PC ${hibernate ? '' : 'to sleep '}until ${whenText(until)} (in ${inText(until)})?\n\nOpen apps stay open. It wakes up by itself at that time, and this page reconnects by itself.`;
    if ((S.restart || {}).signInOnWake) text += '\n\nThis PC asks for sign-in after waking, so you won\'t be able to use it until someone signs in.';
    if (!confirm(text)) return;
    closePop();
    send({ t: 'sleep-pc', until, hibernate });
  }

  // ------------------------------------------------------------ fix a stuck PC
  // Actions that run on the PC itself (not as simulated keys), so they work even when a Windows
  // security prompt in front blocks clicks. Each device can give any of them a key combo.
  // [id, label, default combo, note shown when there's no combo]
  const FIXES = [
    ['unfreeze', 'Unfreeze', 'Ctrl+Alt+Shift+KeyU', 'Let go of stuck keys, restart the picture'],
    ['close-front', 'Force-close the app in front', 'Ctrl+Alt+Shift+KeyK', 'Unsaved work in it is lost'],
    ['desktop', 'Show the desktop', 'Ctrl+Alt+Shift+KeyD', 'Minimizes every window'],
    ['close-all', 'Close all apps', '', 'Force-closes everything open'],
    ['restart-stream', 'Restart the stream', '', 'Fixes a frozen or black picture'],
    ['restart-app', 'Restart Beam Remote', '', 'On the PC, back in seconds'],
  ].filter(([id]) => !macHost || ['unfreeze', 'restart-stream', 'restart-app'].includes(id));
  const BUILT_IN = ['KeyM', 'KeyS', 'KeyF', 'KeyP', 'KeyR', 'KeyG'].map(k => `Ctrl+Alt+Shift+${k}`);
  const hotkeyMap = () => {
    const saved = prefs.client.hotkeys && typeof prefs.client.hotkeys === 'object' ? prefs.client.hotkeys : {};
    const m = {};
    for (const [id, , def] of FIXES) m[id] = id in saved ? saved[id] : def;
    return m;
  };
  const hotkeyOf = id => hotkeyMap()[id] || '';
  const comboOf = e => [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win', e.code].filter(Boolean).join('+');
  const comboText = c => c.split('+').map(p => p.replace(/^Key([A-Z])$/, '$1').replace(/^Digit(\d)$/, '$1').replace(/^Arrow/, '')).join('+');
  function runHotkey(e) {
    if (!e.code || /^(Control|Shift|Alt|Meta)/.test(e.code)) return false;
    const combo = comboOf(e);
    const hit = Object.entries(hotkeyMap()).find(([, c]) => c && c === combo);
    if (hit) { e.preventDefault(); if (!e.repeat) runFix(hit[0]); return true; }
    const btn = buttons().find(b => b.hotkey && b.hotkey === combo);
    if (!btn) return false;
    e.preventDefault();
    if (!e.repeat) runButton(btn.id);
    return true;
  }
  function runFix(id) {
    if (!S.control) { toast('This device can only watch.'); return; }
    if (id === 'restart-stream') { toast('Restarting the stream…'); send({ t: 'recapture' }); restartTransport('manual'); return; }
    if (id === 'restart-app') {
      if (confirm('Restart Beam Remote on the PC?\n\nThe stream stops for a few seconds and this page reconnects by itself. Remote access stays on.')) send({ t: 'restart-app' });
      return;
    }
    if (id === 'close-all' && !confirm('Force-close every open app on the PC?\n\nUnsaved work in them is lost. Windows itself and Beam Remote stay open.')) return;
    if (id === 'unfreeze') { releaseAll(); restartTransport('unfreeze'); }
    send({ t: 'fix', action: id });
  }
  // Settings, Controls: a combo for each action, picked by pressing it.
  function hotkeysHtml() {
    const map = hotkeyMap();
    return `<div class="setting"><label class="title">If the PC gets stuck</label>
      <p class="help">These run on the PC itself${macHost ? '' : ', so they work even when a Windows prompt (like setting up a passkey) blocks the mouse'}. Click one, then press the keys you want, with Ctrl or Alt. Backspace clears it, Esc cancels.</p>
      ${FIXES.map(([id, label]) => {
        const listening = S.hkBinding === id;
        return `<div class="kb-row"><span>${label}</span><button class="kb-key${listening ? ' listening' : ''}${map[id] ? '' : ' empty'}" data-hk-set="${id}">${listening ? 'Press keys…' : map[id] ? esc(comboText(map[id])) : 'Not set'}</button></div>`;
      }).join('')}
      <div class="row kb-foot"><button class="btn" data-hk-reset="1">Reset to the defaults</button></div></div>`;
  }
  function setHotkey(id, combo) {
    const map = hotkeyMap();
    let moved = null;
    if (combo) for (const k of Object.keys(map)) if (k !== id && map[k] === combo) { map[k] = ''; moved = k; }
    map[id] = combo;
    let fromButton = null;
    if (combo) {
      const bl = buttons().map(b => ({ ...b }));
      for (const b of bl) if (b.hotkey === combo) { b.hotkey = ''; fromButton = b.name; }
      if (fromButton != null) prefs.client.buttons = bl;
    }
    prefs.client.hotkeys = map; savePrefs();
    S.hkBinding = null; S.hkJustSet = performance.now();
    renderPanel();
    const label = k => (FIXES.find(f => f[0] === k) || [])[1];
    if (moved) toast(`${comboText(combo)} now does "${label(id)}" instead of "${label(moved)}".`);
    else if (fromButton != null) toast(`${comboText(combo)} now does "${label(id)}". The button "${fromButton}" lost it.`);
  }
  // Picking keys: a stuck-PC shortcut, or for a custom button its keys ("be-key") or its shortcut ("be-hk").
  addEventListener('keydown', e => {
    if (!S.hkBinding) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const target = S.hkBinding;
    const d = S.btnEdit && S.btnEdit.draft;
    const done = () => { S.hkBinding = null; S.hkJustSet = performance.now(); renderPanel(); };
    if (e.code === 'Escape') { S.hkBinding = null; renderPanel(); return; }
    if (target === 'be-key') {
      if (!e.code || /^(Control|Shift|Alt|Meta)/.test(e.code)) return; // wait for the main key
      if (d) {
        d.key = e.code;
        const swap = macHost && cfg('ctrlAsCmd'); // the same swap as when typing on the Mac
        for (const [m, on] of [[swap ? 'Win' : 'Ctrl', e.ctrlKey], ['Alt', e.altKey], ['Shift', e.shiftKey], [swap ? 'Ctrl' : 'Win', e.metaKey]]) if (on && !d.mods.includes(m)) d.mods.push(m);
      }
      done();
      return;
    }
    if (e.code === 'Backspace' || e.code === 'Delete') { if (target === 'be-hk') { if (d) d.hotkey = ''; done(); } else setHotkey(target, ''); return; }
    if (!e.code || /^(Control|Shift|Alt|Meta)/.test(e.code)) return; // wait for the main key
    if (!e.ctrlKey && !e.altKey && !e.metaKey) { toast('Use Ctrl or Alt in a shortcut, so normal typing still reaches the PC.'); return; }
    const combo = comboOf(e);
    if (BUILT_IN.includes(combo)) { toast(`${comboText(combo)} is already one of Beam Remote's own shortcuts.`); return; }
    if (target === 'be-hk') { if (d) d.hotkey = combo; done(); return; }
    setHotkey(target, combo);
  }, true);
  addEventListener('keyup', e => { if (S.hkBinding || performance.now() - (S.hkJustSet || 0) < 600) e.preventDefault(); }, true);

  // Restart the PC: it comes back with Beam Remote running and remote access on, and this page
  // reconnects by itself (see the 'restarting' notice).
  function confirmRestart() {
    const r = S.restart || {};
    let text = 'Restart this PC now?\n\nOpen apps are closed, so unsaved work is lost. Beam Remote opens again after the restart, turns remote access back on, and this page reconnects by itself (usually in 1 to 3 minutes).';
    if (!r.autoSignIn) text = 'This PC won\'t come back by itself.\n\nAutomatic sign-in is off, so after the restart it waits at the Windows sign-in screen and you can\'t reconnect until someone signs in at the PC. (To change that, open Power & sign-in in the app on the PC.)\n\nOpen apps are closed, so unsaved work is lost.';
    if (r.sameAddress === false) text += '\n\nThis page uses a quick tunnel, which gets a new address after a restart.';
    if (!confirm(text)) return;
    send({ t: 'restart-pc' });
  }

  function disconnect() {
    S.intentional = true;
    clearTimeout(S.reconnectTimer);
    teardownMedia();
    hideNetNote();
    const ws = S.ws; S.ws = null;
    try { if (ws) ws.close(1000, 'left'); } catch { /* ignore */ }
    S.resume = null;
    overlay('Disconnected', 'You ended the session. Your PC keeps running.', false, [['Reconnect', openSocket], ['Sign out', signOut]]);
  }

  async function signOut() {
    S.intentional = true;
    clearTimeout(S.reconnectTimer);
    hideNetNote();
    const ws = S.ws; S.ws = null;
    try { if (ws) ws.close(1000, 'signed out'); } catch { /* ignore */ }
    try { await fetch('/api/logout', { method: 'POST', headers: authHeaders() }); } catch { /* ignore */ }
    setToken('');
    S.resume = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    S.info = await fetchInfo().catch(() => S.info);
    showLogin();
  }

  const send = obj => { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(obj)); };

  // ------------------------------------------------------------ messages from the PC
  function onMessage(m) {
    switch (m.t) {
      case 'welcome':
        if (matchPcVersion(m.version)) return; // the PC was updated: reload into the new page
        padsForget(); // a new session on the PC: controllers are announced again
        LOW.on = false; LOW.saved = null;
        S.resume = { id: m.id, key: m.resumeKey };
        S.reconnectTries = 0; S.updating = false;
        if (S.restarting) { S.restarting = 0; toast(S.restartWhat === 'app' ? 'Beam Remote is back.' : 'Your PC is back.'); S.restartWhat = null; }
        if (S.sleepUntil) { S.sleepUntil = 0; toast('Your PC is awake.'); }
        if (S.streamingOff) { S.streamingOff = false; toast('Streaming is back on.'); }
        hideNetNote();
        teardownMedia(); // anything left from a session the PC no longer has
        applyWelcome(m, false);
        startTransport();
        break;
      case 'resumed':
        if (matchPcVersion(m.version)) return;
        S.resume = { id: m.id, key: m.resumeKey };
        S.reconnectTries = 0; S.updating = false;
        hideNetNote();
        applyWelcome(m, true);
        S.watchFrom = performance.now();
        if (S.transport === 'websocket' && S.gotFrame) { S.needKey = true; S.frameMeta.clear(); askKey(true); } // frame numbers restart
        else if (!(S.transport === 'webrtc' && S.pc && ['new', 'connecting', 'connected'].includes(S.pc.connectionState))) startTransport();
        break;
      case 'auth-failed':
        S.kicked = true; S.resume = null;
        setToken('');
        teardownMedia(); hideNetNote();
        fetchInfo().then(info => { if (info) S.info = info; }).catch(() => {}).finally(() => showLogin(m.message || 'Please sign in again.'));
        break;
      case 'tick': break;
      case 'power': S.restart = m.restart || S.restart; break;
      case 'fix-result': toast(m.message || (m.ok ? 'Done.' : 'That didn\'t work.'), m.ok ? undefined : 'error'); break;
      case 'launch-result': toast(m.message || (m.ok ? 'Done.' : 'That didn\'t work.'), m.ok ? undefined : 'error'); break;
      case 'front': onFront(typeof m.exe === 'string' ? m.exe : ''); break;
      case 'streaming-off':
        S.streamingOff = true; S.streamingOffText = m.message || '';
        teardownMedia(); hideNetNote(); showOffline();
        break;
      case 'notice':
        if (m.kind === 'updating') { S.updating = true; if (S.gotFrame) netNote('Your PC is installing an update…'); else showOffline(); }
        else if (m.kind === 'update-failed') { S.updating = false; hideNetNote(); toast(m.message, 'error'); }
        else if (m.kind === 'sleeping') { S.sleepUntil = m.until; S.sleepMode = m.mode; S.sleepSignIn = !!m.signInOnWake; closePop(); if (S.gotFrame) netNote(m.mode === 'hibernate' ? 'Your PC is hibernating…' : 'Your PC is going to sleep…'); else showOffline(); }
        else if (m.kind === 'restarting-app') { S.restarting = Date.now(); S.restartWhat = 'app'; S.restartAuto = true; closePop(); if (S.gotFrame) netNote('Beam Remote is restarting on your PC…'); else showOffline(); }
        else if (m.kind === 'restarting') { S.restarting = Date.now(); S.restartWhat = 'pc'; S.restartAuto = m.autoSignIn !== false; closePop(); if (S.gotFrame) netNote('Your PC is restarting…'); else showOffline(); }
        else if (m.kind === 'waking') { if (!S.gotFrame) overlay('Waking up your PC\'s screen…', m.message || '', true); }
        else if (m.message) toast(m.message);
        break;
      case 'config': applyWelcome(m, true); break;
      case 'live':
        S.stream = m.stream || S.stream;
        if (m.display) S.display = m.display;
        if (!$('#panel').hidden) renderPanel();
        break;
      case 'signal': onSignal(m.data); break;
      case 'pong': onPong(m); break;
      case 'wsconfig': onWsConfig(m); break;
      case 'audioconfig': onAudioConfig(m); break;
      case 'hoststats': S.hostStats = m.s; S.hostStatsAt = performance.now(); break;
      case 'pad': onPadReply(m); break;
      case 'rumble': onRumble(m); break;
      case 'update': onUpdateInfo(m); break;
      case 'controllers':
        S.controllers = { allowed: !!m.allowed, driver: m.driver };
        if (!S.controllers.allowed) for (const index of [...PADS.keys()]) padRemove(index);
        updateTouchPad(); updateKeyPad(); buildToolbar();
        break;
      case 'cover': {
        const before = S.cover && S.cover.mode;
        S.cover = m;
        if (m.notice) toast(m.notice);
        else if (before && before !== m.mode) toast(`The PC's monitor now shows: ${((m.choices || []).find(c => c.id === m.mode) || {}).label || m.mode}`);
        buildToolbar();
        break;
      }
      case 'clipboard': onRemoteClipboard(m.text); break;
      case 'kicked':
        S.kicked = true; teardownMedia();
        overlay('Disconnected', m.message || 'Another device took over.', false, [['Reconnect', openSocket], ['Sign out', signOut]]);
        break;
      case 'busy':
        S.kicked = true;
        overlay('Your PC is busy', m.message || 'Another device is connected.', false, [['Try again', openSocket], ['Sign out', signOut]]);
        break;
      case 'error': onStreamError(m); break;
      case 'restart': if (m.message) toast(m.message); restartTransport(); break;
      default: break;
    }
  }

  function onStreamError(m) {
    clearTimeout(S.startTimer); // explained below; no point restarting by itself
    if (m.code === 'no-screen') {
      // The PC's display is asleep or off and could not be woken. Try again a few times.
      clearTimeout(S.retryTimer);
      S.noScreenAt = Date.now();
      teardownMedia();
      const again = S.captureRetries++ < 3;
      overlay('No picture from your PC', `${m.message || ''}${again ? ' Trying again in 15 s.' : ''}`, false, [['Try again', () => { S.captureRetries = 0; restartTransport(); }], ['Sign out', signOut]]);
      if (again) S.retryTimer = setTimeout(() => { if (!S.gotFrame) restartTransport(); }, 15000);
      return;
    }
    if (m.code === 'capture') {
      if (Date.now() - S.noScreenAt < 5000) return; // already explained above
      if (!S.gotFrame) {
        teardownMedia();
        overlay('Could not capture the screen', m.message || '', false, [['Try again', restartTransport], ['Sign out', signOut]]);
        return;
      }
    }
    if (m.message) toast(m.message, 'error');
  }

  function applyWelcome(m, update) {
    S.welcome = { ...S.welcome, ...m };
    S.client = m.client || S.client;
    S.stream = m.stream || S.stream;
    S.presets = m.presets || S.presets;
    S.schema = m.schema || S.schema;
    S.displays = m.displays || S.displays;
    S.display = m.display || S.display;
    S.control = m.control !== false;
    if (m.cover) S.cover = m.cover;
    if (m.controllers) S.controllers = m.controllers;
    if ('restart' in m) S.restart = m.restart || null;
    if (Array.isArray(m.launch)) S.launchApps = m.launch;
    if (m.update) onUpdateInfo(m.update);
    applyAppearance({ ...m.appearance, appName: m.appName });
    applyClientSettings();
    buildToolbar();
    if (!$('#panel').hidden) renderPanel();
    if (!update && prefs.quality && Object.keys(prefs.quality).length) send({ t: 'quality', changes: prefs.quality });
    if (typeof m.front === 'string') onFront(m.front);
  }

  // ------------------------------------------------------------ strict networks (school, work)
  // They often block what a direct WebRTC connection needs (UDP). The page notices within a few
  // seconds and remembers it for that network, so the next connection uses the web stream at once.
  const lanHost = h => /^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/i.test(h) || /\.(local|ts\.net)$/i.test(h);
  const remotePage = () => !lanHost(location.hostname);
  const rtcKey = () => `beam.rtcFail.${(S.welcome && S.welcome.ip) || 'any'}`;
  function rtcFailedRecently() {
    try { const t = Number(localStorage.getItem(rtcKey())); return !!t && Date.now() - t < 12 * 3600e3; } catch { return false; }
  }
  function rememberRtc(failed) {
    if (!remotePage()) return;
    try { if (failed) localStorage.setItem(rtcKey(), String(Date.now())); else localStorage.removeItem(rtcKey()); } catch { /* storage blocked */ }
  }

  // ------------------------------------------------------------ choosing a connection
  const canWs = () => window.isSecureContext && typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function';
  const canRtc = () => typeof RTCPeerConnection === 'function';
  const wantedTransport = () => prefs.transport || S.stream.transport || 'auto';

  function startTransport() {
    const t = wantedTransport();
    if (t === 'websocket') {
      if (canWs()) return startWsMode();
      toast('WebSocket streaming needs an https:// link (or this PC). Using WebRTC.');
    }
    if (!canRtc()) {
      if (canWs()) return startWsMode();
      return overlay('This browser is not supported', 'Please use a recent Chrome, Edge, Safari or Firefox.', false);
    }
    // Direct connections failed on this network recently: go straight to the web stream.
    if (t === 'auto' && canWs() && remotePage() && rtcFailedRecently()) return startWsMode();
    startWebRTC(t === 'auto' && canWs());
  }
  // reason: 'stuck' when the frozen-picture watchdog restarts it (the PC logs that).
  function restartTransport(reason) {
    teardownMedia();
    S.startReason = typeof reason === 'string' ? reason : null;
    if (S.ws && S.ws.readyState === 1) startTransport();
    else if (!S.intentional && !S.kicked) showOffline();
  }
  // Sent once with the next 'start' message.
  function takeStartReason() { const r = S.startReason; S.startReason = null; return r || undefined; }

  function teardownMedia() {
    if (REC.rec) stopRecording();
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    clearTimeout(S.fallbackTimer); clearTimeout(S.discTimer); clearTimeout(S.retryTimer); clearTimeout(S.probeTimer); clearTimeout(S.startTimer);
    if (S.pc) { try { S.pc.close(); } catch { /* ignore */ } }
    S.pc = null; S.ctl = null; S.mv = null; S.rvfcToken++;
    const v = $('#video');
    if (v.srcObject) { v.srcObject = null; }
    if (S.audioEl) { S.audioEl.srcObject = null; }
    try { if (S.decoder && S.decoder.state !== 'closed') S.decoder.close(); } catch { /* ignore */ }
    try { if (S.audioDecoder && S.audioDecoder.state !== 'closed') S.audioDecoder.close(); } catch { /* ignore */ }
    S.decoder = null; S.audioDecoder = null; S.wsConfig = null;
    S.gotFrame = false; S.frameMeta.clear(); S.prevRtc = null; S.hostStats = null;
    releaseAll();
  }

  function firstFrame() {
    if (S.gotFrame) return;
    S.gotFrame = true;
    S.firstFrameAt = performance.now();
    S.watchFrom = S.firstFrameAt; S.frozenStep = 0;
    setTimeout(autoQuality, 1500);
    clearTimeout(S.startTimer);
    S.captureRetries = 0;
    if (S.transport === 'webrtc') rememberRtc(false); // direct works on this network
    updateTouchPad(); updateKeyPad();
    clearTimeout(S.fallbackTimer);
    hideOverlay();
    layout();
    if (!S.announced) {
      S.announced = true;
      toast(`Connected · ${S.transport === 'webrtc' ? 'direct (WebRTC)' : 'web stream (WebSocket)'}`);
      if (cfg('toolbar') !== 'hidden') showToolbar(4000);
    }
    if (S.reloadedNote) { toast(`Your PC was updated to ${S.reloadedNote}, so this page reloaded itself to match.`); S.reloadedNote = null; }
  }

  // ------------------------------------------------------------ WebRTC
  // Lowest latency: the PC marks each frame "show at once" and the browser adds no buffer of
  // its own. The other modes keep a little (or more) in hand against network hiccups.
  function bufferMs() { return { lowest: 0, balanced: 50, smooth: 160 }[latencyMode()]; }
  function applyBuffer(receiver) {
    try {
      if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = bufferMs();
      else if ('playoutDelayHint' in receiver) receiver.playoutDelayHint = bufferMs() / 1000;
    } catch { /* not supported */ }
  }

  async function startWebRTC(allowFallback) {
    teardownMedia();
    S.transport = 'webrtc'; S.remoteSet = false; S.pendingCandidates = [];
    showMedia('video');
    overlay('Connecting…', 'Opening a direct connection to your PC');
    send({ t: 'start', transport: 'webrtc', latency: latencyMode(), reason: takeStartReason() });
    resendPause();
    const pc = new RTCPeerConnection({ iceServers: (S.welcome && S.welcome.ice) || [], bundlePolicy: 'max-bundle' });
    S.pc = pc;
    const vt = pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });
    // Ask for the PC's chosen codec first. Automatic: HEVC (this browser only lists it when it
    // can decode it in hardware), then H.264, which every browser plays.
    try {
      const want = { H264: 'video/H264', H265: 'video/H265', VP9: 'video/VP9', AV1: 'video/AV1', VP8: 'video/VP8' };
      const pref = !S.stream.codec || S.stream.codec === 'auto' ? ['H265', 'H264'] : [S.stream.codec, 'H264', 'H265'];
      const order = [...pref, 'VP9', 'VP8', 'AV1'].map(k => want[k]).filter((v, i, a) => v && a.indexOf(v) === i);
      const caps = (RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities('video') || {}).codecs || [];
      const rank = c => { const i = order.indexOf(c.mimeType); return /rtx|red|fec/i.test(c.mimeType) ? 99 : i < 0 ? 50 : i; };
      if (caps.length && vt.setCodecPreferences) vt.setCodecPreferences([...caps].sort((a, b) => rank(a) - rank(b)));
    } catch { /* the PC still orders codecs itself */ }
    S.ctl = pc.createDataChannel('ctl', { ordered: true });
    S.mv = pc.createDataChannel('mv', { ordered: false, maxRetransmits: 0 });
    S.ctl.onmessage = e => { try { const m = JSON.parse(e.data); if (m.t === 'pong') onPong(m); } catch { /* ignore */ } };
    pc.ontrack = e => {
      if (S.pc !== pc) return;
      applyBuffer(e.receiver);
      if (e.track.kind === 'video') {
        // Picture and sound play in separate elements, so the picture is never held back for lip-sync.
        const v = $('#video');
        v.srcObject = new MediaStream([e.track]);
        v.muted = true;
        watchFrames();
        v.play().catch(() => {});
      } else {
        if (!S.audioEl) S.audioEl = new Audio();
        if (S.rtcSrc) { try { S.rtcSrc.disconnect(); } catch { /* gone */ } S.rtcSrc = null; }
        S.audioEl.srcObject = new MediaStream([e.track]);
        playSound();
        applyVolume();
      }
    };
    const kinds = new Set();
    pc.onicecandidate = e => {
      if (e.candidate && e.candidate.type) kinds.add(e.candidate.type);
      send({ t: 'signal', data: { candidate: e.candidate ? e.candidate.toJSON() : null } });
    };
    pc.onconnectionstatechange = () => {
      if (S.pc !== pc) return;
      const st = pc.connectionState;
      clearTimeout(S.discTimer);
      if ((st === 'failed' || st === 'closed') && (!S.ws || S.ws.readyState !== 1)) {
        // The page's own connection is down too: start over once it is back.
        teardownMedia();
        if (!S.intentional && !S.kicked) showOffline();
        return;
      }
      if (st === 'failed') {
        if (allowFallback) { rememberRtc(true); toast('No direct path to your PC; streaming through the web connection instead.'); startWsMode(); }
        else overlay('Could not connect directly', 'Your PC and this device could not find a direct path. Switch "Connection type" to Auto or WebSocket in settings, or add a TURN server on the PC.', false, [['Retry', restartTransport], ['Use WebSocket', () => { prefs.transport = 'websocket'; savePrefs(); restartTransport(); }]]);
      } else if (st === 'disconnected') {
        S.discTimer = setTimeout(() => { if (S.pc === pc && pc.connectionState !== 'connected') restartTransport(); }, 4000);
      }
    };
    if (allowFallback) {
      S.fallbackTimer = setTimeout(() => {
        if (S.pc === pc && !S.gotFrame) { rememberRtc(true); toast('Direct connection is taking too long; switching to the web stream.'); startWsMode(); }
      }, 6000);
      // A public address normally turns up within a fraction of a second. None after 2.5 s on a
      // page opened from outside means the network blocks direct connections: don't wait.
      if (remotePage()) {
        S.probeTimer = setTimeout(() => {
          if (S.pc === pc && !S.gotFrame && pc.connectionState !== 'connected' && !kinds.has('srflx') && !kinds.has('relay')) {
            rememberRtc(true);
            toast('This network blocks direct connections; streaming through the web connection instead.');
            startWsMode();
          }
        }, 2500);
      }
    }
    try {
      await pc.setLocalDescription(await pc.createOffer());
      send({ t: 'signal', data: { sdp: { type: 'offer', sdp: pc.localDescription.sdp } } });
    } catch (e) {
      if (allowFallback) startWsMode(); else overlay('Could not start the stream', e.message, false, [['Retry', restartTransport]]);
    }
  }

  async function onSignal(data) {
    const pc = S.pc;
    if (!pc || !data) return;
    try {
      if (data.sdp && data.sdp.type === 'answer') {
        await pc.setRemoteDescription(data.sdp);
        S.remoteSet = true;
        for (const c of S.pendingCandidates) pc.addIceCandidate(c).catch(() => {});
        S.pendingCandidates = [];
      } else if (data.candidate) {
        if (!S.remoteSet) S.pendingCandidates.push(data.candidate);
        else await pc.addIceCandidate(data.candidate).catch(() => {});
      }
    } catch (e) { console.warn('signal', e); }
  }

  // WebRTC sound. Browsers only allow sound after a click or tap, so if that hasn't
  // happened (e.g. the page reconnected on its own) a "Tap to turn sound on" button appears.
  async function playSound() {
    const a = S.audioEl;
    if (!a || !a.srcObject) return;
    const want = cfg('sound') !== false;
    a.muted = !want || !!S.rtcSrc;
    if (!want) return;
    try { await a.play(); $('#unmute').hidden = true; } catch { $('#unmute').hidden = false; }
  }

  function watchFrames() {
    const v = $('#video');
    const token = ++S.rvfcToken;
    // Frame callbacks pause in background tabs, so normal playback events count too.
    const ready = () => { if (token === S.rvfcToken && v.videoWidth > 0) firstFrame(); };
    for (const ev of ['loadeddata', 'playing', 'resize']) v.addEventListener(ev, ready, { once: true });
    if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return;
    const cb = (now, md) => {
      if (token !== S.rvfcToken) return;
      firstFrame();
      if (md && md.captureTime > 0) {
        const lat = (md.expectedDisplayTime || now) - md.captureTime;
        if (lat > 0 && lat < 5000) { S.rtcLatSum += lat; S.rtcLatN++; }
      }
      v.requestVideoFrameCallback(cb);
    };
    v.requestVideoFrameCallback(cb);
  }

  // ------------------------------------------------------------ WebSocket + WebCodecs
  const DECODE = { H264: 'avc1.640034', H265: 'hvc1.1.6.L123.B0', VP9: 'vp09.00.51.08', AV1: 'av01.0.13M.08', VP8: 'vp8' };
  let decodable = null;
  async function decodableCodecs() {
    if (decodable) return decodable;
    const out = [];
    for (const [k, codec] of Object.entries(DECODE)) {
      try { if ((await VideoDecoder.isConfigSupported({ codec, optimizeForLatency: true })).supported) out.push(k); } catch { /* no */ }
    }
    decodable = out;
    return out;
  }

  async function startWsMode() {
    teardownMedia();
    S.transport = 'websocket'; S.needKey = true;
    showMedia('canvas');
    overlay('Connecting…', 'Starting the stream');
    const codecs = await decodableCodecs();
    if (!codecs.length) { overlay('This browser cannot decode video', 'Try Chrome or Edge, or switch the connection type to WebRTC.', false); return; }
    ensureAudio();
    send({ t: 'start', transport: 'websocket', codecs, latency: latencyMode(), reason: takeStartReason() });
    resendPause();
    armStartTimer(10000);
  }

  // No picture at all this long after asking for the stream: restart it by itself.
  function armStartTimer(ms) {
    clearTimeout(S.startTimer);
    S.startTimer = setTimeout(() => {
      if (S.gotFrame || S.transport !== 'websocket' || !S.ws || S.ws.readyState !== 1) return;
      if (document.hidden) { armStartTimer(5000); return; } // look again once the page is in view
      recoverStream();
    }, ms);
  }

  // Asks the PC for a keyframe (a fresh start for the decoder). While one is awaited the
  // request goes out again twice a second, so one lost on the way can't freeze the picture.
  function askKey(force) {
    const t = performance.now();
    if (!force && t - S.keyAskedAt < 500) return;
    S.keyAskedAt = t;
    send({ t: 'keyframe' });
  }

  function onWsConfig(m) {
    const prev = S.wsConfig;
    S.wsConfig = m;
    if (S.transport !== 'websocket') return;
    // Same codec and size (e.g. only the bitrate changed): the PC's encoder carries on with
    // its stream, so keep decoding instead of waiting for a keyframe.
    if (prev && S.decoder && S.decoder.state === 'configured' && prev.codecString === m.codecString && prev.width === m.width && prev.height === m.height) return;
    setupDecoder();
  }

  function setupDecoder() {
    try { if (S.decoder && S.decoder.state !== 'closed') S.decoder.close(); } catch { /* ignore */ }
    S.decoder = null;
    if (!S.wsConfig) return;
    const dec = new VideoDecoder({
      output: onDecoded,
      error: e => {
        console.warn('decoder', e);
        if (S.decoder !== dec) return;
        S.decoder = null; S.needKey = true;
        // A codec this device keeps failing to play: leave it out and restart with another.
        const t = performance.now(), codec = S.wsConfig && S.wsConfig.codec;
        S.decErrors = S.decErrors.filter(x => t - x < 30000);
        S.decErrors.push(t);
        if (S.decErrors.length >= 3 && codec && codec !== 'H264' && decodable && decodable.includes('H264')) {
          decodable = decodable.filter(c => c !== codec);
          S.decErrors = [];
          toast(`This device had trouble playing ${codec === 'H265' ? 'H.265' : codec} video, so the stream switched to H.264.`);
          restartTransport();
          return;
        }
        askKey(true);
      },
    });
    dec.configure({ codec: S.wsConfig.codecString, optimizeForLatency: true });
    S.decoder = dec;
    S.needKey = true;
    askKey(true);
  }

  // Frames waiting to be decoded before the page skips ahead to a fresh keyframe. A burst of
  // frames held up by the network decodes in a few milliseconds, so skipping early only
  // costs a big keyframe and a visible hitch.
  const DECODE_BACKLOG = { lowest: 8, balanced: 12, smooth: 24 };

  function onBinary(buf) {
    S.dataBytes += buf.byteLength;
    if (buf.byteLength < 14) return;
    const dv = new DataView(buf);
    const type = dv.getUint8(0), key = (dv.getUint8(1) & 1) === 1, seq = dv.getUint32(2, true), ts = dv.getFloat64(6, true);
    const payload = new Uint8Array(buf, 14);
    if (type === 1) {
      send({ t: 'ack', s: seq });
      S.wsBytes += buf.byteLength;
      if (S.transport !== 'websocket') return;
      if (!S.decoder || S.decoder.state === 'closed') { if (S.wsConfig) setupDecoder(); else return; }
      if (S.needKey && !key) { askKey(); return; }
      if (!key && S.decoder.decodeQueueSize > DECODE_BACKLOG[latencyMode()]) { S.needKey = true; S.clientDropped++; askKey(true); return; }
      if (key) S.keyFrames = (S.keyFrames || 0) + 1; // shown in the debug state only
      S.frameMeta.set(seq, { host: ts, recv: performance.now() });
      try {
        S.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: seq, data: payload }));
        if (key) S.needKey = false;
      } catch (e) { console.warn('decode', e); S.needKey = true; askKey(true); }
    } else if (type === 2) {
      const d = S.audioDecoder;
      if (d && d.state === 'configured' && cfg('sound') !== false && S.actx && S.actx.state === 'running') {
        try { d.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(ts * 1000), data: payload })); } catch { /* skip */ }
      }
    }
  }

  function onDecoded(frame) {
    const meta = S.frameMeta.get(frame.timestamp);
    S.frameMeta.delete(frame.timestamp);
    if (S.frameMeta.size > 240) S.frameMeta.clear();
    const c = $('#canvas');
    if (c.width !== frame.displayWidth || c.height !== frame.displayHeight) {
      c.width = frame.displayWidth; c.height = frame.displayHeight; S.ctx = null; layout();
    }
    if (!S.ctx) S.ctx = c.getContext('2d', { alpha: false, desynchronized: true });
    S.ctx.drawImage(frame, 0, 0);
    frame.close();
    S.wsFrames++;
    S.lastDecodedAt = performance.now();
    if (meta) {
      S.decodeSum += performance.now() - meta.recv; S.decodeN++;
      if (S.ping.synced) {
        const lat = epoch() - (meta.host - S.ping.offset);
        if (lat > -50 && lat < 10000) { S.latSum += Math.max(0, lat); S.latN++; }
      }
    }
    firstFrame();
  }

  function unlockAudio() { ensureAudio(); }
  function ensureAudio() {
    if (!S.actx) {
      try {
        S.actx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
        S.gain = S.actx.createGain();
        S.gain.connect(S.actx.destination);
        // Sound plays through mix (full level; recordings take it from here), then gain (volume, mute).
        S.mix = S.actx.createGain();
        S.mix.connect(S.gain);
        // Night mode: a compressor that evens out loud and quiet sounds.
        S.comp = S.actx.createDynamicsCompressor();
        S.comp.threshold.value = -32; S.comp.knee.value = 24; S.comp.ratio.value = 8; S.comp.attack.value = 0.004; S.comp.release.value = 0.3;
        S.comp.connect(S.gain);
        applyVolume();
      } catch { S.actx = null; }
    }
    if (S.actx && S.actx.state === 'suspended') S.actx.resume().catch(() => {});
  }

  function onAudioConfig(m) {
    if (S.transport !== 'websocket' || typeof AudioDecoder !== 'function') return;
    try { if (S.audioDecoder && S.audioDecoder.state !== 'closed') S.audioDecoder.close(); } catch { /* ignore */ }
    const d = new AudioDecoder({ output: playAudio, error: e => { console.warn('audio', e); S.audioDecoder = null; } });
    try { d.configure({ codec: 'opus', sampleRate: m.sampleRate, numberOfChannels: m.numberOfChannels }); } catch (e) { console.warn(e); return; }
    S.audioDecoder = d;
    ensureAudio();
    setTimeout(() => { if (S.actx && S.actx.state !== 'running' && cfg('sound') !== false) $('#unmute').hidden = false; }, 400);
  }

  function playAudio(data) {
    const ctx = S.actx;
    if (!ctx || ctx.state !== 'running') { data.close(); return; }
    const n = data.numberOfFrames, ch = data.numberOfChannels;
    const buf = ctx.createBuffer(ch, n, data.sampleRate);
    for (let i = 0; i < ch; i++) {
      const tmp = new Float32Array(n);
      try { data.copyTo(tmp, { planeIndex: i, format: 'f32-planar' }); } catch { /* leave silent */ }
      buf.copyToChannel(tmp, i);
    }
    data.close();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(S.mix || S.gain);
    const now = ctx.currentTime;
    const target = { lowest: 0.03, balanced: 0.07, smooth: 0.16 }[latencyMode()];
    if (S.nextAudio < now + 0.005 || S.nextAudio > now + target + 0.3) S.nextAudio = now + target;
    src.start(S.nextAudio);
    S.nextAudio += buf.duration;
  }

  $('#unmute').addEventListener('click', () => {
    ensureAudio();
    prefs.client.sound = true; savePrefs();
    playSound();
    $('#unmute').hidden = true;
    buildToolbar();
  });

  // ------------------------------------------------------------ ping, latency, stats
  function sendPing() {
    const id = ++S.ping.id, c = epoch();
    if (S.transport === 'webrtc' && S.ctl && S.ctl.readyState === 'open') S.ctl.send(JSON.stringify({ t: 'ping', id, c }));
    else send({ t: 'ping', id, c });
  }

  function onPong(m) {
    const rtt = epoch() - m.c;
    if (!(rtt >= 0 && rtt < 30000)) return;
    const offset = m.h - (m.c + rtt / 2);
    const s = S.ping.samples;
    s.push({ rtt, offset });
    if (s.length > 12) s.shift();
    S.ping.offset = s.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
    S.ping.synced = true;
    S.ping.rtt = rtt;
  }

  async function sampleStats() {
    if (!S.transport || (!S.pc && (!S.ws || S.ws.readyState !== 1))) return;
    const st = { transport: S.transport, ping: S.ping.rtt };
    const host = S.hostStats || {};
    if (S.transport === 'webrtc' && S.pc) {
      let rep;
      try { rep = await S.pc.getStats(); } catch { return; }
      const byId = new Map();
      let inV = null, inA = null, tr = null;
      rep.forEach(r => {
        byId.set(r.id, r);
        if (r.type === 'inbound-rtp' && r.kind === 'video') inV = r;
        if (r.type === 'inbound-rtp' && r.kind === 'audio') inA = r;
        if (r.type === 'transport') tr = r;
      });
      let pair = tr && tr.selectedCandidatePairId ? byId.get(tr.selectedCandidatePairId) : null;
      if (!pair) rep.forEach(r => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
      if (inV) {
        const t = performance.now();
        const p = S.prevRtc;
        const cur = {
          t, bytes: inV.bytesReceived + (inA ? inA.bytesReceived : 0), lost: inV.packetsLost || 0, recv: inV.packetsReceived || 0,
          jbd: inV.jitterBufferDelay || 0, jbe: inV.jitterBufferEmittedCount || 0, dec: inV.totalDecodeTime || 0, fd: inV.framesDecoded || 0,
          drop: inV.framesDropped || 0,
        };
        S.prevRtc = cur;
        if (!p || cur.fd > p.fd) S.rtcProgressAt = t; // for the frozen-picture watchdog
        if (p) {
          const dt = (t - p.t) / 1000;
          st.kbps = ((cur.bytes - p.bytes) * 8) / dt / 1000;
          S.dataBytes += Math.max(0, cur.bytes - p.bytes);
          const lost = cur.lost - p.lost, recv = cur.recv - p.recv;
          st.loss = recv + lost > 0 ? (Math.max(0, lost) / (recv + Math.max(0, lost))) * 100 : 0;
          st.bufferMs = cur.jbe > p.jbe ? ((cur.jbd - p.jbd) / (cur.jbe - p.jbe)) * 1000 : null;
          st.decodeMs = cur.fd > p.fd ? ((cur.dec - p.dec) / (cur.fd - p.fd)) * 1000 : null;
          st.dropped = cur.drop - p.drop;
        }
        st.fps = inV.framesPerSecond || 0;
        st.w = inV.frameWidth; st.h = inV.frameHeight;
        if (!S.gotFrame && inV.framesDecoded > 0 && $('#video').videoWidth > 0) firstFrame();
        st.codec = (byId.get(inV.codecId)?.mimeType || '').replace('video/', '');
        st.decoder = inV.decoderImplementation || '';
        st.jitter = inV.jitter != null ? inV.jitter * 1000 : null;
      }
      if (pair) {
        const lc = byId.get(pair.localCandidateId), rc = byId.get(pair.remoteCandidateId);
        if (lc && rc) st.route = lc.candidateType === 'relay' || rc.candidateType === 'relay' ? 'Relayed (TURN)' : (lc.candidateType === 'host' && rc.candidateType === 'host' ? 'Direct · local network' : 'Direct · internet');
        if (pair.currentRoundTripTime != null && st.ping == null) st.ping = pair.currentRoundTripTime * 1000;
      }
      if (S.rtcLatN) {
        st.latency = S.rtcLatSum / S.rtcLatN; st.latencyEst = false;
      } else if (st.ping != null) {
        st.latency = st.ping / 2 + (st.bufferMs || 0) + (st.decodeMs || 0) + (host.encodeMs || 4) + (st.fps ? 1000 / st.fps : 16) / 2;
        st.latencyEst = true;
      }
      S.rtcLatSum = 0; S.rtcLatN = 0;
    } else if (S.transport === 'websocket') {
      const c = $('#canvas');
      st.fps = S.wsFrames; st.kbps = (S.wsBytes * 8) / 1000;
      st.decodeMs = S.decodeN ? S.decodeSum / S.decodeN : null;
      st.latency = S.latN ? S.latSum / S.latN : null; st.latencyEst = false;
      st.w = c.width; st.h = c.height;
      st.codec = S.wsConfig ? S.wsConfig.codec : '';
      st.decoder = S.wsConfig ? S.wsConfig.codecString : '';
      st.route = S.welcome && S.welcome.secureTunnel ? 'Web connection · tunnel' : 'Web connection';
      st.dropped = S.clientDropped;
      st.loss = null;
      S.wsFrames = 0; S.wsBytes = 0; S.decodeSum = 0; S.decodeN = 0; S.latSum = 0; S.latN = 0; S.clientDropped = 0;
    }
    st.encodeMs = host.encodeMs; st.encoder = host.encoder; st.limit = host.limit; st.hostFps = host.fps;
    st.audio = host.audio; st.audioLevel = host.audioLevel;
    S.stats = st;
    // Skip the first seconds of a connection so start-up spikes don't squash the graph.
    if (S.gotFrame && performance.now() - S.firstFrameAt > 3000) {
      const h = S.history;
      h.ping.push(st.ping ?? null); h.lat.push(st.latency ?? null); h.fps.push(st.fps ?? null);
      for (const k of Object.keys(h)) if (h[k].length > 60) h[k].shift();
    }
    renderHud();
    renderToolbarStats();
    if (S.ping.id % 2 === 0) {
      send({ t: 'stats', s: {
        ping: round1(st.ping), latency: round1(st.latency), latencyEst: !!st.latencyEst, fps: round1(st.fps), kbps: Math.round(st.kbps || 0),
        loss: round1(st.loss), w: st.w, h: st.h, codec: st.codec, route: st.route, transport: st.transport, decodeMs: round1(st.decodeMs), bufferMs: round1(st.bufferMs),
      } });
    }
  }
  const round1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

  setInterval(sendPing, 1000);
  setInterval(sampleStats, 1000);

  // ------------------------------------------------------------ frozen-picture watchdog
  // The PC's own numbers say it is making frames, yet the picture hasn't changed for a few
  // seconds: recover by itself. First a new decoder and a fresh keyframe; then a full restart
  // of the stream (what switching modes does); if that keeps happening, a fresh capture of the
  // PC's screen as well. A still screen makes no new frames, so it never counts as frozen.
  const FROZEN = { key: 2500, restart: 6000 };
  function hostSending() {
    const h = S.hostStats;
    if (!h || performance.now() - S.hostStatsAt > 3000) return false;
    return S.transport === 'webrtc' ? (h.fps || 0) >= 2 : (h.fps || 0) >= 1 || (h.capFps || 0) >= 1;
  }
  setInterval(() => {
    const t = performance.now();
    const watching = S.gotFrame && !S.paused && S.ws && S.ws.readyState === 1 && !document.hidden && $('#overlay').classList.contains('gone')
      && (S.transport === 'websocket' || (S.transport === 'webrtc' && S.pc && S.pc.connectionState === 'connected'));
    const last = Math.max(S.watchFrom, S.transport === 'websocket' ? S.lastDecodedAt : S.rtcProgressAt);
    if (!watching || !hostSending() || t - last < FROZEN.key) { S.frozenStep = 0; return; }
    if (S.frozenStep === 0) {
      S.frozenStep = 1;
      if (S.transport === 'websocket') setupDecoder(); // a new decoder, which asks for a keyframe
      return;
    }
    if (t - last >= FROZEN.restart) recoverStream('The picture froze, so the stream is restarting.');
  }, 500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) S.watchFrom = performance.now(); });

  function recoverStream(note) {
    const t = performance.now();
    S.recoveries = S.recoveries.filter(x => t - x < 120000);
    const lastAt = S.recoveries.length ? S.recoveries[S.recoveries.length - 1] : -Infinity;
    if (S.recoveries.length >= 4 && t - lastAt < 20000) {
      // It keeps happening: keep trying, but only every 20 s.
      S.watchFrom = t;
      if (!S.gotFrame) armStartTimer(20000 - (t - lastAt));
      return;
    }
    const recapture = S.recoveries.length > 0; // the last restart didn't hold: capture afresh too
    S.recoveries.push(t);
    S.frozenStep = 0; S.watchFrom = t;
    if (note) toast(note);
    if (recapture) send({ t: 'recapture' });
    restartTransport('stuck');
  }

  // ------------------------------------------------------------ stats overlay
  const grade = (v, good, ok) => (v == null ? '' : v <= good ? 'good' : v <= ok ? 'warn' : 'bad');
  const fmt = (v, d = 0) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
  const mbps = k => (k == null ? '–' : (k / 1000).toFixed(k >= 10000 ? 0 : 1));

  function renderHud() {
    const hud = $('#stats');
    const mode = cfg('stats');
    if (mode === 'off' || !S.gotFrame) { hud.hidden = true; return; }
    hud.hidden = false;
    hud.className = `hud ${cfg('statsPosition') || 'top-left'} ${mode === 'full' ? 'full' : ''}`;
    const s = S.stats;
    const pingC = grade(s.ping, 40, 100), latC = grade(s.latency, 60, 130);
    const lat = `${s.latencyEst ? '~' : ''}${fmt(s.latency)}`;
    if (mode !== 'full') {
      hud.innerHTML = `<span class="m"><span class="k">ping</span><b class="${pingC}">${fmt(s.ping)}</b><span class="u">ms</span></span>
        <span class="m"><span class="k">latency</span><b class="${latC}">${lat}</b><span class="u">ms</span></span>
        <span class="m"><span class="k">fps</span><b>${fmt(s.fps)}</b></span>
        <span class="m"><span class="k">rate</span><b>${mbps(s.kbps)}</b><span class="u">Mb/s</span></span>`;
      return;
    }
    const row = (k, v, cls = '') => `<div><span>${k}</span><b class="${cls}">${v}</b></div>`;
    hud.innerHTML = `
      <div class="head">
        <div><span>Ping</span><b class="${pingC}">${fmt(s.ping)}<small>ms</small></b></div>
        <div><span>Latency${s.latencyEst ? ' (est.)' : ''}</span><b class="${latC}">${lat}<small>ms</small></b></div>
        <div><span>Frames</span><b>${fmt(s.fps)}<small>fps</small></b></div>
      </div>
      <canvas class="spark" width="560" height="88"></canvas>
      <div class="legend"><span><i class="sw a"></i>ping</span><span><i class="sw b"></i>latency</span><span class="r">60 s</span></div>
      <div class="rows">
        ${row('Bitrate', `${mbps(s.kbps)} Mb/s`)}
        ${row('Data used', fmtBytes(S.dataBytes))}
        ${row('Resolution', s.w ? `${s.w}×${s.h}` : '–')}
        ${row('Codec', esc(s.codec || '–'))}
        ${row('Packet loss', s.loss == null ? 'n/a' : `${fmt(s.loss, 1)}%`, grade(s.loss, 1, 4))}
        ${row('Jitter buffer', `${fmt(s.bufferMs)} ms`)}
        ${row('Decode', `${fmt(s.decodeMs, 1)} ms`)}
        ${row('Encode (PC)', `${fmt(s.encodeMs, 1)} ms`)}
        ${row('Dropped', String(s.dropped ?? 0))}
        ${row('Sound', s.audio === 'on' ? (cfg('sound') === false ? 'muted here' : `on · ${Math.round(Math.min(1, s.audioLevel || 0) * 100)}%`) : esc(s.audio || '–'))}
        ${row('Path', `${s.transport === 'webrtc' ? 'WebRTC' : 'WebSocket'}${s.route ? `, ${esc(s.route.replace(/^Direct · /, 'direct, ').replace(/^Web connection · /, '').toLowerCase())}` : ''}`)}
      </div>
      ${s.limit && s.limit !== 'none' ? `<div class="foot">Quality limited by ${esc(s.limit)}</div>` : ''}`;
    drawSpark(hud.querySelector('canvas'));
  }

  function drawSpark(cv) {
    if (!cv) return;
    const g = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    const all = [...S.history.ping, ...S.history.lat].filter(v => v != null);
    const max = Math.max(20, ...all) * 1.2;
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1;
    for (let i = 0; i <= 2; i++) { const y = Math.round((H - 1) * i / 2) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const css = getComputedStyle(document.documentElement);
    const line = (arr, color) => {
      g.beginPath();
      let started = false;
      arr.forEach((v, i) => {
        if (v == null) return;
        const x = (i / 59) * W, y = H - 3 - (v / max) * (H - 6);
        if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
      });
      g.strokeStyle = color; g.lineWidth = 2.5; g.lineJoin = 'round'; g.stroke();
    };
    line(S.history.lat, css.getPropertyValue('--accent-2').trim() || '#e5a50a');
    line(S.history.ping, css.getPropertyValue('--accent').trim() || '#3a7afe');
    g.fillStyle = 'rgba(255,255,255,.4)'; g.font = '19px ui-monospace, Consolas, monospace';
    g.fillText(`${Math.round(max)} ms`, 6, 22);
  }

  function renderToolbarStats() {
    const box = $('#toolbar .tb-stats');
    if (!box) return;
    const s = S.stats;
    box.innerHTML = `<span title="Ping: network round trip"><b class="${grade(s.ping, 40, 100)}">${fmt(s.ping)}</b> ms</span>
      <span title="Latency: from the PC's screen to yours"><b class="${grade(s.latency, 60, 130)}">${s.latencyEst ? '~' : ''}${fmt(s.latency)}</b> ms</span>
      <span class="opt" title="Frames per second"><b>${fmt(s.fps)}</b> fps</span>`;
  }

  // ------------------------------------------------------------ settings applied in the browser
  function applyClientSettings() {
    applyLook();
    const stage = $('#stage');
    stage.classList.toggle('no-smooth', cfg('smoothing') === false);
    applyToolbarPlace();
    applyPin();
    updateCursorStyle();
    layout();
    renderHud();
    if (S.pc) for (const r of S.pc.getReceivers()) applyBuffer(r);
    applyVolume();
    applyPicture();
    updateTouchPad(); updateKeyPad(); applyTpLayout();
  }

  function updateCursorStyle() {
    const stage = $('#stage');
    const dot = $('#cursor');
    const lc = cfg('localCursor');
    const touchpad = isTouch && cfg('touchMode') === 'touchpad';
    stage.classList.toggle('hide-cursor', !isTouch && lc !== 'arrow');
    dot.classList.toggle('arrow', touchpad);
    dot.hidden = !(touchpad || (!isTouch && lc === 'dot'));
  }

  // ------------------------------------------------------------ picture size and zoom
  function mediaEl() { return S.transport === 'websocket' ? $('#canvas') : $('#video'); }
  function showMedia(which) {
    $('#video').hidden = which !== 'video';
    $('#canvas').hidden = which !== 'canvas';
    S.view.zoom = 1;
  }
  function mediaSize() {
    if (S.transport === 'websocket') { const c = $('#canvas'); return [c.width, c.height]; }
    const v = $('#video'); return [v.videoWidth, v.videoHeight];
  }

  function layout() {
    const el = mediaEl();
    const [w, h] = mediaSize();
    if (!w || !h) return;
    const pad = pinnedSpace(), at = toolbarAt();
    const padT = ['bottom', 'left', 'right'].includes(at) ? 0 : pad, padB = at === 'bottom' ? pad : 0;
    const padL = at === 'left' ? pad : 0, padR = at === 'right' ? pad : 0;
    const vw = innerWidth - padL - padR, vh = innerHeight - padT - padB;
    const mode = cfg('scaleMode');
    const s = mode === 'fill' ? Math.max(vw / w, vh / h) : mode === 'native' ? 1 / (devicePixelRatio || 1) : Math.min(vw / w, vh / h);
    const V = S.view;
    const W = w * s * V.zoom, H = h * s * V.zoom;
    if (V.zoom === 1 && mode !== 'native') { V.left = padL + (vw - W) / 2; V.top = padT + (vh - H) / 2; } else {
      V.left = W <= vw ? padL + (vw - W) / 2 : clamp(V.left, padL + vw - W, padL);
      V.top = H <= vh ? padT + (vh - H) / 2 : clamp(V.top, padT + vh - H, padT);
    }
    V.W = W; V.H = H;
    el.style.width = `${W}px`;
    el.style.height = `${H}px`;
    el.style.transform = `translate(${V.left}px, ${V.top}px)`;
    if (isTouch && cfg('touchMode') === 'touchpad') placeCursor();
  }
  addEventListener('resize', layout);
  $('#video').addEventListener('resize', layout);
  $('#video').addEventListener('loadedmetadata', layout);

  function norm(cx, cy) {
    const V = S.view;
    if (!V.W) return null;
    return { x: clamp((cx - V.left) / V.W, 0, 1), y: clamp((cy - V.top) / V.H, 0, 1) };
  }
  function placeCursor() {
    const V = S.view;
    const x = V.left + S.cursor.x * V.W, y = V.top + S.cursor.y * V.H;
    $('#cursor').style.transform = `translate(${x}px, ${y}px)`;
  }
  // When zoomed in on a phone, keep the cursor in view.
  function followCursor() {
    const V = S.view;
    if (V.zoom <= 1) return;
    const x = V.left + S.cursor.x * V.W, y = V.top + S.cursor.y * V.H;
    const mx = innerWidth * 0.18, my = innerHeight * 0.18;
    let moved = false;
    if (x < mx) { V.left += mx - x; moved = true; } else if (x > innerWidth - mx) { V.left -= x - (innerWidth - mx); moved = true; }
    if (y < my) { V.top += my - y; moved = true; } else if (y > innerHeight - my) { V.top -= y - (innerHeight - my); moved = true; }
    if (moved) layout();
  }

  // ------------------------------------------------------------ sending input
  function sendInput(ev, fast = false) {
    if (!S.control || !S.gotFrame) return;
    const ch = fast ? S.mv : S.ctl;
    if (S.transport === 'webrtc' && ch && ch.readyState === 'open') ch.send(JSON.stringify(ev));
    else send({ t: 'input', e: ev });
  }
  function releaseAll() {
    if (S.pressed.size || S.buttons.size) {
      for (const c of S.pressed) sendInput(['k', c, 0]);
      for (const b of S.buttons) sendInput(['b', b, 0]);
    }
    S.pressed.clear(); S.buttons.clear();
    kcRelease();
  }
  const active = () => !$('#stream').hidden && S.gotFrame && $('#overlay').classList.contains('gone');
  const uiTarget = t => t && t.closest && t.closest('#toolbar, #pop, #panel, #overlay, #unmute, #tpad, #tp-edit');

  // keyboard
  // Shortcuts as you know them: on a PC, a Mac keyboard's ⌘ works as Ctrl. On a Mac, a PC keyboard's
  // left Ctrl works as ⌘ and its Windows key as Control (right Ctrl stays Control, for the Terminal).
  const mapCode = code => {
    if (macHost) {
      if (!cfg('ctrlAsCmd')) return code;
      return code === 'ControlLeft' ? 'MetaLeft' : code === 'MetaLeft' || code === 'MetaRight' ? 'ControlLeft' : code;
    }
    if (cfg('metaAsCtrl') && (code === 'MetaLeft' || code === 'MetaRight')) return code === 'MetaLeft' ? 'ControlLeft' : 'ControlRight';
    return code;
  };
  addEventListener('keydown', e => {
    if (S.kcBinding || S.hkBinding) return; // the next key is being picked as a keybind or shortcut
    if (!active()) return;
    if (PAUSE.swallow === e.timeStamp) { e.preventDefault(); return; }
    if (runHotkey(e)) return;
    if (e.ctrlKey && e.altKey && e.shiftKey) {
      if (e.code === 'KeyM') { e.preventDefault(); toggleToolbar(); return; }
      if (e.code === 'KeyG') { e.preventDefault(); if (!e.repeat) toggleKeyController(); return; }
      if (e.code === 'KeyS') { e.preventDefault(); cycleStats(); return; }
      if (e.code === 'KeyF') { e.preventDefault(); toggleFullscreen(); return; }
      if (e.code === 'KeyP') { e.preventDefault(); screenshot(); return; }
      if (e.code === 'KeyR') { e.preventDefault(); if (!e.repeat) toggleRecording(); return; }
    }
    const t = e.target instanceof Element ? e.target : null;
    if (t && t !== document.body && t.id !== 'kbd' && (t.closest('#panel, #pop') || /INPUT|TEXTAREA|SELECT/.test(t.tagName))) return;
    if (t && t.id === 'kbd' && (!e.code || e.key === 'Unidentified' || e.keyCode === 229 || S.composing)) return;
    if (!e.code) return;
    if (kcActive() && kcKey(e)) return;
    e.preventDefault();
    // AltGr arrives as left Ctrl plus right Alt. A Mac needs only the Option key, or "@" becomes a shortcut.
    if (macHost && e.key === 'AltGraph') for (const c of ['MetaLeft', 'ControlLeft']) if (S.pressed.delete(c)) sendInput(['k', c, 0]);
    const code = mapCode(e.code);
    const paste = macHost ? S.pressed.has('MetaLeft') || S.pressed.has('MetaRight') : e.ctrlKey || (cfg('metaAsCtrl') && e.metaKey);
    if (code === 'KeyV' && paste && !e.altKey && !e.repeat && cfg('clipboardSync') !== false && navigator.clipboard && navigator.clipboard.readText) {
      pasteThenSend();
      return;
    }
    S.pressed.add(code);
    sendInput(['k', code, 1]);
  }, true);
  addEventListener('keyup', e => {
    if (KC.held.has(e.code)) { e.preventDefault(); KC.held.delete(e.code); kcPush(); return; }
    // Mac browsers don't say when a key goes up while ⌘ is held, so letting go of ⌘ lets go of the rest.
    if (isMac && /^Meta/.test(e.code)) for (const c of [...S.pressed]) if (!/^(Control|Shift|Alt|Meta)/.test(c)) { S.pressed.delete(c); sendInput(['k', c, 0]); }
    const code = mapCode(e.code);
    if (!S.pressed.has(code)) return;
    e.preventDefault();
    S.pressed.delete(code);
    sendInput(['k', code, 0]);
  }, true);
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

  async function pasteThenSend() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) { send({ t: 'clipboard', text: text.slice(0, 100000) }); await sleep(80); }
    } catch { /* no permission: just send the keys */ }
    sendInput(['k', 'KeyV', 1]);
    sendInput(['k', 'KeyV', 0]);
  }

  // phone / tablet keyboard
  const kbd = $('#kbd');
  const resetKbd = () => { kbd.value = '  '; try { kbd.setSelectionRange(2, 2); } catch { /* ignore */ } };
  resetKbd();
  kbd.addEventListener('compositionstart', () => { S.composing = true; });
  kbd.addEventListener('compositionend', e => { S.composing = false; if (e.data) sendInput(['t', e.data]); resetKbd(); });
  kbd.addEventListener('input', e => {
    if (S.composing || e.isComposing) return;
    const t = e.inputType || '';
    if (t === 'deleteContentBackward') sendInput(['c', ['Backspace']]);
    else if (t === 'deleteContentForward') sendInput(['c', ['Delete']]);
    else if (t === 'insertLineBreak' || t === 'insertParagraph') sendInput(['c', ['Enter']]);
    else if (e.data) sendInput(['t', e.data]);
    else if (t === 'insertFromPaste') { const v = kbd.value.trim(); if (v) sendInput(['t', v]); }
    resetKbd();
  });

  // mouse
  const stage = $('#stage');
  // 'pointerrawupdate' arrives as soon as the mouse moves instead of once per screen refresh,
  // which takes up to a frame off the cursor's delay. Plain mousemove where it isn't offered.
  const rawMoves = 'onpointerrawupdate' in window;
  stage.addEventListener(rawMoves ? 'pointerrawupdate' : 'mousemove', e => {
    if (!active() || (rawMoves && e.pointerType !== 'mouse')) return;
    if (document.pointerLockElement === stage) {
      if (kcMouse()) { KC.hist.push([performance.now(), e.movementX, e.movementY]); return; }
      S.rel.x += e.movementX; S.rel.y += e.movementY;
      const dx = Math.trunc(S.rel.x), dy = Math.trunc(S.rel.y);
      if (dx || dy) { S.rel.x -= dx; S.rel.y -= dy; sendInput(['m', dx, dy], true); }
      return;
    }
    nearToolbar(e.clientX, e.clientY);
    if (cfg('mouseMode') === 'relative') return;
    if (cfg('scaleMode') === 'native' && (S.view.W > innerWidth || S.view.H > innerHeight)) {
      if (S.view.W > innerWidth) S.view.left = -(e.clientX / innerWidth) * (S.view.W - innerWidth);
      if (S.view.H > innerHeight) S.view.top = -(e.clientY / innerHeight) * (S.view.H - innerHeight);
      layout();
    }
    const p = norm(e.clientX, e.clientY);
    if (!p) return;
    S.cursor = p;
    sendInput(['a', r5(p.x), r5(p.y)], true);
    if (cfg('localCursor') === 'dot') $('#cursor').style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  });
  stage.addEventListener('mousedown', e => {
    if (!active() || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents)) return;
    closePop();
    e.preventDefault();
    if (cfg('mouseMode') === 'relative' && document.pointerLockElement !== stage) { lockPointer(); return; }
    if (kcMouse() && document.pointerLockElement !== stage) { lockPointer(); return; }
    if (kcActive()) {
      const code = `Mouse${e.button}`;
      if (kcBound(code)) { KC.held.add(code); kcPush(); return; }
      if (cfg('keyControllerPass') === false) return;
    }
    S.buttons.add(e.button);
    if (document.pointerLockElement === stage) sendInput(['b', e.button, 1]);
    else { const p = norm(e.clientX, e.clientY); if (p) sendInput(['b', e.button, 1, r5(p.x), r5(p.y)]); }
  });
  addEventListener('mouseup', e => {
    if (KC.held.delete(`Mouse${e.button}`)) { kcPush(); return; }
    if (!S.buttons.has(e.button)) return;
    S.buttons.delete(e.button);
    if (document.pointerLockElement === stage) sendInput(['b', e.button, 0]);
    else { const p = norm(e.clientX, e.clientY); sendInput(p ? ['b', e.button, 0, r5(p.x), r5(p.y)] : ['b', e.button, 0]); }
  });
  stage.addEventListener('contextmenu', e => e.preventDefault());
  stage.addEventListener('auxclick', e => e.preventDefault());
  stage.addEventListener('wheel', e => {
    if (!active()) return;
    e.preventDefault();
    if (kcActive() && kcWheel(e.deltaY)) return;
    const mult = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
    const speed = Number(cfg('scrollSpeed')) || 1;
    const inv = cfg('invertScroll') ? -1 : 1;
    S.wheel.y += -e.deltaY * mult * 1.2 * speed * inv;
    S.wheel.x += e.deltaX * mult * 1.2 * speed * inv;
    queueWheel();
  }, { passive: false });
  function queueWheel() {
    if (S.wheel.pending) return;
    S.wheel.pending = true;
    setTimeout(() => { // batches a burst of wheel events (rAF would stall in background tabs)
      S.wheel.pending = false;
      const y = Math.trunc(S.wheel.y), x = Math.trunc(S.wheel.x);
      if (y) { S.wheel.y -= y; sendInput(['w', y]); }
      if (x) { S.wheel.x -= x; sendInput(['h', x]); }
    }, 8);
  }

  function lockPointer() {
    try {
      const p = stage.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { stage.requestPointerLock(); } catch { /* ignore */ } });
    } catch { try { stage.requestPointerLock(); } catch { /* ignore */ } }
  }
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === stage;
    const hint = $('#lock-hint');
    hint.hidden = !locked;
    if (locked) { hint.style.animation = 'none'; void hint.offsetWidth; hint.style.animation = ''; }
    if (!locked) for (const b of [...S.buttons]) { sendInput(['b', b, 0]); S.buttons.delete(b); }
    if (!locked) kcUnlock();
  });

  // touch
  const T = { pts: new Map(), start: 0, moved: false, lastTapEnd: 0, lastTapPos: null, dragging: false, longTimer: null, maxPts: 0,
    pinch: null, mode: null, lastMid: null, scrollY: 0, scrollX: 0, startPos: null, directDown: false };
  const tp = t => ({ x: t.clientX, y: t.clientY });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const click = (btn, x, y) => { sendInput(['b', btn, 1, r5(x), r5(y)]); sendInput(['b', btn, 0, r5(x), r5(y)]); };

  stage.addEventListener('touchstart', e => {
    if (!active()) return;
    e.preventDefault();
    closePop();
    for (const t of e.changedTouches) T.pts.set(t.identifier, tp(t));
    const n = T.pts.size;
    T.maxPts = Math.max(T.maxPts, n);
    if (n === 1) {
      const p = [...T.pts.values()][0];
      T.start = performance.now(); T.moved = false; T.startPos = p; T.mode = null; T.directDown = false;
      const direct = cfg('touchMode') === 'direct';
      if (direct) {
        const q = norm(p.x, p.y);
        if (q) { S.cursor = q; sendInput(['a', r5(q.x), r5(q.y)], true); }
      } else if (T.start - T.lastTapEnd < 320 && T.lastTapPos && dist(p, T.lastTapPos) < 40) {
        T.dragging = true;
        sendInput(['b', 0, 1, r5(S.cursor.x), r5(S.cursor.y)]);
      }
      clearTimeout(T.longTimer);
      T.longTimer = setTimeout(() => {
        if (T.moved || T.pts.size !== 1 || T.dragging || T.directDown) return;
        click(2, S.cursor.x, S.cursor.y);
        T.longFired = true;
        if (navigator.vibrate) navigator.vibrate(15);
      }, 550);
      T.longFired = false;
    } else if (n === 2) {
      clearTimeout(T.longTimer);
      const [a, b] = [...T.pts.values()];
      T.pinch = { d: dist(a, b), zoom: S.view.zoom };
      T.lastMid = mid(a, b);
      T.mode = null; T.scrollY = 0; T.scrollX = 0;
    }
  }, { passive: false });

  stage.addEventListener('touchmove', e => {
    if (!active()) return;
    e.preventDefault();
    const prev = new Map(T.pts);
    for (const t of e.changedTouches) if (T.pts.has(t.identifier)) T.pts.set(t.identifier, tp(t));
    const n = T.pts.size;
    if (n === 1) {
      const [id, p] = [...T.pts.entries()][0];
      const before = prev.get(id) || p;
      if (dist(p, T.startPos) > 8) { T.moved = true; clearTimeout(T.longTimer); }
      if (cfg('touchMode') === 'direct') {
        if (!T.moved) return;
        const q = norm(p.x, p.y);
        if (!q) return;
        if (!T.directDown) { const s0 = norm(T.startPos.x, T.startPos.y); T.directDown = true; sendInput(['b', 0, 1, r5(s0.x), r5(s0.y)]); }
        S.cursor = q;
        sendInput(['a', r5(q.x), r5(q.y)], true);
      } else {
        const V = S.view;
        if (!V.W) return;
        const sens = 1.25 / V.zoom;
        S.cursor.x = clamp(S.cursor.x + ((p.x - before.x) * sens) / (V.W / V.zoom), 0, 1);
        S.cursor.y = clamp(S.cursor.y + ((p.y - before.y) * sens) / (V.H / V.zoom), 0, 1);
        sendInput(['a', r5(S.cursor.x), r5(S.cursor.y)], true);
        followCursor();
        placeCursor();
      }
    } else if (n === 2 && T.pinch) {
      const [a, b] = [...T.pts.values()];
      const m = mid(a, b);
      const d = dist(a, b);
      if (!T.mode) {
        if (Math.abs(d - T.pinch.d) > 28) T.mode = 'pinch';
        else if (dist(m, T.lastMid) > 6) T.mode = 'scroll';
      }
      if (T.mode === 'pinch') {
        const V = S.view;
        const z = clamp(T.pinch.zoom * (d / T.pinch.d), 1, 5);
        const u = (m.x - V.left) / V.W, v = (m.y - V.top) / V.H;
        V.zoom = z;
        const [w, h] = mediaSize();
        const mode = cfg('scaleMode');
        const s = mode === 'fill' ? Math.max(innerWidth / w, innerHeight / h) : mode === 'native' ? 1 / (devicePixelRatio || 1) : Math.min(innerWidth / w, innerHeight / h);
        const W = w * s * z, H = h * s * z;
        V.left = m.x - u * W + (m.x - T.lastMid.x);
        V.top = m.y - v * H + (m.y - T.lastMid.y);
        layout();
        T.moved = true;
      } else if (T.mode === 'scroll') {
        const speed = Number(cfg('scrollSpeed')) || 1;
        const inv = cfg('invertScroll') ? -1 : 1;
        T.scrollY += (m.y - T.lastMid.y) * 3 * speed * inv;
        T.scrollX += -(m.x - T.lastMid.x) * 3 * speed * inv;
        const y = Math.trunc(T.scrollY / 10) * 10, x = Math.trunc(T.scrollX / 10) * 10;
        if (y) { T.scrollY -= y; sendInput(['w', y]); }
        if (x) { T.scrollX -= x; sendInput(['h', x]); }
        T.moved = true;
      }
      T.lastMid = m;
    }
  }, { passive: false });

  const touchEnd = e => {
    if (!active()) { T.pts.clear(); return; }
    e.preventDefault();
    for (const t of e.changedTouches) T.pts.delete(t.identifier);
    if (T.pts.size > 0) return;
    clearTimeout(T.longTimer);
    const dur = performance.now() - T.start;
    const direct = cfg('touchMode') === 'direct';
    if (T.maxPts >= 3 && !T.moved) toggleToolbar();
    else if (T.maxPts === 2 && !T.moved && dur < 350) click(2, S.cursor.x, S.cursor.y);
    else if (T.maxPts === 1) {
      if (T.dragging) { sendInput(['b', 0, 0, r5(S.cursor.x), r5(S.cursor.y)]); T.dragging = false; T.lastTapEnd = 0; }
      else if (T.directDown) { sendInput(['b', 0, 0, r5(S.cursor.x), r5(S.cursor.y)]); T.directDown = false; }
      else if (!T.moved && !T.longFired && dur < 300) {
        click(0, S.cursor.x, S.cursor.y);
        T.lastTapEnd = performance.now();
        T.lastTapPos = T.startPos;
      }
    }
    T.maxPts = 0; T.pinch = null; T.mode = null;
    if (direct && S.view.zoom > 1) layout();
  };
  stage.addEventListener('touchend', touchEnd, { passive: false });
  stage.addEventListener('touchcancel', touchEnd, { passive: false });

  // ------------------------------------------------------------ toolbar
  // ------------------------------------------------------------ make it yours (Settings: Look, Toolbar, Profiles)
  // Each device can recolour the page, rearrange and re-icon the toolbar, add its own buttons and
  // shortcuts, move the on-screen controller, and keep all of it in profiles that switch by
  // themselves while a chosen game is in front on the PC. It all lives in this browser (prefs).

  // ---- toolbar items, in their default order (custom buttons join as "btn:<id>")
  const TB_ITEMS = [
    { id: 'name', label: 'Name and logo' },
    { id: 'sep1', label: 'Divider', sep: true },
    { id: 'numbers', label: 'Ping, latency and fps' },
    { id: 'sep2', label: 'Divider', sep: true },
    { id: 'quality', label: 'Quality', icon: 'gauge' },
    { id: 'display', label: 'Switch screen', icon: 'monitor', when: () => S.displays.length > 1 },
    { id: 'keyboard', label: 'On-screen keyboard', icon: 'keyboard', title: 'Keyboard', when: () => isTouch },
    { id: 'keys', label: 'Special keys', icon: 'command' },
    { id: 'pads', label: 'Controllers', icon: 'gamepad', when: () => !!(S.controllers && S.controllers.allowed && S.control), on: () => [...PADS.values()].some(p => p.player) },
    { id: 'cover', label: 'What the PC\'s monitor shows', icon: 'eyeoff', when: () => !!(S.cover && S.cover.allow), on: () => S.cover.mode !== 'normal' && !S.cover.peek },
    { id: 'clipboard', label: 'Clipboard and typing', icon: 'clipboard' },
    { id: 'mouse', label: 'Lock mouse for games', icon: () => (cfg('mouseMode') === 'relative' ? 'lock' : 'mouse'), when: () => !isTouch, on: () => cfg('mouseMode') === 'relative', title: () => (cfg('mouseMode') === 'relative' ? 'Mouse locked for games (click to unlock)' : 'Lock mouse for games') },
    { id: 'sound', label: 'Sound and volume', icon: () => (cfg('sound') !== false ? 'volume' : 'mute'), on: () => cfg('sound') === false },
    { id: 'capture', label: 'Screenshot, clip, picture-in-picture', icon: () => (REC.rec ? 'rec' : 'camera'), title: () => (REC.rec ? 'Recording: stop it here' : 'Screenshot, record a clip, picture-in-picture') },
    { id: 'stats', label: 'Stats overlay', icon: 'activity', on: () => cfg('stats') !== 'off', title: 'Stats overlay (Ctrl+Alt+Shift+S)' },
    { id: 'fullscreen', label: 'Full screen', icon: () => (document.fullscreenElement ? 'shrink' : 'expand'), title: 'Full screen (Ctrl+Alt+Shift+F)' },
    { id: 'profiles', label: 'Profiles', icon: 'layers', when: () => profileList().length > 1, title: () => `Profile: ${activeProfile().name}` },
    macHost ? { id: 'pcpower', label: 'Unfreeze and restart', icon: 'restart', when: () => S.control }
      : { id: 'pcpower', label: 'PC power and fixes', icon: 'restart', when: () => S.control, title: 'Restart or sleep this PC' },
    { id: 'settings', label: 'Settings', icon: 'sliders', locked: true },
    { id: 'pin', label: 'Keep the toolbar open', icon: 'pin', on: () => pinned(), title: () => (pinned() ? 'Toolbar kept open (click to let it hide)' : 'Keep the toolbar open') },
    { id: 'sep3', label: 'Divider', sep: true },
    { id: 'power', label: 'Disconnect and sign out', icon: 'power', danger: true, title: 'Disconnect' },
  ];
  const TB_POP = ['quality', 'display', 'keys', 'clipboard', 'power', 'pcpower', 'cover', 'pads', 'sound', 'capture', 'profiles'];
  const val = v => (typeof v === 'function' ? v() : v);
  const listOf = k => (Array.isArray(cfg(k)) ? cfg(k).filter(x => typeof x === 'string') : []);
  const objOf = k => { const v = cfg(k); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
  const buttons = () => (Array.isArray(cfg('buttons')) ? cfg('buttons').filter(b => b && typeof b === 'object' && typeof b.id === 'string') : []);
  const tbIcons = () => objOf('tbIcons');
  const tbHidden = id => id !== 'settings' && listOf('tbHidden').includes(id);
  function toolbarAt() { const v = cfg('toolbar'); return ['top', 'bottom', 'left', 'right', 'hidden'].includes(v) ? v : 'top'; }

  function tbOrder() {
    const btnIds = buttons().map(b => `btn:${b.id}`);
    const known = new Set([...TB_ITEMS.map(i => i.id), ...btnIds]);
    const out = [];
    for (const id of listOf('tbOrder')) if (known.has(id) && !out.includes(id)) out.push(id);
    // Items added since the order was saved go after the item they follow by default; buttons before Settings.
    TB_ITEMS.forEach((it, i) => {
      if (out.includes(it.id)) return;
      const prev = TB_ITEMS.slice(0, i).reverse().find(p => out.includes(p.id));
      out.splice(prev ? out.indexOf(prev.id) + 1 : 0, 0, it.id);
    });
    for (const id of btnIds) if (!out.includes(id)) out.splice(out.indexOf('settings'), 0, id);
    return out;
  }

  function tbItemHtml(id) {
    if (tbHidden(id)) return '';
    if (id.startsWith('btn:')) {
      const b = buttons().find(x => `btn:${x.id}` === id);
      if (!b) return '';
      return `<button class="tb-btn" data-btn="${esc(b.id)}" title="${esc(b.name || 'Button')}${b.hotkey ? ` (${esc(comboText(b.hotkey))})` : ''}">${icon(b.icon || 'star')}</button>`;
    }
    const it = TB_ITEMS.find(x => x.id === id);
    if (!it || (it.when && !it.when())) return '';
    if (it.sep) return '<div class="tb-sep"></div>';
    if (id === 'name') return `<div class="tb-name"><img src="icon.png" alt=""><span>${esc((S.welcome && S.welcome.appName) || 'Beam Remote')}</span>${S.control ? '' : '<em class="badge">View only</em>'}</div>`;
    if (id === 'numbers') return '<div class="tb-stats"></div>';
    const cls = ['tb-btn', it.on && it.on() ? 'on' : '', it.danger ? 'danger' : '', id === 'capture' && REC.rec ? 'rec' : ''].filter(Boolean).join(' ');
    return `<button class="${cls}" data-act="${id}" title="${esc(val(it.title) || it.label)}">${icon(tbIcons()[id] || val(it.icon))}</button>`;
  }

  function applyToolbarPlace() {
    const at = toolbarAt(), align = cfg('tbAlign'), size = cfg('tbSize');
    const tb = $('#toolbar'), edge = $('#edge');
    for (const el of [tb, edge]) {
      el.classList.remove('bottom', 'left', 'right', 'a-start', 'a-end', 'sz-small', 'sz-large');
      if (['bottom', 'left', 'right'].includes(at)) el.classList.add(at);
      if (align === 'start' || align === 'end') el.classList.add(`a-${align}`);
    }
    if (size === 'small' || size === 'large') tb.classList.add(`sz-${size}`);
    edge.classList.toggle('touch', isTouch);
    edge.hidden = at === 'hidden';
  }

  function toggleMouseLock() {
    setClient('mouseMode', cfg('mouseMode') === 'relative' ? 'absolute' : 'relative');
    if (cfg('mouseMode') === 'relative') toast('Click the picture to lock the mouse. Press Esc to release it.');
    else if (document.pointerLockElement) document.exitPointerLock();
  }

  // Several settings at once (undefined removes one), then everything is redrawn once.
  function setClients(changes) {
    for (const [k, v] of Object.entries(changes)) { if (v === undefined) delete prefs.client[k]; else prefs.client[k] = v; }
    savePrefs();
    applyClientSettings();
    buildToolbar();
    if (!$('#panel').hidden) renderPanel();
  }

  // ---- look
  const HEX = /^#[0-9a-f]{6}$/i;
  const LOOKS = [
    ['pc', 'PC default', null],
    ['graphite', 'Graphite', { accent: '#3a7afe', surface: '#151619', text: '#e7e8ea' }],
    ['midnight', 'Midnight', { accent: '#5b8cff', surface: '#0f1522', text: '#dde5f2' }],
    ['forest', 'Forest', { accent: '#3fb27f', surface: '#111a15', text: '#e0ebe4' }],
    ['ember', 'Ember', { accent: '#f06a3c', surface: '#1b1412', text: '#f1e7e2' }],
    ['violet', 'Violet', { accent: '#9a6bff', surface: '#17131f', text: '#e9e3f3' }],
    ['mono', 'Mono', { accent: '#d6d7da', surface: '#101010', text: '#f2f2f2' }],
    ['contrast', 'High contrast', { accent: '#ffd400', surface: '#000000', text: '#ffffff' }],
    ['light', 'Light', { accent: '#2f6fed', surface: '#ffffff', text: '#17181b' }],
    ['sand', 'Sand', { accent: '#b0641c', surface: '#f4efe6', text: '#2a241c' }],
  ];
  const LOOK_COLOURS = ['lookAccent', 'lookSurface', 'lookText'];
  function lum(hex) {
    const n = parseInt(hex.slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function pcColors() {
    const a = (S.welcome && S.welcome.appearance) || {};
    const light = a.theme === 'light' || (a.theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    return { accent: HEX.test(a.accent || '') ? a.accent : '#3a7afe', surface: light ? '#ffffff' : '#151619', text: light ? '#17181b' : '#e7e8ea' };
  }
  const pcRadius = () => { const r = Number(((S.welcome && S.welcome.appearance) || {}).radius); return Number.isFinite(r) ? r : 8; };
  // The colours in use, or null for the PC's own look.
  function lookColors() {
    const p = cfg('lookPreset') || 'pc';
    if (p === 'pc') return null;
    const base = (LOOKS.find(l => l[0] === p) || [])[2] || pcColors();
    const pick = (k, d) => (HEX.test(cfg(k) || '') ? cfg(k) : d);
    return { accent: pick('lookAccent', base.accent), surface: pick('lookSurface', base.surface), text: pick('lookText', base.text) };
  }
  const LOOK_VARS = ['--accent', '--on-accent', '--ov-bg', '--ov-alpha', '--ov-text', '--ov-text-2', '--ov-border', '--ov-hover', '--ov-field', '--radius', '--icon-stroke', '--icon-color', '--cursor-color'];
  function applyLook() {
    const root = document.documentElement, st = root.style;
    for (const v of LOOK_VARS) st.removeProperty(v);
    if (S.welcome) applyAppearance({ ...(S.welcome.appearance || {}), appName: S.welcome.appName });
    const c = lookColors();
    if (c) {
      const light = lum(c.surface) > 0.45;
      root.dataset.theme = light ? 'light' : 'dark';
      st.setProperty('--accent', c.accent);
      st.setProperty('--ov-bg', c.surface);
      st.setProperty('--ov-text', c.text);
      st.setProperty('--ov-text-2', `color-mix(in srgb, ${c.text} 58%, ${c.surface})`);
      st.setProperty('--ov-border', `color-mix(in srgb, ${c.text} ${light ? 13 : 10}%, transparent)`);
      st.setProperty('--ov-hover', `color-mix(in srgb, ${c.text} 8%, transparent)`);
      st.setProperty('--ov-field', `color-mix(in srgb, ${c.text} 5%, transparent)`);
    }
    const alpha = Number(cfg('lookAlpha'));
    if (Number.isFinite(alpha)) st.setProperty('--ov-alpha', `${clamp(alpha, 50, 100)}%`);
    const r = Number(cfg('lookRadius'));
    if (cfg('lookRadius') != null && Number.isFinite(r)) st.setProperty('--radius', `${clamp(r, 0, 16)}px`);
    const w = { thin: 1.25, bold: 2.4 }[cfg('iconWeight')];
    if (w) st.setProperty('--icon-stroke', String(w));
    if (HEX.test(cfg('iconColor') || '')) st.setProperty('--icon-color', cfg('iconColor'));
    if (HEX.test(cfg('cursorColor') || '')) st.setProperty('--cursor-color', cfg('cursorColor'));
    const accent = c ? c.accent : pcColors().accent;
    st.setProperty('--on-accent', lum(accent) > 0.45 ? '#111111' : '#ffffff');
  }

  // ---- settings drawer helpers
  const rangeHtml = (key, label, min, max, step, value, unit = '', help = '') => `<div class="setting"><label class="title">${esc(label)}<output data-unit="${esc(unit)}">${value}${esc(unit)}</output></label>
    <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-key="${key}">${help ? `<p class="help">${esc(help)}</p>` : ''}</div>`;
  const chipsHtml = (key, list, cur) => `<div class="chips c${list.length}">${list.map(([v, l]) => `<button class="chip-btn ${String(cur) === v ? 'active' : ''}" data-set="${key}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;

  function lookTabHtml() {
    const cur = cfg('lookPreset') || 'pc';
    const pc = pcColors();
    const c = lookColors() || pc;
    const changed = cur !== 'pc' && LOOK_COLOURS.some(k => HEX.test(cfg(k) || ''));
    const sw = x => `<span class="sw"><i style="background:${x.surface}"></i><i style="background:${x.accent}"></i></span>`;
    const colorRow = (k, label, value, clearable) => `<div class="color-row"><span>${label}</span><span class="row">${clearable && HEX.test(cfg(k) || '') ? `<button class="clear" data-look-clear="${k}">Default</button>` : ''}<input type="color" data-look="${k}" value="${value}" aria-label="${esc(label)}"></span></div>`;
    return `<div class="setting"><label class="title">Theme</label>
        <div class="looks">${LOOKS.map(([id, name, v]) => `<button class="look-btn ${cur === id ? 'active' : ''}" data-look-preset="${id}">${sw(v || pc)}${esc(name)}</button>`).join('')}</div>
        <p class="help">${cur === 'pc' ? 'The colours set in the app on the PC (Appearance).' : cur === 'custom' ? 'Your own colours, on this device only.' : `On this device only.${changed ? ' Colours changed below.' : ''}`}</p></div>
      <div class="setting"><label class="title">Colours</label>
        ${colorRow('lookAccent', 'Accent', c.accent)}
        ${colorRow('lookSurface', 'Toolbar and menus', c.surface)}
        ${colorRow('lookText', 'Text', c.text)}
        ${colorRow('iconColor', 'Toolbar icons', HEX.test(cfg('iconColor') || '') ? cfg('iconColor') : c.text, true)}
        ${colorRow('cursorColor', 'Cursor dot', HEX.test(cfg('cursorColor') || '') ? cfg('cursorColor') : '#ffffff', true)}</div>
      ${rangeHtml('client.lookAlpha', 'Opacity', 50, 100, 1, Number.isFinite(cfg('lookAlpha')) ? cfg('lookAlpha') : 96, '%', 'Lower lets the picture show through the toolbar and menus.')}
      ${rangeHtml('client.lookRadius', 'Corner roundness', 0, 16, 1, Number.isFinite(cfg('lookRadius')) ? cfg('lookRadius') : pcRadius(), ' px')}
      <div class="setting"><label class="title">Icon style</label>${chipsHtml('iconWeight', [['thin', 'Thin'], ['regular', 'Regular'], ['bold', 'Bold']], cfg('iconWeight') || 'regular')}
        <p class="help">To change single icons, open Toolbar and click one.</p></div>
      ${TAB_KEYS.overlay.map(settingHtml).join('')}
      <div class="setting"><button class="btn" data-look-reset="1">Reset the look</button></div>`;
  }

  // ---- icon picker
  const ICON_PICK = ['star', 'heart', 'bolt', 'flame', 'rocket', 'trophy', 'target', 'crosshair', 'sword', 'gamepad', 'car', 'flag', 'map', 'dice',
    'music', 'headphones', 'mic', 'volume', 'mute', 'video', 'camera', 'image', 'monitor', 'tv', 'phone', 'keyboard', 'mouse', 'command',
    'terminal', 'code', 'folder', 'file', 'globe', 'wifi', 'link', 'download', 'upload', 'search', 'chat', 'mail', 'bell', 'user', 'users',
    'home', 'cog', 'sliders', 'layers', 'grid', 'list', 'play', 'pause', 'stop', 'skip', 'refresh', 'restart', 'power', 'lock', 'key',
    'shield', 'eye', 'eyeoff', 'sun', 'moon', 'clock', 'coffee', 'box', 'cpu', 'battery', 'trash', 'copy', 'clipboard', 'scissors', 'undo',
    'hand', 'plus', 'check', 'alert', 'info', 'help', 'pin', 'activity', 'gauge', 'expand', 'x'];
  function iconGridHtml(cur, allowDefault) {
    const txt = typeof cur === 'string' && cur.startsWith('txt:') ? cur.slice(4) : '';
    return `<div class="icon-grid">${ICON_PICK.filter(n => ICONS[n]).map(n => `<button class="${n === cur ? 'active' : ''}" data-ic="${n}" title="${n}">${icon(n)}</button>`).join('')}</div>
      <div class="row tight icon-txt"><input type="text" id="ic-txt" maxlength="3" placeholder="Or 1 to 3 letters" value="${esc(txt)}" spellcheck="false"><button class="btn small" data-ic-txt="1">Use letters</button>${allowDefault ? '<button class="btn small" data-ic="">Default</button>' : ''}</div>`;
  }
  function setIcon(target, name) {
    if (target === 'draft') { if (S.btnEdit) S.btnEdit.draft.icon = name || 'star'; S.iconPick = null; renderPanel(); return; }
    S.iconPick = null;
    if (target.startsWith('btn:')) {
      const list = buttons().map(b => (`btn:${b.id}` === target ? { ...b, icon: name || 'star' } : { ...b }));
      setClients({ buttons: list });
      return;
    }
    const map = { ...tbIcons() };
    if (name) map[target] = name; else delete map[target];
    setClients({ tbIcons: Object.keys(map).length ? map : undefined });
  }

  // ---- toolbar tab
  function tbRowHtml(id) {
    const b = id.startsWith('btn:') ? buttons().find(x => `btn:${x.id}` === id) : null;
    const it = b ? null : TB_ITEMS.find(x => x.id === id);
    if (!b && !it) return '';
    const shown = !tbHidden(id);
    let face;
    if (b) face = `<button class="ic-btn" data-ic-for="${esc(id)}" title="Change icon">${icon(b.icon || 'star')}</button>`;
    else if (it.sep) face = '<span class="ic-btn none"><i class="sep-line"></i></span>';
    else if (id === 'name') face = '<span class="ic-btn none"><img src="icon.png" alt=""></span>';
    else if (id === 'numbers') face = `<span class="ic-btn none">${icon('activity')}</span>`;
    else face = `<button class="ic-btn" data-ic-for="${esc(id)}" title="Change icon">${icon(tbIcons()[id] || val(it.icon))}</button>`;
    const note = b ? buttonSummary(b) : it.when && !it.when() ? 'Not available here' : tbIcons()[id] ? 'Own icon' : '';
    const pickFor = b ? (b.icon || 'star') : it && !it.sep ? tbIcons()[id] || val(it.icon) : '';
    return `<div class="tbi ${shown ? '' : 'off'}" data-tbi="${esc(id)}">
      <span class="grip" title="Drag to move">${icon('grip')}</span>${face}
      <span class="tbi-name">${esc(b ? b.name || 'Button' : it.label)}${note ? `<small>${esc(note)}</small>` : ''}</span>
      ${b ? `<button class="tb-btn" data-be-edit="${esc(b.id)}" title="Edit">${icon('pencil')}</button>` : ''}
      ${it && it.locked ? '<small class="tbi-lock">Always</small>' : `<label class="switch" title="Show"><input type="checkbox" data-tb-show="${esc(id)}" ${shown ? 'checked' : ''}></label>`}
    </div>${S.iconPick === id ? iconGridHtml(pickFor, !b) : ''}`;
  }
  function toolbarTabHtml() {
    if (S.btnEdit) return buttonEditorHtml();
    const at = toolbarAt(), side = at === 'left' || at === 'right';
    return `<div class="setting"><label class="title">Where</label>${chipsHtml('toolbar', [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right'], ['hidden', 'Hidden']], at)}
        <p class="help">Hidden: Ctrl+Alt+Shift+M still opens it.</p></div>
      <div class="setting"><label class="title">Along the edge</label>${chipsHtml('tbAlign', side ? [['start', 'Top'], ['center', 'Middle'], ['end', 'Bottom']] : [['start', 'Left'], ['center', 'Middle'], ['end', 'Right']], cfg('tbAlign') || 'center')}</div>
      <div class="setting"><label class="title">Size</label>${chipsHtml('tbSize', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']], cfg('tbSize') || 'normal')}</div>
      <div class="setting"><label class="title">Hides after</label>${chipsHtml('tbDelay', [['quick', 'Quick'], ['normal', 'Normal'], ['slow', 'Slow'], ['never', 'Never']], pinned() ? 'never' : cfg('tbDelay') || 'normal')}</div>
      <div class="setting"><label class="title">Buttons</label>
        <p class="help">Drag the dots to reorder, click an icon to change it, and switch off what you don't use. Settings always stays.</p>
        <div class="tbi-list">${tbOrder().map(tbRowHtml).join('')}</div>
        <div class="row kb-foot"><button class="btn" data-be-new="1">${icon('plus')}Add a button</button><button class="btn" data-tb-reset="1">Reset the toolbar</button></div></div>`;
  }

  // ---- custom buttons: press keys, type text, open an app on the PC, or a Beam Remote action
  const BTN_ACTIONS = [
    ['screenshot', 'Save a screenshot'], ['record', 'Start or stop recording'], ['fullscreen', 'Full screen'], ['stats', 'Cycle the stats overlay'],
    ['sound', 'Sound on or off'], ['soundonly', 'Sound only (picture off)'], ['mouse', 'Lock or unlock the mouse'], ['keycontroller', 'Keyboard as a controller on or off'],
    ['pip', 'Picture-in-picture'], ['pin', 'Keep the toolbar open'], ['nextscreen', 'Next screen'], ['unfreeze', 'Unfreeze'],
    ['close-front', 'Force-close the app in front'], ['desktop', 'Show the desktop'], ['restart-stream', 'Restart the stream'],
    ['profile', 'Switch to a profile'], ['preset', 'Quality preset'],
  ].filter(([id]) => !macHost || !['close-front', 'desktop', 'keycontroller'].includes(id));
  const MOD_CODES = { Ctrl: 'ControlLeft', Alt: 'AltLeft', Shift: 'ShiftLeft', Win: 'MetaLeft' };
  const MOD_OF = { ControlLeft: 'Ctrl', AltLeft: 'Alt', ShiftLeft: 'Shift', MetaLeft: 'Win' };
  // What those keys are called on the computer being streamed.
  const MOD_NAME = macHost ? { Ctrl: 'Control', Alt: 'Option', Shift: 'Shift', Win: 'Command' } : { Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Win: 'Win' };
  const draftKeys = d => [...['Ctrl', 'Alt', 'Shift', 'Win'].filter(m => d.mods.includes(m)).map(m => MOD_CODES[m]), ...(d.key ? [d.key] : [])];
  const keysText = keys => keys.map(k => MOD_NAME[MOD_OF[k]] || keyName(k)).join(' + ');
  const appName = id => ((S.launchApps || []).find(a => a.id === id) || {}).name || '';
  function buttonSummary(b) {
    let s = '';
    if (b.kind === 'keys') s = keysText(b.keys || []);
    else if (b.kind === 'text') s = `Types "${String(b.text || '').slice(0, 24)}${String(b.text || '').length > 24 ? '…' : ''}"`;
    else if (b.kind === 'app') s = appName(b.app) ? `Opens ${appName(b.app)}` : 'Opens an app not on this PC\'s list';
    else if (b.action === 'profile') s = `Profile: ${(profileList().find(p => p.id === b.arg) || { name: '?' }).name}`;
    else if (b.action === 'preset') s = `Quality: ${b.arg || '?'}`;
    else s = (BTN_ACTIONS.find(a => a[0] === b.action) || [, 'Action'])[1];
    return b.hotkey ? `${s} · ${comboText(b.hotkey)}` : s;
  }
  function defaultButtonName(d) {
    if (d.kind === 'keys') return draftKeys(d).length ? keysText(draftKeys(d)) : 'Keys';
    if (d.kind === 'text') return d.text ? `Type ${d.text.slice(0, 14)}` : 'Type text';
    if (d.kind === 'app') return appName(d.app) || ((S.launchApps || [])[0] || {}).name || 'Open an app';
    if (d.action === 'profile') return (profileList().find(p => p.id === d.arg) || profileList()[0]).name;
    if (d.action === 'preset') return d.arg || (S.presets[0] || {}).name || 'Quality';
    return (BTN_ACTIONS.find(a => a[0] === d.action) || [, 'Button'])[1];
  }
  function openButtonEditor(id) {
    const b = id ? buttons().find(x => x.id === id) : null;
    const keys = b && Array.isArray(b.keys) ? b.keys : [];
    S.btnEdit = {
      id: b ? b.id : null,
      draft: {
        name: b ? b.name || '' : '', icon: b ? b.icon || 'star' : 'star', kind: b ? b.kind || 'keys' : 'keys',
        mods: keys.filter(k => MOD_OF[k]).map(k => MOD_OF[k]), key: keys.filter(k => !MOD_OF[k]).pop() || '',
        text: b ? b.text || '' : '', app: b ? b.app || '' : '', action: b ? b.action || 'screenshot' : 'screenshot', arg: b ? b.arg || '' : '',
        hotkey: b ? b.hotkey || '' : '', show: b ? !tbHidden(`btn:${b.id}`) : true,
      },
    };
    S.iconPick = null; S.hkBinding = null;
    openPanel('toolbar');
    const body = $('#panel .panel-body'); if (body) body.scrollTop = 0;
  }
  // What's typed in the editor, kept across redraws.
  function readDraft() {
    const d = S.btnEdit && S.btnEdit.draft;
    if (!d) return;
    const get = sel => { const el = $(sel); return el ? el.value : null; };
    for (const [sel, k] of [['#be-name', 'name'], ['#be-text', 'text'], ['#be-app', 'app'], ['#be-action', 'action'], ['#be-arg', 'arg']]) { const v = get(sel); if (v != null) d[k] = v; }
    const show = $('#be-show'); if (show) d.show = show.checked;
  }
  function buttonEditorHtml() {
    const d = S.btnEdit.draft;
    let what = '';
    if (d.kind === 'keys') {
      const listening = S.hkBinding === 'be-key';
      const keys = draftKeys(d);
      what = `<div class="chips c4">${['Ctrl', 'Alt', 'Shift', 'Win'].map(m => `<button class="chip-btn ${d.mods.includes(m) ? 'active' : ''}" data-be-mod="${m}">${MOD_NAME[m]}</button>`).join('')}</div>
        <button class="kb-key wide${listening ? ' listening' : ''}${d.key ? '' : ' empty'}" data-be-key="1">${listening ? 'Press a key…' : d.key ? esc(keyName(d.key)) : 'Click, then press the main key'}</button>
        <p class="help">${keys.length ? `Sends <b>${esc(keysText(keys))}</b> to the PC.` : `Pick ${MOD_NAME.Ctrl}, ${MOD_NAME.Alt}, ${MOD_NAME.Shift} or ${MOD_NAME.Win}, then the main key.`}${macHost ? '' : ' Win works here even though this device\'s own Windows key can\'t be sent.'}</p>`;
    } else if (d.kind === 'text') {
      what = `<textarea id="be-text" maxlength="2000" placeholder="Text to type on the PC" spellcheck="false">${esc(d.text)}</textarea><p class="help">Typed into whatever is in front on the PC, like a chat box.</p>`;
    } else if (d.kind === 'app') {
      const apps = S.launchApps || [];
      what = apps.length
        ? `<select id="be-app">${apps.map(a => `<option value="${esc(a.id)}" ${a.id === d.app ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select><p class="help">The app on the PC decides which apps are here (Browser controls, Apps for buttons).</p>`
        : '<p class="help">No apps yet. In the app on the PC, open Browser controls, then Apps for buttons, and add the apps buttons may open.</p>';
    } else {
      what = `<select id="be-action" data-be-redraw="1">${BTN_ACTIONS.map(([id, l]) => `<option value="${id}" ${id === d.action ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      if (d.action === 'profile') what += `<select id="be-arg" style="margin-top:8px">${profileList().map(p => `<option value="${esc(p.id)}" ${p.id === d.arg ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>${profileList().length < 2 ? '<p class="help">Make more profiles in the Profiles tab.</p>' : ''}`;
      if (d.action === 'preset') what += `<select id="be-arg" style="margin-top:8px">${S.presets.map(p => `<option value="${esc(p.name)}" ${p.name === d.arg ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`;
    }
    const hk = S.hkBinding === 'be-hk';
    return `<div class="be"><div class="be-head"><button class="tb-btn" data-be-cancel="1" title="Back">${icon('back')}</button>${S.btnEdit.id ? 'Edit button' : 'New button'}</div>
      <div class="setting"><label class="title">Name</label><input type="text" id="be-name" maxlength="24" value="${esc(d.name)}" placeholder="${esc(defaultButtonName(d))}" spellcheck="false"></div>
      <div class="setting"><label class="title">Icon</label><div class="be-preview"><button class="ic-btn" data-ic-for="draft" title="Change icon">${icon(d.icon)}</button><span class="help">Click it to pick an icon or letters.</span></div>${S.iconPick === 'draft' ? iconGridHtml(d.icon, false) : ''}</div>
      <div class="setting"><label class="title">What it does</label>
        <div class="chips c2">${[['keys', 'Press keys'], ['text', 'Type text'], ['app', 'Open an app on the PC'], ['action', 'Beam Remote action']].map(([k, l]) => `<button class="chip-btn ${d.kind === k ? 'active' : ''}" data-be-kind="${k}">${l}</button>`).join('')}</div>
        <div style="margin-top:10px">${what}</div></div>
      <div class="setting"><label class="title">Shortcut</label>
        <button class="kb-key wide${hk ? ' listening' : ''}${d.hotkey ? '' : ' empty'}" data-be-hk="1">${hk ? 'Press keys…' : d.hotkey ? esc(comboText(d.hotkey)) : 'None (optional)'}</button>
        <p class="help">With Ctrl or Alt, so normal typing still reaches the PC. Backspace clears it.</p></div>
      <div class="setting"><label class="switch"><span>Show in the toolbar</span><input type="checkbox" id="be-show" ${d.show ? 'checked' : ''}></label><p class="help">Off: only its shortcut runs it.</p></div>
      <div class="be-actions"><button class="btn primary" data-be-save="1">Save</button><button class="btn" data-be-cancel="1">Cancel</button><span class="grow"></span>${S.btnEdit.id ? '<button class="btn danger-text" data-be-del="1">Delete</button>' : ''}</div></div>`;
  }
  function saveButton() {
    readDraft();
    const d = S.btnEdit.draft;
    if (d.kind === 'keys' && !draftKeys(d).length) return toast('Pick the keys to send.');
    if (d.kind === 'text' && !d.text) return toast('Type the text to send.');
    if (d.kind === 'app' && !(S.launchApps || []).some(a => a.id === d.app)) return toast('Pick an app. The app on the PC adds them (Browser controls, Apps for buttons).');
    const b = { id: S.btnEdit.id || `b${Date.now().toString(36)}`, name: (d.name || '').trim().slice(0, 24) || defaultButtonName(d), icon: d.icon || 'star', kind: d.kind, hotkey: d.hotkey || '' };
    if (d.kind === 'keys') b.keys = draftKeys(d);
    else if (d.kind === 'text') b.text = d.text.slice(0, 2000);
    else if (d.kind === 'app') b.app = d.app;
    else { b.action = d.action; if (d.action === 'profile') b.arg = d.arg || (profileList()[0] || {}).id; if (d.action === 'preset') b.arg = d.arg || (S.presets[0] || {}).name; }
    const list = buttons().map(x => ({ ...x }));
    // A shortcut belongs to one thing: taking it here frees it elsewhere.
    if (b.hotkey) {
      for (const x of list) if (x.id !== b.id && x.hotkey === b.hotkey) x.hotkey = '';
      const hm = hotkeyMap();
      if (Object.values(hm).includes(b.hotkey)) { for (const k of Object.keys(hm)) if (hm[k] === b.hotkey) hm[k] = ''; prefs.client.hotkeys = hm; }
    }
    const at = list.findIndex(x => x.id === b.id);
    if (at >= 0) list[at] = b; else list.push(b);
    const hidden = listOf('tbHidden').filter(x => x !== `btn:${b.id}`);
    if (!d.show) hidden.push(`btn:${b.id}`);
    S.btnEdit = null; S.iconPick = null; S.hkBinding = null;
    setClients({ buttons: list, tbHidden: hidden });
    toast(`Saved "${b.name}".`);
  }
  function deleteButton() {
    const id = S.btnEdit && S.btnEdit.id;
    const b = buttons().find(x => x.id === id);
    if (!b || !confirm(`Delete the button "${b.name}"?`)) return;
    S.btnEdit = null; S.iconPick = null; S.hkBinding = null;
    setClients({ buttons: buttons().filter(x => x.id !== id), tbOrder: listOf('tbOrder').filter(x => x !== `btn:${id}`), tbHidden: listOf('tbHidden').filter(x => x !== `btn:${id}`) });
  }
  function runButton(id) {
    const b = buttons().find(x => x.id === id);
    if (!b) return;
    closePop();
    const needs = ['keys', 'text', 'app'].includes(b.kind) || (b.kind === 'action' && ['unfreeze', 'close-front', 'desktop', 'mouse', 'keycontroller'].includes(b.action));
    if (needs && !S.control) { toast('This device can only watch.'); return; }
    if (b.kind === 'keys') { if (Array.isArray(b.keys) && b.keys.length) sendInput(['c', b.keys.slice(0, 8)]); }
    else if (b.kind === 'text') { if (b.text) sendInput(['t', String(b.text).slice(0, 2000)]); }
    else if (b.kind === 'app') send({ t: 'launch', id: b.app });
    else runAction(b.action, b.arg);
  }
  function runAction(a, arg) {
    if (a === 'screenshot') screenshot();
    else if (a === 'record') toggleRecording();
    else if (a === 'fullscreen') toggleFullscreen();
    else if (a === 'stats') cycleStats();
    else if (a === 'sound') { setClient('sound', cfg('sound') === false); if (cfg('sound') !== false) { ensureAudio(); playSound(); } toast(cfg('sound') === false ? 'Sound off' : 'Sound on'); }
    else if (a === 'soundonly') setPaused('sound', !PAUSE.reasons.has('sound'));
    else if (a === 'mouse') toggleMouseLock();
    else if (a === 'keycontroller') toggleKeyController();
    else if (a === 'pip') togglePip();
    else if (a === 'pin') { setClient('toolbarPin', !pinned()); if (!pinned()) showToolbar(1500); }
    else if (a === 'nextscreen') {
      if (S.displays.length < 2) { toast('This PC has one screen.'); return; }
      const i = S.displays.findIndex(d => String(d.id) === String(S.display));
      const d = S.displays[(i + 1) % S.displays.length];
      send({ t: 'display', id: d.id }); S.display = String(d.id); toast(`Screen: ${d.name}`);
    } else if (['unfreeze', 'close-front', 'desktop', 'restart-stream'].includes(a)) runFix(a);
    else if (a === 'profile') { if (switchProfile(arg)) toast(`Profile: ${activeProfile().name}`); }
    else if (a === 'preset') {
      const p = S.presets.find(x => x.name === arg);
      if (!p) { toast('That quality preset is gone.'); return; }
      applyQuality({ resolution: p.resolution, fps: p.fps, bitrateKbps: p.bitrateKbps }, true);
      toast(`Quality: ${p.name}`);
    }
  }

  // ---- profiles
  // A profile is everything this device sets (except the stuck-PC shortcuts, which stay put so
  // they always work). Changes save to the profile in use.
  function cloneJson(o) { return o == null ? null : JSON.parse(JSON.stringify(o)); }
  function profiles() {
    if (!prefs.profiles || !Array.isArray(prefs.profiles.list) || !prefs.profiles.list.length) prefs.profiles = { list: [{ id: 'default', name: 'Default', apps: [] }], active: 'default', auto: true };
    const P = prefs.profiles;
    if (!P.list.some(p => p.id === P.active)) P.active = P.list[0].id;
    return P;
  }
  function profileList() { return prefs.profiles && Array.isArray(prefs.profiles.list) && prefs.profiles.list.length ? prefs.profiles.list : [{ id: 'default', name: 'Default', apps: [] }]; }
  function activeProfile() { const P = profiles(); return P.list.find(p => p.id === P.active); }
  function snapshotClient() { const c = cloneJson(prefs.client) || {}; delete c.hotkeys; return c; }
  // Called by savePrefs: the profile in use follows every change.
  function syncProfile() {
    if (!prefs.profiles || !Array.isArray(prefs.profiles.list)) return;
    const p = prefs.profiles.list.find(x => x.id === prefs.profiles.active);
    if (!p) return;
    p.client = snapshotClient();
    p.quality = cloneJson(prefs.quality);
  }
  const AUTO = { from: null, timer: null };
  function switchProfile(id, how = 'manual') {
    const P = profiles();
    const to = P.list.find(p => p.id === id);
    if (!to || to.id === P.active) return false;
    if (how === 'manual') { AUTO.from = null; clearTimeout(AUTO.timer); }
    kcRelease();
    syncProfile();
    const was = { latency: latencyMode(), quality: JSON.stringify(prefs.quality || null) };
    P.active = to.id;
    const keep = 'hotkeys' in prefs.client ? { hotkeys: prefs.client.hotkeys } : {};
    if (to.client) prefs.client = { ...cloneJson(to.client), ...keep };
    if (to.quality) prefs.quality = cloneJson(to.quality);
    S.btnEdit = null; S.iconPick = null; S.hkBinding = null; S.kcBinding = null; S.profRename = null;
    savePrefs();
    if (to.quality && JSON.stringify(to.quality) !== was.quality) { S.stream = { ...S.stream, ...to.quality }; send({ t: 'quality', changes: to.quality, save: false }); }
    if (latencyMode() !== was.latency) { send({ t: 'latency', mode: latencyMode() }); if (S.transport === 'webrtc' && S.pc) restartTransport(); }
    applyClientSettings();
    buildToolbar();
    if (!$('#panel').hidden) renderPanel();
    return true;
  }
  // The PC says which program is in front: a profile listing it switches on; a few seconds after it
  // leaves, the profile from before comes back.
  const exeKey = s => String(s || '').trim().toLowerCase();
  function onFront(exe) {
    S.front = exe || '';
    const note = $('#front-now'); if (note) note.innerHTML = frontNowHtml();
    if (!exe || !prefs.profiles || profiles().auto === false) return;
    const P = profiles();
    const hit = P.list.find(p => (p.apps || []).some(a => exeKey(a) === exeKey(exe)));
    clearTimeout(AUTO.timer);
    if (hit) {
      if (hit.id === P.active) return;
      const from = AUTO.from || P.active;
      if (switchProfile(hit.id, 'auto')) { AUTO.from = from; toast(`Profile: ${hit.name} (${exe} is in front)`); }
      return;
    }
    if (!AUTO.from) return;
    AUTO.timer = setTimeout(() => {
      const back = AUTO.from; AUTO.from = null;
      if (switchProfile(back, 'auto')) toast(`Profile: ${activeProfile().name}`);
    }, 4000);
  }
  const frontNowHtml = () => (S.front ? `In front on the PC now: <b>${esc(S.front)}</b><button class="btn small" data-prof-app-front="1">Add it</button>` : 'Bring the game to the front on the PC, then add it here with one click.');
  function profilesTabHtml() {
    const P = profiles();
    const cur = activeProfile();
    return `<div class="setting"><label class="title">Profiles</label>
        <p class="help">A profile keeps everything this device sets: quality, controls, keybinds, look, toolbar and buttons. Changes save to the profile in use.</p>
        <div class="prof-list">${P.list.map(p => `<div class="prof">
          ${S.profRename === p.id ? `<input type="text" data-prof-name="${esc(p.id)}" value="${esc(p.name)}" maxlength="24" spellcheck="false">`
            : `<span class="prof-name">${esc(p.name)}${p.id === P.active ? '<small>In use</small>' : ''}${p.apps && p.apps.length ? `<em>${esc(p.apps.join(', '))}</em>` : ''}</span>`}
          ${p.id === P.active ? '' : `<button class="btn small" data-prof-use="${esc(p.id)}">Use</button>`}
          <button class="tb-btn" data-prof-rename="${esc(p.id)}" title="Rename">${icon('pencil')}</button>
          ${p.id === 'default' ? '' : `<button class="tb-btn" data-prof-del="${esc(p.id)}" title="Delete">${icon('trash')}</button>`}</div>`).join('')}</div>
        <div class="row tight" style="margin-top:10px"><input type="text" id="prof-new" placeholder="New profile, e.g. GTA 6" maxlength="24" spellcheck="false"><button class="btn small" data-prof-new="1">Add</button></div>
        <p class="help">A new profile starts as a copy of the one in use.</p></div>
      ${macHost ? '' : `<div class="setting"><label class="title">Use "${esc(cur.name)}" while these apps are in front on the PC</label>
        <div class="tags">${(cur.apps || []).map(a => `<span class="tag">${esc(a)}<button data-prof-app-del="${esc(a)}" title="Remove">${icon('x')}</button></span>`).join('') || '<span class="help">None yet.</span>'}</div>
        <div class="row tight" style="margin-top:8px"><input type="text" id="prof-app" placeholder="Program name, e.g. GTA5.exe" spellcheck="false"><button class="btn small" data-prof-app-add="1">Add</button></div>
        <p class="help" id="front-now">${frontNowHtml()}</p></div>
      <div class="setting"><label class="switch"><span>Switch profiles by themselves</span><input type="checkbox" data-prof-auto="1" ${P.auto !== false ? 'checked' : ''}></label>
        <p class="help">When an app from a profile's list comes to the front on the PC, that profile is used. A few seconds after it leaves, the one from before comes back.</p></div>`}
      <div class="setting"><label class="title">Share</label>
        <div class="row"><button class="btn small" data-prof-share="1">${icon('copy')}Copy "${esc(cur.name)}" as a code</button></div>
        <div class="row tight" style="margin-top:8px"><input type="text" id="prof-code" placeholder="Paste a profile code from a friend" spellcheck="false"><button class="btn small" data-prof-import="1">Add</button></div>
        <p class="help">Codes hold settings only, never passwords. Buttons that open apps only work for apps on this PC's own list.</p></div>`;
  }
  const b64 = s => { const u = new TextEncoder().encode(s); let bin = ''; for (const x of u) bin += String.fromCharCode(x); return btoa(bin); };
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s), ch => ch.charCodeAt(0)));
  function profileCode(p) {
    const P = profiles();
    const client = p.id === P.active ? snapshotClient() : p.client || {};
    return `BEAM1.${b64(JSON.stringify({ n: p.name, c: client, q: p.id === P.active ? prefs.quality || null : p.quality || null, a: p.apps || [] }))}`;
  }
  function cleanImported(c) {
    const out = {};
    if (!c || typeof c !== 'object' || Array.isArray(c)) return out;
    for (const [k, v] of Object.entries(c)) {
      if (!/^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k) || k === 'hotkeys') continue;
      const j = JSON.stringify(v);
      if (j !== undefined && j.length <= 20000) out[k] = JSON.parse(j);
    }
    return out;
  }
  const cleanExe = s => { let x = String(s || '').trim().split(/[\\/]/).pop(); if (x && !/\.[a-z0-9]{2,4}$/i.test(x)) x += '.exe'; return /^[^:*?"<>|]{1,80}$/.test(x) ? x : ''; };
  function profileFromCode(code) {
    const m = /^BEAM1\.([A-Za-z0-9+/=]+)$/.exec(String(code || '').replace(/\s+/g, ''));
    if (!m) return null;
    let d;
    try { d = JSON.parse(unb64(m[1])); } catch { return null; }
    if (!d || typeof d.n !== 'string' || !d.c || typeof d.c !== 'object') return null;
    const quality = d.q && typeof d.q === 'object' && !Array.isArray(d.q) ? cleanImported(d.q) : null;
    return { name: d.n.trim().slice(0, 24) || 'Shared', client: cleanImported(d.c), quality, apps: Array.isArray(d.a) ? d.a.map(cleanExe).filter(Boolean).slice(0, 20) : [] };
  }
  function addAppToProfile(raw) {
    const exe = cleanExe(raw);
    if (!exe) { toast('Type the program\'s name, like GTA5.exe.'); return; }
    const P = profiles(), cur = activeProfile();
    cur.apps = (cur.apps || []).filter(a => exeKey(a) !== exeKey(exe));
    cur.apps.push(exe);
    const taken = P.list.filter(p => p !== cur && (p.apps || []).some(a => exeKey(a) === exeKey(exe)));
    for (const p of taken) p.apps = p.apps.filter(a => exeKey(a) !== exeKey(exe));
    savePrefs();
    renderPanel();
    toast(taken.length ? `${exe} now switches to "${cur.name}" (it was on "${taken[0].name}").` : `${exe} now switches to "${cur.name}".`);
  }
  function newProfile(name, from) {
    profiles();
    syncProfile();
    const p = { id: `p${Date.now().toString(36)}`, name: String(name).trim().slice(0, 24), apps: from ? from.apps : [], client: from ? from.client : snapshotClient(), quality: from ? from.quality : cloneJson(prefs.quality) };
    prefs.profiles.list.push(p);
    savePrefs();
    return p;
  }

  // ---- on-screen controller: move and resize its groups (touch screens)
  const TPE = { on: false, sel: null, drag: null };
  function tpLayout() { const l = cfg('tpLayout'); return l && typeof l === 'object' && !Array.isArray(l) ? l : {}; }
  function applyTpLayout() {
    const pad = $('#tpad');
    const L = tpLayout(), scale = clamp(Number(cfg('tpScale')) || 100, 60, 160) / 100;
    const alpha = Number(cfg('tpAlpha'));
    pad.style.setProperty('--tp-alpha', String(Number.isFinite(alpha) ? clamp(alpha, 20, 100) / 100 : 1));
    for (const g of pad.querySelectorAll('[data-g]')) {
      const p = L[g.dataset.g];
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        Object.assign(g.style, { left: `${clamp(p.x, 0, 1) * 100}%`, top: `${clamp(p.y, 0, 1) * 100}%`, right: 'auto', bottom: 'auto', margin: '0', transformOrigin: '50% 50%', transform: `translate(-50%, -50%) scale(${clamp(Number(p.s) || 1, 0.5, 2) * scale})` });
      } else {
        Object.assign(g.style, { left: '', top: '', right: '', bottom: '', margin: '', transformOrigin: '', transform: scale !== 1 ? `scale(${scale})` : '' });
      }
    }
  }
  function tpPosOf(g) {
    const r = g.getBoundingClientRect();
    const s = (tpLayout()[g.dataset.g] || {}).s || 1;
    return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, s };
  }
  function tpMarkSel() { for (const g of $('#tpad').querySelectorAll('[data-g]')) g.classList.toggle('sel', g.dataset.g === TPE.sel); }
  function tpLayoutHtml() {
    if (!isTouch || macHost) return '';
    return `<div class="setting"><label class="title">On-screen controller layout</label>
        <div class="row"><button class="btn" data-tp-edit="1">${icon('hand')}Move and resize</button><button class="btn" data-tp-reset="1">Reset</button></div>
        <p class="help">Drag each group of buttons where your thumbs want them, and make any group bigger or smaller.</p></div>
      ${rangeHtml('client.tpScale', 'Controller size', 60, 150, 5, Number(cfg('tpScale')) || 100, '%')}
      ${rangeHtml('client.tpAlpha', 'Controller opacity', 20, 100, 5, Number.isFinite(cfg('tpAlpha')) ? cfg('tpAlpha') : 100, '%')}`;
  }
  function startTpEdit() {
    closePanel();
    TPE.on = true; TPE.sel = null; TPE.drag = null;
    const pad = $('#tpad');
    pad.hidden = false;
    pad.classList.add('editing');
    document.body.classList.add('tp-editing');
    applyTpLayout();
    let bar = $('#tp-edit');
    if (!bar) { bar = document.createElement('div'); bar.id = 'tp-edit'; bar.className = 'surface'; $('#stream').appendChild(bar); }
    bar.innerHTML = '<span>Drag to move. Tap one, then</span><button class="btn small" data-tpe="smaller">Smaller</button><button class="btn small" data-tpe="bigger">Bigger</button><button class="btn small" data-tpe="reset">Reset</button><button class="btn small primary" data-tpe="done">Done</button>';
    bar.hidden = false;
  }
  function endTpEdit() {
    TPE.on = false; TPE.sel = null; TPE.drag = null;
    const pad = $('#tpad');
    pad.classList.remove('editing');
    document.body.classList.remove('tp-editing');
    tpMarkSel();
    const bar = $('#tp-edit'); if (bar) bar.hidden = true;
    savePrefs();
    updateTouchPad();
    toast(cfg('touchController') === true ? 'Controller layout saved.' : 'Saved. Turn the on-screen controller on from the controller button.');
  }
  function tpResize(delta) {
    if (!TPE.sel) { toast('Tap a group of buttons first.'); return; }
    const g = $('#tpad').querySelector(`[data-g="${TPE.sel}"]`);
    const L = { ...tpLayout() };
    const cur = L[TPE.sel] && Number.isFinite(L[TPE.sel].x) ? L[TPE.sel] : tpPosOf(g);
    L[TPE.sel] = { ...cur, s: clamp(Math.round(((Number(cur.s) || 1) + delta) * 100) / 100, 0.6, 1.8) };
    prefs.client.tpLayout = L; savePrefs(); applyTpLayout();
  }
  {
    const pad = $('#tpad');
    // Capture phase: while editing, touches move groups instead of pressing buttons.
    pad.addEventListener('pointerdown', e => {
      if (!TPE.on) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const g = e.target.closest('[data-g]');
      TPE.sel = g ? g.dataset.g : null;
      tpMarkSel();
      if (!g) return;
      const r = g.getBoundingClientRect();
      TPE.drag = { g, pid: e.pointerId, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2) };
      try { g.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }, true);
    pad.addEventListener('pointermove', e => {
      if (!TPE.on) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const dr = TPE.drag;
      if (!dr || e.pointerId !== dr.pid) return;
      const id = dr.g.dataset.g;
      const L = { ...tpLayout() };
      L[id] = { s: (L[id] && L[id].s) || 1, x: clamp((e.clientX - dr.dx) / innerWidth, 0.03, 0.97), y: clamp((e.clientY - dr.dy) / innerHeight, 0.05, 0.95) };
      prefs.client.tpLayout = L;
      applyTpLayout();
    }, true);
    const up = e => { if (!TPE.on) return; e.stopImmediatePropagation(); if (TPE.drag && e.pointerId === TPE.drag.pid) { TPE.drag = null; savePrefs(); } };
    pad.addEventListener('pointerup', up, true);
    pad.addEventListener('pointercancel', up, true);
    document.addEventListener('click', e => {
      const b = e.target.closest('#tp-edit [data-tpe]');
      if (!b) return;
      const a = b.dataset.tpe;
      if (a === 'done') endTpEdit();
      else if (a === 'bigger') tpResize(0.1);
      else if (a === 'smaller') tpResize(-0.1);
      else if (a === 'reset') { delete prefs.client.tpLayout; savePrefs(); applyTpLayout(); toast('Back to the standard layout.'); }
    });
  }

  // ---- settings drawer: everything above
  $('#panel').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    const draft = S.btnEdit && S.btnEdit.draft;
    if (d.gotoTab) { S.panelSearch = ''; S.panelTab = d.gotoTab; renderPanel(); return; }
    // look
    if (d.lookPreset) {
      const ch = { lookPreset: d.lookPreset === 'pc' ? undefined : d.lookPreset };
      for (const k of LOOK_COLOURS) ch[k] = undefined;
      setClients(ch);
      return;
    }
    if (d.lookClear) { setClients({ [d.lookClear]: undefined }); return; }
    if (d.lookReset) { setClients(Object.fromEntries(['lookPreset', ...LOOK_COLOURS, 'lookAlpha', 'lookRadius', 'iconWeight', 'iconColor', 'cursorColor'].map(k => [k, undefined]))); toast('Back to the PC\'s look.'); return; }
    // chips: toolbar place, size, hide delay, icon style
    if (d.set) {
      if (d.set === 'tbDelay') setClients(d.v === 'never' ? { toolbarPin: true } : { tbDelay: d.v === 'normal' ? undefined : d.v, toolbarPin: false });
      else if (d.set === 'toolbar') { setClients({ toolbar: d.v }); if (d.v !== 'hidden') showToolbar(); }
      else setClients({ [d.set]: d.v });
      return;
    }
    // icons
    if (d.icFor) { S.iconPick = S.iconPick === d.icFor ? null : d.icFor; renderPanel(); return; }
    if (d.ic != null && S.iconPick) { setIcon(S.iconPick, d.ic); return; }
    if (d.icTxt && S.iconPick) {
      const t = ($('#ic-txt') || {}).value || '';
      const letters = t.trim().slice(0, 3);
      if (!letters) { toast('Type 1 to 3 letters first.'); return; }
      setIcon(S.iconPick, `txt:${letters}`);
      return;
    }
    // toolbar
    if (d.tbReset) { setClients({ tbOrder: undefined, tbHidden: undefined, tbIcons: undefined, tbAlign: undefined, tbSize: undefined, tbDelay: undefined, toolbar: undefined, toolbarPin: undefined }); toast('The toolbar is back to normal. Your buttons are kept.'); return; }
    if (d.beNew) { openButtonEditor(null); return; }
    if (d.beEdit) { openButtonEditor(d.beEdit); return; }
    if (draft) {
      if (d.beMod) { draft.mods = draft.mods.includes(d.beMod) ? draft.mods.filter(m => m !== d.beMod) : [...draft.mods, d.beMod]; renderPanel(); return; }
      if (d.beKey) { S.hkBinding = S.hkBinding === 'be-key' ? null : 'be-key'; renderPanel(); return; }
      if (d.beHk) { S.hkBinding = S.hkBinding === 'be-hk' ? null : 'be-hk'; renderPanel(); return; }
      if (d.beKind) { readDraft(); draft.kind = d.beKind; S.hkBinding = null; renderPanel(); return; }
      if (d.beSave) { saveButton(); return; }
      if (d.beDel) { deleteButton(); return; }
      if (d.beCancel) { S.btnEdit = null; S.iconPick = null; S.hkBinding = null; renderPanel(); return; }
    }
    // profiles
    if (d.profUse) { if (switchProfile(d.profUse)) toast(`Profile: ${activeProfile().name}`); return; }
    if (d.profRename) { S.profRename = S.profRename === d.profRename ? null : d.profRename; renderPanel(); const inp = $('#panel [data-prof-name]'); if (inp) { inp.focus(); inp.select(); } return; }
    if (d.profDel) {
      const P = profiles(), p = P.list.find(x => x.id === d.profDel);
      if (!p || !confirm(`Delete the profile "${p.name}"? Its settings and buttons go with it.`)) return;
      if (P.active === p.id) switchProfile('default');
      P.list = P.list.filter(x => x.id !== p.id);
      if (AUTO.from === p.id) AUTO.from = null;
      savePrefs(); buildToolbar(); renderPanel();
      return;
    }
    if (d.profNew) {
      const name = (($('#prof-new') || {}).value || '').trim();
      if (!name) { toast('Type a name for the new profile.'); return; }
      const p = newProfile(name);
      switchProfile(p.id);
      toast(`Made "${p.name}". Changes now save to it.`);
      return;
    }
    if (d.profAppAdd) { addAppToProfile(($('#prof-app') || {}).value); return; }
    if (d.profAppFront) { addAppToProfile(S.front); return; }
    if (d.profAppDel) { const cur = activeProfile(); cur.apps = (cur.apps || []).filter(a => a !== d.profAppDel); savePrefs(); renderPanel(); return; }
    if (d.profShare) {
      const code = profileCode(activeProfile());
      const box = $('#prof-code');
      const shown = () => { if (box) { box.value = code; box.focus(); box.select(); } toast('Code below. Copy it and send it.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(() => toast('Profile code copied. Send it to a friend; they paste it in their Profiles tab.'), shown);
      else shown();
      return;
    }
    if (d.profImport) {
      const got = profileFromCode(($('#prof-code') || {}).value);
      if (!got) { toast('That isn\'t a profile code.', 'error'); return; }
      let name = got.name, n = 2;
      while (profileList().some(p => p.name === name)) name = `${got.name} ${n++}`.slice(0, 24);
      newProfile(name, { client: got.client, quality: got.quality, apps: got.apps.filter(a => !profileList().some(p => (p.apps || []).some(x => exeKey(x) === exeKey(a)))) });
      buildToolbar(); renderPanel();
      toast(`Added the profile "${name}". Use it from the list.`);
      return;
    }
    // on-screen controller
    if (d.tpEdit) { startTpEdit(); return; }
    if (d.tpReset) { setClients({ tpLayout: undefined, tpScale: undefined, tpAlpha: undefined }); toast('Back to the standard layout.'); }
  });

  $('#panel').addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'prof-pick') { if (switchProfile(t.value)) toast(`Profile: ${activeProfile().name}`); return; }
    if (t.dataset.tbShow) {
      const id = t.dataset.tbShow;
      const hidden = listOf('tbHidden').filter(x => x !== id);
      if (!t.checked) hidden.push(id);
      setClients({ tbHidden: hidden.length ? hidden : undefined });
      return;
    }
    if (t.dataset.profAuto) { profiles().auto = t.checked; savePrefs(); if (!t.checked) { AUTO.from = null; clearTimeout(AUTO.timer); } return; }
    if (t.dataset.profName) {
      const p = profiles().list.find(x => x.id === t.dataset.profName);
      const name = t.value.trim().slice(0, 24);
      if (p && name) p.name = name;
      S.profRename = null;
      savePrefs(); buildToolbar(); renderPanel();
      return;
    }
    if (t.dataset.look) {
      prefs.client[t.dataset.look] = t.value;
      if (LOOK_COLOURS.includes(t.dataset.look) && (cfg('lookPreset') || 'pc') === 'pc') prefs.client.lookPreset = 'custom';
      setClients({});
      return;
    }
    if (t.dataset.beRedraw) renderPanel();
  });
  // Live previews while a colour or slider moves.
  $('#panel').addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.look) {
      prefs.client[t.dataset.look] = t.value;
      if (LOOK_COLOURS.includes(t.dataset.look) && (cfg('lookPreset') || 'pc') === 'pc') prefs.client.lookPreset = 'custom';
      applyLook();
      return;
    }
    const k = t.dataset.key;
    if (!k || t.type !== 'range') return;
    const st = document.documentElement.style;
    if (k === 'client.lookAlpha') st.setProperty('--ov-alpha', `${t.value}%`);
    else if (k === 'client.lookRadius') st.setProperty('--radius', `${t.value}px`);
    else if (k === 'client.tpAlpha' || k === 'client.tpScale') { prefs.client[k.slice(7)] = Number(t.value); applyTpLayout(); }
  });
  // Enter in the small text boxes does the button next to them.
  $('#panel').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
    const next = { 'prof-new': '[data-prof-new]', 'prof-app': '[data-prof-app-add]', 'prof-code': '[data-prof-import]', 'ic-txt': '[data-ic-txt]' }[e.target.id];
    if (next) { e.preventDefault(); const b = $(`#panel ${next}`); if (b) b.click(); return; }
    if (e.target.dataset.profName) { e.preventDefault(); e.target.blur(); }
  });

  // Drag a toolbar row by its dots to move it.
  const DRAG = { id: null, pid: null, target: null, after: false };
  $('#panel').addEventListener('pointerdown', e => {
    const g = e.target.closest('.tbi .grip');
    if (!g) return;
    e.preventDefault();
    const row = g.closest('.tbi');
    Object.assign(DRAG, { id: row.dataset.tbi, pid: e.pointerId, target: null, after: false });
    row.classList.add('dragging');
    try { g.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  $('#panel').addEventListener('pointermove', e => {
    if (DRAG.id == null || e.pointerId !== DRAG.pid) return;
    const rows = [...document.querySelectorAll('#panel .tbi')];
    rows.forEach(r => r.classList.remove('drop-before', 'drop-after'));
    let target = null, after = false;
    for (const r of rows) {
      const rc = r.getBoundingClientRect();
      target = r;
      if (e.clientY < rc.top + rc.height / 2) { after = false; break; }
      after = true;
    }
    DRAG.target = target && target.dataset.tbi !== DRAG.id ? target.dataset.tbi : null;
    DRAG.after = after;
    if (DRAG.target) target.classList.add(after ? 'drop-after' : 'drop-before');
    const body = $('#panel .panel-body'), br = body.getBoundingClientRect();
    if (e.clientY < br.top + 32) body.scrollTop -= 10; else if (e.clientY > br.bottom - 32) body.scrollTop += 10;
  });
  const dragEnd = e => {
    if (DRAG.id == null || e.pointerId !== DRAG.pid) return;
    const { id, target, after } = DRAG;
    DRAG.id = null;
    if (!target) { renderPanel(); return; }
    const order = tbOrder().filter(x => x !== id);
    order.splice(order.indexOf(target) + (after ? 1 : 0), 0, id);
    setClients({ tbOrder: order });
  };
  $('#panel').addEventListener('pointerup', dragEnd);
  $('#panel').addEventListener('pointercancel', dragEnd);

  function buildToolbar() {
    const out = [];
    for (const html of tbOrder().map(tbItemHtml)) {
      if (!html) continue;
      const sep = html.startsWith('<div class="tb-sep"');
      if (sep && (!out.length || out[out.length - 1].startsWith('<div class="tb-sep"'))) continue; // no doubled dividers
      out.push(html);
    }
    while (out.length && out[out.length - 1].startsWith('<div class="tb-sep"')) out.pop();
    $('#toolbar').innerHTML = out.join('');
    renderToolbarStats();
  }

  $('#toolbar').addEventListener('click', e => {
    const b = e.target.closest('[data-act], [data-btn]');
    if (!b) return;
    b.blur(); // so Space / Enter keep going to the PC
    if (b.dataset.btn) { closePop(); runButton(b.dataset.btn); return; }
    const act = b.dataset.act;
    if (TB_POP.includes(act)) return togglePop(act, b);
    closePop();
    if (act === 'keyboard') { kbd.focus(); resetKbd(); }
    if (act === 'mouse') toggleMouseLock();
    if (act === 'stats') cycleStats();
    if (act === 'fullscreen') toggleFullscreen();
    if (act === 'settings') openPanel();
    if (act === 'pin') { setClient('toolbarPin', !pinned()); if (!pinned()) showToolbar(1500); }
  });
  $('#toolbar').addEventListener('mouseenter', () => { S.tbHover = true; clearTimeout(S.tbTimer); });
  $('#toolbar').addEventListener('mouseleave', () => { S.tbHover = false; showToolbar(1800); });
  const edgeEl = $('#edge');
  edgeEl.addEventListener('mouseenter', () => showToolbar(2500)); // a real mouse only: touches are stopped below
  edgeEl.addEventListener('click', () => showToolbar(isTouch ? 6000 : 3000));
  edgeEl.addEventListener('touchstart', e => { e.preventDefault(); showToolbar(6000); }, { passive: false });
  document.documentElement.addEventListener('mouseleave', () => { edgeEl.classList.remove('near'); S.tbMouse = null; });

  function pinned() { return cfg('toolbarPin') === true && cfg('toolbar') !== 'hidden'; }
  // Room a pinned toolbar takes from the picture: its height plus the gaps around it.
  function pinnedSpace() {
    if (!pinned()) return 0;
    const tb = $('#toolbar');
    return ((['left', 'right'].includes(toolbarAt()) ? tb.offsetWidth : tb.offsetHeight) || 42) + 16;
  }
  function applyPin() {
    const tb = $('#toolbar');
    tb.classList.toggle('pinned', pinned());
    if (pinned()) { clearTimeout(S.tbTimer); tb.classList.add('show'); }
    $('#edge').classList.toggle('off', tb.classList.contains('show'));
  }
  // Called on every mouse move over the picture.
  function nearToolbar(x, y) {
    const at = toolbarAt();
    if (at === 'hidden' || pinned()) return;
    const fromEdge = at === 'bottom' ? innerHeight - 1 - y : at === 'left' ? x : at === 'right' ? innerWidth - 1 - x : y;
    if (fromEdge <= 8) showToolbar();
    const near = fromEdge < 110;
    if (near !== edgeEl.classList.contains('near')) edgeEl.classList.toggle('near', near);
    S.tbMouse = [x, y];
  }
  // The mouse is on or just around the open toolbar, so overshooting it a little does not make it hide.
  function mouseByToolbar() {
    if (!S.tbMouse) return false;
    const [x, y] = S.tbMouse, r = $('#toolbar').getBoundingClientRect();
    return x > r.left - 60 && x < r.right + 60 && y > r.top - 60 && y < r.bottom + 60;
  }
  function showToolbar(ms = 2500) {
    const tb = $('#toolbar');
    tb.classList.add('show');
    $('#edge').classList.add('off');
    clearTimeout(S.tbTimer);
    if (!pinned()) S.tbTimer = setTimeout(hideToolbar, ms * ({ quick: 0.5, slow: 2.5 }[cfg('tbDelay')] || 1));
  }
  function hideToolbar() {
    if (pinned()) return;
    if (S.tbHover || S.popFor || !$('#panel').hidden || mouseByToolbar()) { S.tbTimer = setTimeout(hideToolbar, S.tbHover || mouseByToolbar() ? 700 : 1500); return; }
    $('#toolbar').classList.remove('show');
    $('#edge').classList.remove('off');
  }
  function toggleToolbar() {
    const tb = $('#toolbar');
    if (pinned()) { closePop(); return; }
    if (tb.classList.contains('show')) { closePop(); tb.classList.remove('show'); $('#edge').classList.remove('off'); } else showToolbar(isTouch ? 6000 : 3000);
  }
  function cycleStats() {
    const order = ['compact', 'full', 'off'];
    setClient('stats', order[(order.indexOf(cfg('stats')) + 1) % order.length]);
  }

  function setClient(k, v) {
    prefs.client[k] = v;
    savePrefs();
    applyClientSettings();
    buildToolbar();
    if (!$('#panel').hidden) renderPanel();
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {});
    } catch {
      toast(/iPhone|iPad/.test(navigator.userAgent) ? 'For full screen on iPhone: Share → Add to Home Screen, then open it from there.' : 'Full screen is not available here.');
    }
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
    buildToolbar();
    setTimeout(layout, 50);
  });

  // ------------------------------------------------------------ sound volume
  const volume = () => Math.max(0, Math.min(200, Number(cfg('volume') ?? 100) || 0)) / 100;
  // WebRTC sound plays from its own element unless it needs boosting above 100% or night
  // mode; then it goes through the same sound graph as the web stream.
  function applyVolume() {
    const muted = cfg('sound') === false;
    const vol = volume();
    const night = cfg('nightMode') === true;
    const viaGraph = S.transport === 'webrtc' && S.audioEl && S.audioEl.srcObject && (vol > 1 || night);
    if (viaGraph) {
      ensureAudio();
      if (S.actx && !S.rtcSrc) {
        try { S.rtcSrc = S.actx.createMediaStreamSource(S.audioEl.srcObject); S.rtcSrc.connect(S.mix); } catch { S.rtcSrc = null; }
      }
      if (S.actx && S.actx.state !== 'running' && !muted) $('#unmute').hidden = false;
    } else if (S.rtcSrc) { try { S.rtcSrc.disconnect(); } catch { /* gone */ } S.rtcSrc = null; }
    if (S.audioEl) { S.audioEl.muted = muted || !!S.rtcSrc; S.audioEl.volume = Math.min(1, vol); }
    if (S.mix && S.gain) {
      try { S.mix.disconnect(); } catch { /* not connected */ }
      S.mix.connect(night && S.comp ? S.comp : S.gain);
      if (S.recDest) S.mix.connect(S.recDest);
    }
    if (S.gain) S.gain.gain.value = muted ? 0 : vol * (night ? 1.6 : 1); // night mode makes up the level it takes off
  }
  $('#pop').addEventListener('input', e => {
    if (e.target.id !== 'pop-volume') return;
    prefs.client.volume = Number(e.target.value);
    if (cfg('sound') === false && prefs.client.volume > 0) { prefs.client.sound = true; ensureAudio(); }
    applyVolume();
    $('#pop-volume-out').textContent = `${prefs.client.volume}%`;
  });
  $('#pop').addEventListener('change', e => { if (e.target.id === 'pop-volume') { savePrefs(); buildToolbar(); } });
  $('#pop').addEventListener('input', e => { if (e.target.id === 'sleep-time') showSleepWhen(); });

  const fmtBytes = b => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);

  // ------------------------------------------------------------ pausing the picture
  // A hidden tab (after a few seconds) or nobody using the stream: the PC stops sending the
  // picture, sound carries on. Saves data on school and mobile networks, the device's battery
  // and the PC's work. The picture is back, from a fresh keyframe, the moment it's needed.
  const PAUSE = { reasons: new Set(), sent: false, hideTimer: null, swallow: -1 };
  S.lastInputAt = performance.now();
  const pausable = () => S.gotFrame && !REC.rec && !document.pictureInPictureElement;
  function setPaused(reason, on) {
    if (on) PAUSE.reasons.add(reason); else PAUSE.reasons.delete(reason);
    renderPaused();
    const want = PAUSE.reasons.size > 0;
    if (want === PAUSE.sent) return;
    PAUSE.sent = want;
    S.paused = want;
    send({ t: 'pause', on: want });
    if (!want) {
      S.watchFrom = performance.now();
      if (S.transport === 'websocket' && S.gotFrame) { S.needKey = true; askKey(true); }
    }
  }
  function resendPause() { if (PAUSE.sent) send({ t: 'pause', on: true }); }
  function noteUse(e) {
    S.lastInputAt = performance.now();
    if (LOW.on && document.hasFocus()) restoreQuality();
    if (!PAUSE.reasons.has('idle')) return;
    if (e && e.type === 'keydown') PAUSE.swallow = e.timeStamp;
    setPaused('idle', false);
  }
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, noteUse, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    clearTimeout(PAUSE.hideTimer);
    if (!document.hidden) { S.lastInputAt = performance.now(); setPaused('hidden', false); return; }
    if (cfg('pauseHidden') === false) return;
    PAUSE.hideTimer = setTimeout(() => { if (document.hidden && pausable()) setPaused('hidden', true); }, 4000);
  });
  setInterval(() => {
    const mins = Number(cfg('pauseIdle') ?? 15);
    if (!mins || PAUSE.reasons.has('idle') || !pausable() || document.hidden) return;
    if (performance.now() - S.lastInputAt > mins * 60000) setPaused('idle', true);
  }, 5000);
  // Shown while paused for lack of use. It also catches the click that wakes it, so that click
  // doesn't land on the PC.
  function renderPaused() {
    let el = $('#paused');
    const mode = PAUSE.reasons.has('sound') ? 'sound' : PAUSE.reasons.has('idle') ? 'idle' : '';
    if (!mode) { if (el) el.hidden = true; return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'paused';
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
        if (e.target.closest('#paused-show')) { setPaused('sound', false); return; }
        if (el.dataset.mode === 'idle') noteUse(e);
      });
      $('#stream').appendChild(el);
    }
    if (el.dataset.mode !== mode) {
      el.dataset.mode = mode;
      el.innerHTML = mode === 'sound'
        ? `<div class="paused-card">${icon('volume')}<b>Sound only</b><span>The picture is off to save data.</span><button class="btn small" id="paused-show" type="button">Show picture</button></div>`
        : `<div class="paused-card">${icon('pause')}<b>Picture paused to save data</b><span>Move the mouse, tap or press a key to continue.</span></div>`;
    }
    el.hidden = false;
  }

  // ------------------------------------------------------------ lowest quality while nobody watches
  // This window behind another one for 20 s, or no input for a few minutes: the stream drops to
  // the lightest preset (not remembered on this device), and comes back the moment you return.
  const LOW = { on: false, saved: null, blurAt: 0 };
  S.low = LOW;
  const lightest = () => S.presets.reduce((a, p) => (!a || p.bitrateKbps < a.bitrateKbps ? p : a), null);
  const sameQuality = (a, b) => a && b && a.resolution === b.resolution && a.fps === b.fps && a.bitrateKbps === b.bitrateKbps;
  function checkLow() {
    if (!S.gotFrame || !S.ws) return;
    const t = performance.now();
    const away = cfg('lowAway') !== false && !document.hidden && !document.hasFocus() && LOW.blurAt && t - LOW.blurAt > 20000;
    const mins = Number(cfg('lowIdle') ?? 5);
    const idle = mins > 0 && t - S.lastInputAt > mins * 60000;
    const want = (away || idle) && !REC.rec && !document.pictureInPictureElement && !PAUSE.sent && !S.speedBusy;
    if (want && !LOW.on) {
      const lo = lightest();
      if (!lo || sameQuality(lo, S.stream)) return;
      LOW.saved = { resolution: S.stream.resolution, fps: S.stream.fps, bitrateKbps: S.stream.bitrateKbps };
      LOW.on = true;
      send({ t: 'quality', changes: { resolution: lo.resolution, fps: lo.fps, bitrateKbps: lo.bitrateKbps } });
    } else if (!want && LOW.on) restoreQuality();
  }
  function restoreQuality() {
    if (!LOW.on) return;
    LOW.on = false;
    if (LOW.saved) send({ t: 'quality', changes: LOW.saved });
    LOW.saved = null;
  }
  addEventListener('blur', () => { LOW.blurAt = performance.now(); });
  addEventListener('focus', () => { LOW.blurAt = 0; checkLow(); });
  setInterval(checkLow, 2000);

  // ------------------------------------------------------------ quality for each new network
  // The first time this device connects from a network, a connection test picks the preset;
  // it's remembered for that network for 30 days. A quality chosen by hand turns this off.
  const netKey = () => `beam.netq.${(S.welcome && S.welcome.ip) || 'any'}`;
  const useQuality = p => send({ t: 'quality', changes: { resolution: p.resolution, fps: p.fps, bitrateKbps: p.bitrateKbps } });
  function autoQuality() {
    if (S.autoQDone || cfg('autoQuality') === false || !remotePage() || (prefs.quality && Object.keys(prefs.quality).length)) return;
    S.autoQDone = true;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(netKey()) || 'null'); } catch { /* storage blocked */ }
    const known = saved && Date.now() - saved.at < 30 * 86400000 && S.presets.find(x => x.name === saved.name);
    if (known) { if (!sameQuality(known, S.stream)) useQuality(known); return; }
    setTimeout(() => { if (S.gotFrame && !S.speedBusy && !PAUSE.sent) runSpeedTest({ auto: true }); }, 4000);
  }

  // ------------------------------------------------------------ connection test
  // Times a download from the PC through this page's own connection, with the picture paused so
  // it measures what the connection can carry, then suggests the best quality preset for it.
  function recommendPreset(mbits) {
    const order = S.presets.map((p, i) => [p.bitrateKbps, i]).sort((a, b) => a[0] - b[0]);
    let best = order.length ? order[0][1] : 0;
    for (const [kbps, i] of order) if (kbps <= mbits * 1000 * 0.7) best = i; // leave 30 % spare
    return best;
  }
  function speedHtml() {
    const sp = S.speed;
    if (!sp) return '';
    const p = S.presets[sp.rec];
    const cur = S.stream;
    const using = p && p.resolution === cur.resolution && p.fps === cur.fps && p.bitrateKbps === cur.bitrateKbps;
    const num = sp.mbps >= 10 ? Math.round(sp.mbps) : sp.mbps.toFixed(1);
    return `<div class="speed"><div class="speed-nums"><b>${num}</b><span>Mb/s from the PC</span><b>${sp.ping != null ? Math.round(sp.ping) : '–'}</b><span>ms ping</span></div>`
      + (p ? `<p>Best fit: <b>${esc(p.name)}</b> · ${resLabel(p.resolution)} · ${p.fps} fps · ${mbps(p.bitrateKbps)} Mbps</p>`
        + (using ? '<p class="speed-ok">That\'s what you\'re using.</p>' : `<button class="btn primary small" data-speed-use="${sp.rec}">Use it</button>`) : '')
      + '</div>';
  }
  async function runSpeedTest(opts = {}) {
    if (S.speedBusy) return;
    S.speedBusy = true;
    refreshPop();
    setPaused('test', true);
    try {
      await new Promise(r => setTimeout(r, 400)); // let frames already on their way arrive
      const get = async n => {
        const t0 = performance.now();
        const r = await fetch(`/api/speedtest?n=${n}&r=${Math.random().toString(36).slice(2)}`, { cache: 'no-store', headers: authHeaders() });
        if (!r.ok) throw new Error(String(r.status));
        const b = await r.arrayBuffer();
        return { bytes: b.byteLength, ms: Math.max(1, performance.now() - t0) };
      };
      await get(262144); // warms the connection up
      let n = 1048576, res = await get(n);
      while (res.ms < 1200 && n < 32 * 1048576) { n = Math.min(32 * 1048576, n * 4); res = await get(n); }
      const mb = (res.bytes * 8) / (res.ms / 1000) / 1e6;
      S.speed = { mbps: mb, ping: S.ping.rtt, at: Date.now(), rec: recommendPreset(mb) };
    } catch {
      toast('The connection test didn\'t work. Try again in a moment.', 'error');
    } finally {
      setPaused('test', false);
      S.speedBusy = false;
    }
    if (opts.auto) {
      const p = S.speed && S.presets[S.speed.rec];
      if (!p) return;
      if (!sameQuality(p, S.stream)) useQuality(p);
      try { localStorage.setItem(netKey(), JSON.stringify({ name: p.name, at: Date.now(), mbps: Math.round(S.speed.mbps) })); } catch { /* storage blocked */ }
      toast(`Quality set to ${p.name} for this network (${S.speed.mbps >= 10 ? Math.round(S.speed.mbps) : S.speed.mbps.toFixed(1)} Mb/s). Change it any time in Quality.`);
      return;
    }
    refreshPop();
    const pop = $('#pop');
    if (!pop.hidden) pop.scrollTop = pop.scrollHeight; // the result is at the bottom of the menu
    const best = S.speed && S.presets[S.speed.rec];
    if (best) toast(`Your connection: ${S.speed.mbps >= 10 ? Math.round(S.speed.mbps) : S.speed.mbps.toFixed(1)} Mb/s. Best fit: ${best.name}.`);
  }
  // Redraws the open menu in place (e.g. when a result comes in).
  function refreshPop() {
    const kind = S.popFor;
    const btn = kind && $(`#toolbar [data-act="${kind}"]`);
    if (!btn) return;
    S.popFor = null;
    togglePop(kind, btn);
  }

  // ------------------------------------------------------------ screenshots, clips, picture-in-picture
  // All of it happens in this browser: the PC and the stream don't notice. Files go to Downloads.
  const REC_MAX_MIN = 10;
  const REC = { rec: null, chunks: [], started: 0, timer: null, mime: '', stream: null };
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; };
  const fileTitle = () => ((S.welcome && S.welcome.appName) || 'Beam Remote').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Beam Remote';
  const fmtDur = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const recTime = () => fmtDur((Date.now() - REC.started) / 1000);
  const pipSupported = () => !!document.pictureInPictureEnabled;

  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // The full-resolution frame, without this device's picture adjustments.
  async function screenshot() {
    if (!S.gotFrame) { toast('No picture yet.'); return; }
    let c = $('#canvas');
    if (S.transport === 'webrtc') {
      const v = $('#video');
      if (!v.videoWidth) { toast('No picture yet.'); return; }
      c = document.createElement('canvas');
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
    }
    const blob = await new Promise(r => { try { c.toBlob(r, 'image/png'); } catch { r(null); } });
    if (!blob) { toast('Screenshots don\'t work in this browser.', 'error'); return; }
    saveBlob(blob, `${fileTitle()} ${stamp()}.png`);
    toast('Screenshot saved to Downloads');
  }

  function recMime() {
    if (typeof MediaRecorder !== 'function') return null;
    return ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find(m => MediaRecorder.isTypeSupported(m)) || '';
  }
  // MP4 first: it plays almost everywhere and keeps its length; WebM where MP4 can't be recorded.
  // Picture and full-level sound (not affected by this device's volume or mute).
  function recStream() {
    if (S.transport === 'webrtc') {
      const v = $('#video').srcObject;
      const video = v ? v.getVideoTracks() : [];
      const audio = S.audioEl && S.audioEl.srcObject ? S.audioEl.srcObject.getAudioTracks() : [];
      return video.length ? new MediaStream([...video, ...audio]) : null;
    }
    const c = $('#canvas');
    if (!c.captureStream) return null;
    const out = c.captureStream(Math.min(60, (S.stream && S.stream.fps) || 60));
    ensureAudio();
    if (S.actx && S.mix) {
      if (!S.recDest) { S.recDest = S.actx.createMediaStreamDestination(); S.mix.connect(S.recDest); }
      for (const t of S.recDest.stream.getAudioTracks()) out.addTrack(t);
    }
    return out;
  }
  function toggleRecording() { if (REC.rec) stopRecording(); else startRecording(); }
  function startRecording() {
    if (!S.gotFrame) { toast('No picture yet.'); return; }
    const mime = recMime();
    if (mime === null) { toast('This browser can\'t record. Try Chrome or Edge.', 'error'); return; }
    const stream = recStream();
    if (!stream) { toast('Recording isn\'t available here.', 'error'); return; }
    let rec;
    try { rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 6e6, audioBitsPerSecond: 128000 }); } catch {
      toast('This browser can\'t record this stream.', 'error');
      return;
    }
    Object.assign(REC, { rec, chunks: [], started: Date.now(), mime: rec.mimeType || mime || 'video/webm', stream });
    rec.ondataavailable = e => { if (e.data && e.data.size) REC.chunks.push(e.data); };
    rec.onstop = finishRecording;
    rec.start(1000);
    REC.timer = setInterval(() => {
      renderRec();
      if (Date.now() - REC.started > REC_MAX_MIN * 60000) { toast(`Clips stop after ${REC_MAX_MIN} minutes.`); stopRecording(); }
    }, 500);
    renderRec();
    buildToolbar();
    toast('Recording. Stop it from the capture button, the red label or Ctrl+Alt+Shift+R.');
  }
  function stopRecording() {
    if (REC.rec && REC.rec.state !== 'inactive') REC.rec.stop(); // saves in finishRecording
    else finishRecording();
  }
  function finishRecording() {
    if (!REC.rec) return;
    clearInterval(REC.timer);
    const { mime, chunks, started, stream } = REC;
    // Only the canvas capture belongs to the recording; WebRTC's tracks are the live stream.
    if (S.transport !== 'webrtc' && stream) for (const t of stream.getVideoTracks()) t.stop();
    Object.assign(REC, { rec: null, chunks: [], stream: null });
    renderRec();
    buildToolbar();
    if (!chunks.length) { toast('Nothing was recorded.'); return; }
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    saveBlob(new Blob(chunks, { type: mime.split(';')[0] }), `${fileTitle()} clip ${stamp()}.${ext}`);
    toast(`Clip saved to Downloads (${fmtDur((Date.now() - started) / 1000)})`);
  }
  // A small "REC 0:42" label over the stream while recording; clicking it stops.
  function renderRec() {
    let el = $('#rec');
    if (!REC.rec) { if (el) el.hidden = true; return; }
    if (!el) {
      el = document.createElement('button');
      el.id = 'rec'; el.type = 'button'; el.title = 'Stop recording';
      el.addEventListener('click', stopRecording);
      $('#stream').appendChild(el);
    }
    el.hidden = false;
    el.classList.toggle('low', cfg('stats') !== 'off' && (cfg('statsPosition') || 'top-left') === 'top-right');
    el.innerHTML = `<i></i>REC ${recTime()}`;
  }

  // The stream in the browser's small floating window, to watch the PC while doing something else.
  async function togglePip() {
    try {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return; }
      if (!S.gotFrame) { toast('No picture yet.'); return; }
      let v = $('#video');
      if (S.transport !== 'webrtc') {
        if (!S.pipVideo) {
          S.pipVideo = document.createElement('video');
          S.pipVideo.muted = true; S.pipVideo.playsInline = true; S.pipVideo.className = 'pip-src';
          document.body.appendChild(S.pipVideo);
          S.pipVideo.addEventListener('leavepictureinpicture', () => {
            const st = S.pipVideo.srcObject;
            if (st) st.getTracks().forEach(t => t.stop());
            S.pipVideo.srcObject = null;
          });
        }
        S.pipVideo.srcObject = $('#canvas').captureStream(30);
        await S.pipVideo.play();
        v = S.pipVideo;
      }
      v.disablePictureInPicture = false;
      await v.requestPictureInPicture();
      v.addEventListener('leavepictureinpicture', () => { if (v.id === 'video') v.disablePictureInPicture = true; }, { once: true });
      toast('The stream keeps playing in a small window.');
    } catch {
      toast('Picture-in-picture isn\'t available in this browser.', 'error');
    }
  }

  // ------------------------------------------------------------ popovers
  const KEYS = macHost ? [
    ['Switch app', ['MetaLeft', 'Tab'], '⌘ Tab'],
    ['Spotlight search', ['MetaLeft', 'Space'], '⌘ Space'],
    ['Mission Control', ['ControlLeft', 'ArrowUp'], '⌃ ↑'],
    ['Force Quit', ['AltLeft', 'MetaLeft', 'Escape'], '⌥ ⌘ Esc'],
    ['Close window', ['MetaLeft', 'KeyW'], '⌘ W'],
    ['Quit app', ['MetaLeft', 'KeyQ'], '⌘ Q'],
    ['Show desktop', ['F11'], 'F11'],
    ['Screenshot tool', ['ShiftLeft', 'MetaLeft', 'Digit5'], '⇧ ⌘ 5'],
    ['Copy', ['MetaLeft', 'KeyC'], '⌘ C'],
    ['Paste', ['MetaLeft', 'KeyV'], '⌘ V'],
    ['Undo', ['MetaLeft', 'KeyZ'], '⌘ Z'],
    ['Select all', ['MetaLeft', 'KeyA'], '⌘ A'],
  ] : [
    ['Task Manager', ['ControlLeft', 'ShiftLeft', 'Escape'], 'Ctrl+Shift+Esc'],
    ['Windows key', ['MetaLeft'], 'Win'],
    ['Show desktop', ['MetaLeft', 'KeyD'], 'Win+D'],
    ['Switch window', ['AltLeft', 'Tab'], 'Alt+Tab'],
    ['Task view', ['MetaLeft', 'Tab'], 'Win+Tab'],
    ['Close window', ['AltLeft', 'F4'], 'Alt+F4'],
    ['File Explorer', ['MetaLeft', 'KeyE'], 'Win+E'],
    ['Screenshot tool', ['MetaLeft', 'ShiftLeft', 'KeyS'], 'Win+Shift+S'],
    ['Copy', ['ControlLeft', 'KeyC'], 'Ctrl+C'],
    ['Paste', ['ControlLeft', 'KeyV'], 'Ctrl+V'],
    ['Undo', ['ControlLeft', 'KeyZ'], 'Ctrl+Z'],
    ['Select all', ['ControlLeft', 'KeyA'], 'Ctrl+A'],
  ];
  const PAD = [['Esc', 'Escape'], ['Tab', 'Tab'], ['↑', 'ArrowUp'], ['Del', 'Delete'], ['Enter', 'Enter'], ['←', 'ArrowLeft'], ['↓', 'ArrowDown'], ['→', 'ArrowRight']];

  function togglePop(kind, btn) {
    if (S.popFor === kind) return closePop();
    const pop = $('#pop');
    S.popFor = kind;
    let html = '';
    if (kind === 'quality') {
      const cur = S.stream;
      html = '<h4>Quality</h4>' + S.presets.map((p, i) => {
        const on = p.resolution === cur.resolution && p.fps === cur.fps && p.bitrateKbps === cur.bitrateKbps;
        return `<button class="menu-item ${on ? 'active' : ''}" data-preset="${i}"><span>${esc(p.name)}</span><small>${resLabel(p.resolution)} · ${p.fps} fps · ${mbps(p.bitrateKbps)} Mbps</small></button>`;
      }).join('') + `<button class="menu-item" data-open="stream"><span>Custom…</span><small>${resLabel(cur.resolution)} · ${cur.fps} fps · ${mbps(cur.bitrateKbps)} Mbps</small></button>`
        + '<h4>Latency</h4>' + [
        ['lowest', 'Shown on arrival'],
        ['balanced', 'Small buffer'],
        ['smooth', 'For weak networks'],
      ].map(([mode, note]) => `<button class="menu-item ${latencyMode() === mode ? 'active' : ''}" data-latency="${mode}"><span>${LATENCY_NAMES[mode]}</span><small>${note}</small></button>`).join('')
        + '<h4>Connection</h4>' + speedHtml()
        + `<button class="menu-item" data-speed="test" ${S.speedBusy ? 'disabled' : ''}><span>${S.speedBusy ? 'Testing…' : S.speed ? 'Test again' : 'Test my connection'}</span><small>About 3 seconds</small></button>`;
    } else if (kind === 'pads') {
      const list = [...PADS.entries()];
      const state = p => (p.error === 'nodriver' ? 'PC needs the driver' : p.error ? 'Not connected' : p.player ? `Player ${p.player}` : 'Connecting…');
      html = '<h4>Controllers</h4>' + (list.length
        ? list.map(([, p]) => `<div class="menu-item static"><span>${esc(p.name)}</span><small>${state(p)}</small></div>`).join('')
        : '<p class="pop-note">Connect a controller to this device (USB or Bluetooth) and press any button. It works on the PC as an Xbox controller.</p>')
        + (S.controllers && S.controllers.driver === 'missing' ? '<p class="pop-note">Your PC needs its one-time controller driver: on the PC, open the app, then Controllers, Install controller driver.</p>' : '')
        + `<button class="menu-item" data-padopt="vibration"><span>Vibration</span><small>${cfg('controllerVibration') === false ? 'Off' : 'On'}</small></button>`
        + (isTouch ? `<button class="menu-item ${cfg('touchController') === true ? 'active' : ''}" data-padopt="touch"><span>On-screen controller</span><small>${cfg('touchController') === true ? 'Shown' : 'Hidden'}</small></button>` : '')
        + (hasKeyboard() ? `<h4>Keyboard and mouse</h4><button class="menu-item ${cfg('keyController') === true ? 'active' : ''}" data-padopt="keys"><span>Use as a controller</span><small>${cfg('keyController') === true ? 'On' : 'Off'} · Ctrl+Alt+Shift+G</small></button>
        <button class="menu-item" data-open="controller"><span>Change keybinds…</span></button>` : '');
    } else if (kind === 'cover') {
      const cv = S.cover || { choices: [] };
      html = '<h4>This PC\'s monitor</h4>' + cv.choices.map(c => `<button class="menu-item ${c.id === cv.mode ? 'active' : ''}" data-cover="${esc(c.id)}"><span>${esc(c.label)}</span></button>`).join('')
        + `<p class="pop-note">${cv.peek ? 'Someone at the PC is showing the screen (Ctrl+Alt+Shift+H).' : 'Only the monitor at the PC changes. You still see the real screen.'}</p>`;
    } else if (kind === 'display') {
      html = '<h4>Screen</h4>' + S.displays.map(d => `<button class="menu-item ${String(d.id) === String(S.display) ? 'active' : ''}" data-display="${esc(d.id)}"><span>${esc(d.name)}${d.primary ? ' (main)' : ''}</span><small>${d.width}×${d.height} · ${d.refresh} Hz</small></button>`).join('');
    } else if (kind === 'keys') {
      html = '<h4>Send keys</h4>' + KEYS.map((k, i) => `<button class="menu-item" data-key="${i}"><span>${k[0]}</span><kbd>${k[2]}</kbd></button>`).join('')
        + `<h4>Keys</h4><div class="keypad">${PAD.map((k, i) => `<button class="key" data-pad="${i}">${k[0]}</button>`).join('')}</div>
        ${macHost ? '' : '<p class="pop-note">Ctrl+Alt+Del can\'t be sent by any app. Use Task Manager instead.</p>'}`;
    } else if (kind === 'clipboard') {
      const canRead = !!(navigator.clipboard && navigator.clipboard.readText);
      html = `<h4>Clipboard</h4>
        ${canRead ? '<button class="menu-item" data-clip="send"><span>Send my clipboard to the PC</span></button>' : ''}
        ${S.remoteClipboard ? '<button class="menu-item" data-clip="get"><span>Copy the PC\'s clipboard here</span></button>' : ''}
        <h4>Type on the PC</h4>
        <div class="pop-pad"><textarea id="type-text" placeholder="Text to type on the PC. Works where paste doesn't."></textarea>
        <div class="row end"><button class="btn primary small" data-clip="type">Type it</button></div></div>`;
    } else if (kind === 'sound') {
      const on = cfg('sound') !== false;
      const v = Math.round(volume() * 100);
      html = `<h4>Sound</h4>
        <button class="menu-item ${on ? 'active' : ''}" data-snd="toggle"><span>${on ? 'Sound on' : 'Sound off'}</span><small>${on ? 'Click to mute' : 'Click to play'}</small></button>
        <div class="pop-vol"><span>Volume</span><input type="range" min="0" max="200" step="5" value="${v}" id="pop-volume" aria-label="Volume"><output id="pop-volume-out">${v}%</output></div>
        <button class="menu-item ${cfg('nightMode') === true ? 'active' : ''}" data-snd="night"><span>Night mode</span><small>Evens out loud and quiet</small></button>
        <button class="menu-item ${PAUSE.reasons.has('sound') ? 'active' : ''}" data-snd="only"><span>Sound only</span><small>Picture off, saves data</small></button>`;
    } else if (kind === 'capture') {
      const inPip = !!document.pictureInPictureElement;
      html = `<h4>Capture</h4>
        <button class="menu-item" data-cap="shot"><span>Screenshot</span><kbd>Ctrl+Alt+Shift+P</kbd></button>
        <button class="menu-item ${REC.rec ? 'active' : ''}" data-cap="rec"><span>${REC.rec ? `Stop recording · ${recTime()}` : 'Record a clip'}</span><kbd>Ctrl+Alt+Shift+R</kbd></button>
        ${pipSupported() ? `<button class="menu-item ${inPip ? 'active' : ''}" data-cap="pip"><span>${inPip ? 'Close picture-in-picture' : 'Picture-in-picture'}</span><small>Small floating window</small></button>` : ''}
        <p class="pop-note">Saved to this device's Downloads, with sound. Clips stop by themselves after ${REC_MAX_MIN} minutes.</p>`;
    } else if (kind === 'power') {
      html = `<h4>${esc((S.welcome && S.welcome.appName) || 'Beam Remote')}</h4>
        <button class="menu-item" data-power="disconnect"><span>Disconnect</span><small>PC keeps running</small></button>
        <button class="menu-item" data-power="signout"><span>Sign out</span><small>Needs the password next time</small></button>
        ${macHost ? '' : `<p class="pop-note">Restart or sleep this PC with the ${icon('restart')} button.</p>`}`;
    } else if (kind === 'pcpower') {
      const allowed = S.restart && S.restart.allowed;
      html = `<h4>Stuck?</h4>
        ${FIXES.map(([id, label, , note]) => `<button class="menu-item" data-fix="${id}"><span>${label}</span>${hotkeyOf(id) ? `<kbd>${esc(comboText(hotkeyOf(id)))}</kbd>` : `<small>${note}</small>`}</button>`).join('')}
        ${macHost ? '' : '<h4>This PC</h4>'}
        ${allowed ? `<button class="menu-item" data-power="sleep"><span>Sleep until…</span><small>Wakes up by itself</small></button>
        <button class="menu-item" data-power="restart"><span>Restart this PC</span><small>${S.restart.autoSignIn ? 'Comes back by itself' : 'Someone has to sign in after'}</small></button>`
          : macHost ? '' : '<p class="pop-note">Sleeping or restarting this PC from here is turned off in the app on the PC (Power & sign-in).</p>'}`;
    } else if (kind === 'sleep') {
      html = sleepHtml();
    } else if (kind === 'profiles') {
      const P = profiles();
      html = '<h4>Profile</h4>' + P.list.map(p => `<button class="menu-item ${p.id === P.active ? 'active' : ''}" data-prof-use="${esc(p.id)}"><span>${esc(p.name)}</span>${p.apps && p.apps.length ? `<small>${esc(p.apps.slice(0, 2).join(', '))}${p.apps.length > 2 ? '…' : ''}</small>` : ''}</button>`).join('')
        + '<button class="menu-item" data-open="profiles"><span>Manage profiles…</span></button>';
    }
    pop.innerHTML = html;
    pop.hidden = false;
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const at = toolbarAt();
    let left, top;
    if (at === 'left' || at === 'right') {
      top = clamp(r.top + r.height / 2 - h / 2, 8, Math.max(8, innerHeight - h - 8));
      left = at === 'left' ? Math.min(innerWidth - w - 8, r.right + 10) : Math.max(8, r.left - w - 10);
    } else {
      left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8);
      top = at === 'bottom' ? Math.max(8, r.top - h - 10) : Math.min(innerHeight - h - 8, r.bottom + 10);
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    clearTimeout(S.tbTimer);
  }
  function closePop() { $('#pop').hidden = true; S.popFor = null; }
  const resLabel = r => (r === 'native' ? 'Native' : r);

  $('#pop').addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.preset != null) {
      const p = S.presets[+d.preset];
      applyQuality({ resolution: p.resolution, fps: p.fps, bitrateKbps: p.bitrateKbps }, true);
      toast(`Quality: ${p.name}`);
      closePop();
    } else if (d.latency) { closePop(); setLatencyMode(d.latency); }
    else if (d.cover) { closePop(); send({ t: 'cover', mode: d.cover }); }
    else if (d.speed === 'test') runSpeedTest();
    else if (d.speedUse != null) {
      const p = S.presets[+d.speedUse];
      if (p) { applyQuality({ resolution: p.resolution, fps: p.fps, bitrateKbps: p.bitrateKbps }, true); toast(`Quality: ${p.name}`); }
      closePop();
    }
    else if (d.snd === 'toggle') {
      closePop();
      setClient('sound', cfg('sound') === false);
      if (cfg('sound') !== false) { ensureAudio(); playSound(); }
      toast(cfg('sound') === false ? 'Sound off' : 'Sound on');
    }
    else if (d.snd === 'night') { setClient('nightMode', cfg('nightMode') !== true); toast(cfg('nightMode') === true ? 'Night mode on' : 'Night mode off'); refreshPop(); }
    else if (d.snd === 'only') { closePop(); setPaused('sound', !PAUSE.reasons.has('sound')); }
    else if (d.cap === 'shot') { closePop(); screenshot(); }
    else if (d.cap === 'rec') { closePop(); toggleRecording(); }
    else if (d.cap === 'pip') { closePop(); togglePip(); }
    else if (d.padopt === 'vibration') { closePop(); setClient('controllerVibration', cfg('controllerVibration') === false); toast(`Controller vibration ${cfg('controllerVibration') === false ? 'off' : 'on'}`); }
    else if (d.padopt === 'touch') { closePop(); setClient('touchController', cfg('touchController') !== true); }
    else if (d.padopt === 'keys') { closePop(); toggleKeyController(); }
    else if (d.open) { closePop(); openPanel(d.open); }
    else if (d.display) { send({ t: 'display', id: d.display }); S.display = d.display; closePop(); toast('Switching screen…'); }
    else if (d.key != null) { sendInput(['c', KEYS[+d.key][1]]); }
    else if (d.pad != null) { sendInput(['c', [PAD[+d.pad][1]]]); }
    else if (d.clip === 'send') {
      try { const text = await navigator.clipboard.readText(); if (text) { send({ t: 'clipboard', text: text.slice(0, 100000) }); toast(macHost ? 'Clipboard sent. Press ⌘V to paste it on the Mac.' : 'Clipboard sent. Press Ctrl+V on the PC to paste.'); } else toast('Your clipboard is empty.'); } catch { toast('The browser did not allow reading the clipboard.', 'error'); }
      closePop();
    } else if (d.clip === 'get') {
      try { await navigator.clipboard.writeText(S.remoteClipboard); toast('Copied.'); } catch { toast('The browser did not allow writing the clipboard.', 'error'); }
      closePop();
    } else if (d.clip === 'type') {
      const t = $('#type-text').value;
      if (t) { sendInput(['t', t]); toast(`Typed ${t.length} characters.`); }
      closePop();
    } else if (d.power === 'disconnect') { closePop(); disconnect(); }
    else if (d.power === 'signout') { closePop(); signOut(); }
    else if (d.power === 'restart') { closePop(); confirmRestart(); }
    else if (d.power === 'sleep') { closePop(); togglePop('sleep', $('#toolbar [data-act="pcpower"]') || b); }
    else if (d.fix) { closePop(); runFix(d.fix); }
    else if (d.profUse) { closePop(); if (switchProfile(d.profUse)) toast(`Profile: ${activeProfile().name}`); }
    else if (d.sleepFor) { setSleepTime(Date.now() + Number(d.sleepFor) * 60000); }
    else if (d.sleep === 'go') confirmSleep();
  });
  document.addEventListener('mousedown', e => { if (S.popFor && !e.target.closest('#pop, #toolbar')) closePop(); }, true);

  function onRemoteClipboard(text) {
    if (cfg('clipboardSync') === false || typeof text !== 'string') return;
    S.remoteClipboard = text;
    if (navigator.clipboard && navigator.clipboard.writeText && document.hasFocus()) navigator.clipboard.writeText(text).catch(() => {});
  }

  // The PC learns the mode at once (WebSocket queueing follows right away); a WebRTC stream is
  // restarted, since "show each frame at once" is agreed when it starts.
  function setLatencyMode(mode) {
    if (!LATENCY_MODES.includes(mode) || mode === latencyMode()) return;
    prefs.client.latency = mode;
    savePrefs();
    send({ t: 'latency', mode });
    toast(`Latency: ${LATENCY_NAMES[mode]}`);
    if (S.transport === 'webrtc' && S.pc) restartTransport();
    if (!$('#panel').hidden) renderPanel();
  }

  function applyQuality(changes, replace) {
    prefs.quality = replace ? { ...changes } : { ...(prefs.quality || {}), ...changes };
    savePrefs();
    S.stream = { ...S.stream, ...changes };
    send({ t: 'quality', changes, save: !!prefs.saveDefault });
  }

  // ------------------------------------------------------------ settings drawer
  const TABS = [
    ['stream', 'Stream'], ['controls', 'Controls'], ['controller', 'Controller'], ['display', 'Picture'], ['look', 'Look'], ['toolbar', 'Toolbar'], ['profiles', 'Profiles'], ['about', 'About'],
  ].filter(([id]) => !macHost || id !== 'controller'); // no virtual controllers on a Mac
  const TAB_KEYS = {
    stream: ['client.latency', 'stream.resolution', 'stream.fps', 'stream.bitrateKbps', 'stream.codec', 'stream.audio', 'stream.audioQuality', 'stream.contentHint', 'stream.degradation', 'client.autoQuality'],
    controls: ['client.mouseMode', 'client.touchMode', 'client.localCursor', 'client.scrollSpeed', 'client.invertScroll', 'client.clipboardSync', 'client.controllerVibration', 'client.touchController'],
    controller: ['client.keyController', 'client.keyControllerMouse', 'client.keyControllerSens', 'client.keyControllerBoost', 'client.keyControllerInvert', 'client.keyControllerPass'],
    display: ['client.scaleMode', 'client.smoothing', 'client.sound', 'client.volume', 'client.nightMode', 'client.lowAway', 'client.lowIdle', 'client.pauseHidden', 'client.pauseIdle'],
    overlay: ['client.stats', 'client.statsPosition'],
    toolbar: ['client.toolbar'],
  };
  if (macHost) { TAB_KEYS.controls = TAB_KEYS.controls.filter(k => !/Controller/i.test(k)); TAB_KEYS.controller = []; }

  function openPanel(tab) {
    if (tab) S.panelTab = tab;
    $('#panel').hidden = false;
    renderPanel();
    clearTimeout(S.tbTimer);
  }
  function closePanel() { $('#panel').hidden = true; S.panelSearch = ''; S.kcBinding = null; S.hkBinding = null; S.btnEdit = null; S.iconPick = null; S.profRename = null; showToolbar(1500); }

  // Bitrate slider is logarithmic: fine steps at the low end, big steps at the top.
  const BMIN = 300, BMAX = 150000;
  const toSlider = k => Math.round((Math.log(k / BMIN) / Math.log(BMAX / BMIN)) * 1000);
  const fromSlider = v => {
    const k = BMIN * (BMAX / BMIN) ** (v / 1000);
    const step = k < 2000 ? 100 : k < 20000 ? 500 : 1000;
    return Math.round(k / step) * step;
  };

  function settingHtml(key) {
    const rule = S.schema[key];
    if (!rule) return '';
    const isStream = key.startsWith('stream.');
    const k = key.split('.')[1];
    const value = isStream ? S.stream[k] : cfg(k);
    const help = rule.help ? `<p class="help">${esc(rule.help)}</p>` : '';
    if (key === 'client.touchMode' && !isTouch) return '';
    if ((key === 'client.mouseMode' || key === 'client.localCursor') && isTouch && !matchMedia('(pointer: fine)').matches) return '';
    if (rule.type === 'bool') {
      return `<div class="setting"><label class="switch"><span>${esc(rule.label)}</span><input type="checkbox" data-key="${key}" ${value ? 'checked' : ''}></label>${help}</div>`;
    }
    if (rule.type === 'enum' || rule.type === 'enumInt') {
      const opts = rule.values.map((v, i) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(rule.labels ? rule.labels[i] : `${v}${key === 'stream.fps' ? ' fps' : ''}`)}</option>`).join('');
      return `<div class="setting"><label class="title">${esc(rule.label)}</label><select data-key="${key}">${opts}</select>${help}</div>`;
    }
    if (key === 'stream.bitrateKbps') {
      return `<div class="setting"><label class="title">${esc(rule.label.replace(' (kbps)', ''))}<output id="br-out">${mbps(value)} Mbps</output></label>
        <input type="range" min="0" max="1000" value="${toSlider(value)}" data-key="${key}" data-log="1">${help}</div>`;
    }
    if (rule.type === 'num' || rule.type === 'int') {
      return `<div class="setting"><label class="title">${esc(rule.label)}<output>${value}</output></label>
        <input type="range" min="${rule.min}" max="${rule.max}" step="${rule.step || 1}" value="${value}" data-key="${key}">${help}</div>`;
    }
    return '';
  }

  function renderPanel() {
    if (S.btnEdit) readDraft();
    const p = $('#panel');
    if (S.panelTab === 'overlay') S.panelTab = 'look';
    const tab = S.panelTab;
    const oldBody = p.querySelector('.panel-body');
    const keepScroll = oldBody && S.renderedTab === tab && !S.panelSearch ? oldBody.scrollTop : 0;
    let body = '';
    if (tab === 'stream') {
      const cur = S.stream;
      body += `<div class="setting"><label class="title">Presets</label><div class="chips">${S.presets.map((pr, i) => {
        const on = pr.resolution === cur.resolution && pr.fps === cur.fps && pr.bitrateKbps === cur.bitrateKbps;
        return `<button class="chip-btn ${on ? 'active' : ''}" data-preset="${i}">${esc(pr.name)}</button>`;
      }).join('')}</div></div>`;
      body += TAB_KEYS.stream.map(settingHtml).join('');
      const t = wantedTransport();
      body += `<div class="setting"><label class="title">Connection type (this device)</label><select data-local="transport">
        ${[['auto', 'Auto (best available)'], ['webrtc', 'WebRTC (direct, lowest latency)'], ['websocket', 'WebSocket (works through any tunnel)']].map(([v, l]) => `<option value="${v}" ${v === t ? 'selected' : ''}>${l}</option>`).join('')}
        </select><p class="help">Now: ${S.transport === 'webrtc' ? 'WebRTC' : 'WebSocket'}.${canWs() ? '' : ' WebSocket mode needs an https:// address.'}</p></div>`;
      body += `<div class="setting"><label class="switch"><span>Save changes as the PC's defaults</span><input type="checkbox" data-local="saveDefault" ${prefs.saveDefault ? 'checked' : ''}></label>
        <p class="help">Off: changes last for this session and are remembered on this device only.</p></div>`;
    } else if (tab === 'controls') {
      body += TAB_KEYS.controls.map(settingHtml).join('');
      body += tpLayoutHtml();
      if (!macHost) body += `<div class="setting"><label class="switch"><span>Use ⌘ Command as Ctrl (Mac keyboards)</span><input type="checkbox" data-key="client.metaAsCtrl" ${cfg('metaAsCtrl') ? 'checked' : ''}></label></div>`;
      else if (!isMac || cfg('ctrlAsCmd')) body += `<div class="setting"><label class="switch"><span>Use Ctrl as ⌘ Command</span><input type="checkbox" data-key="client.ctrlAsCmd" ${cfg('ctrlAsCmd') ? 'checked' : ''}></label><p class="help">Ctrl+C copies and Ctrl+V pastes on the Mac. The Windows key works as Control, and so does the right Ctrl key.</p></div>`;
      body += hotkeysHtml();
      body += `<div class="setting"><label class="title">Shortcuts</label><div class="kv">
        <span>Ctrl+Alt+Shift+M</span><b>Show the toolbar (or use the tab at the top)</b><span>Ctrl+Alt+Shift+S</span><b>Cycle the stats overlay</b>
        <span>Ctrl+Alt+Shift+F</span><b>Full screen</b><span>Ctrl+Alt+Shift+P</span><b>Save a screenshot</b>
        <span>Ctrl+Alt+Shift+R</span><b>Start or stop recording a clip</b>${macHost ? '' : '<span>Ctrl+Alt+Shift+G</span><b>Keyboard and mouse as a controller</b>'}<span>Esc</span><b>Release a locked mouse</b></div>
        ${isTouch ? `<p class="help">Touchpad: drag to move · tap to click · double-tap and drag to drag · two-finger tap or long press for right-click · two fingers to scroll · pinch to zoom · tap the tab at the top, or three-finger tap, for the toolbar.</p>` : ''}</div>`;
    } else if (tab === 'controller') {
      body += controllerTabHtml();
    } else if (tab === 'display') {
      body += TAB_KEYS.display.map(settingHtml).join('');
      body += `<div class="setting"><label class="title">Adjustments</label><div class="chips">${PIC_PRESETS.map(([name, v]) => `<button class="chip-btn ${picPresetActive(v) ? 'active' : ''}" data-pic-preset="${esc(name)}">${esc(name)}</button>`).join('')}</div>
        <p class="help">Changes only how this device shows the picture. The PC and the stream are not affected.</p></div>`;
      body += PIC_KEYS.map(k => settingHtml(`client.${k}`)).join('');
    } else if (tab === 'look') {
      body += lookTabHtml();
    } else if (tab === 'toolbar') {
      body += toolbarTabHtml();
    } else if (tab === 'profiles') {
      body += profilesTabHtml();
    } else if (tab === 'about') {
      const s = S.stats;
      body += `<div class="setting"><div class="kv">
        <span>PC</span><b>${esc((S.welcome && S.welcome.appName) || '')}</b>
        <span>This device</span><b>${esc((S.welcome && S.welcome.device) || '')}</b>
        <span>Connection</span><b>${S.transport === 'webrtc' ? 'WebRTC' : 'WebSocket'} · ${esc(s.route || '–')}</b>
        <span>Video</span><b>${esc(s.codec || '–')} ${s.w ? `${s.w}×${s.h}` : ''}</b>
        <span>Decoder</span><b>${esc(s.decoder || '–')}</b>
        <span>PC encoder</span><b>${esc(s.encoder || '–')}</b>
        <span>Control</span><b>${S.control ? 'Keyboard and mouse' : 'View only'}</b>
        <span>Version</span><b>${esc((S.welcome && S.welcome.version) || '')}</b></div></div>
        ${updateRowHtml()}
        <div class="setting"><button class="btn" data-local="reset">Reset this device's settings</button>
        <p class="help">Clears quality, controls and overlay choices saved in this browser. The PC's own settings are not changed.</p></div>`;
    }
    const q = S.panelSearch || '';
    const P = profileList().length > 1 ? profiles() : null;
    const pick = P ? `<select class="prof-pick" id="prof-pick" title="Profile in use: changes save to it" aria-label="Profile">${P.list.map(x => `<option value="${esc(x.id)}" ${x.id === P.active ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '';
    p.innerHTML = `<div class="panel-head"><h3>Settings</h3>${pick}<button class="tb-btn" data-close="1" title="Close">${icon('x')}</button></div>
      <div class="panel-search"><input id="panel-search" type="search" placeholder="Search settings" value="${esc(q)}" spellcheck="false" autocomplete="off" aria-label="Search settings"></div>
      <div class="tabs" ${q ? 'hidden' : ''}>${TABS.map(([id, label]) => `<button class="tab ${id === tab ? 'active' : ''}" data-tab="${id}">${label}</button>`).join('')}</div>
      <div class="panel-body">${q ? panelSearchBody(q) : body}</div>`;
    S.renderedTab = q ? null : tab;
    if (keepScroll) p.querySelector('.panel-body').scrollTop = keepScroll;
  }

  // Every setting from every tab whose name or description matches all the words typed.
  const PANEL_SYNONYMS = { keybind: ['keyboard'], keybinds: ['keyboard'], bind: ['keyboard'], remap: ['keyboard'], gta: ['controller'], joystick: ['controller'], aim: ['mouse'], lag: ['latency'], delay: ['latency'], gamepad: ['controller'], xbox: ['controller'], vibrate: ['vibration'], rumble: ['vibration'], audio: ['sound'], mute: ['sound'], fps: ['frame rate'], filter: ['brightness', 'contrast', 'saturation', 'hue', 'warmth', 'sharpness'], colour: ['color', 'saturation', 'hue'], color: ['saturation', 'hue'], blurry: ['sharpness', 'quality', 'bitrate'], mouse: ['mouse', 'cursor'], hevc: ['codec'], h264: ['codec'], wifi: ['latency', 'connection'] };
  function panelSearchBody(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const keys = [...TAB_KEYS.stream, ...TAB_KEYS.controls, ...TAB_KEYS.controller, ...TAB_KEYS.display, ...PIC_KEYS.map(k => `client.${k}`), ...TAB_KEYS.overlay, ...TAB_KEYS.toolbar].filter((k, i, a) => a.indexOf(k) === i);
    const matches = keys.filter(k => {
      const r = S.schema[k];
      if (!r) return false;
      const hay = `${r.label} ${r.help || ''} ${(r.labels || []).join(' ')}`.toLowerCase();
      return words.every(w => [w, ...(PANEL_SYNONYMS[w] || [])].some(a => hay.includes(a)));
    });
    let html = matches.map(settingHtml).join('');
    if (words.every(w => 'connection type webrtc websocket direct tunnel'.includes(w))) {
      const t = wantedTransport();
      html += `<div class="setting"><label class="title">Connection type (this device)</label><select data-local="transport">
        ${[['auto', 'Auto (best available)'], ['webrtc', 'WebRTC (direct, lowest latency)'], ['websocket', 'WebSocket (works through any tunnel)']].map(([v, l]) => `<option value="${v}" ${v === t ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>`;
    }
    // The newer tabs aren't single settings: offer the tab itself.
    const TAB_HITS = [
      ['look', 'Look', 'Theme, colours, opacity, corners, icon style, cursor', 'look theme themes colour colours color colors dark light accent icon icons opacity transparent see through corner corners round cursor style skin'],
      ['toolbar', 'Toolbar', 'Where it sits, size, which buttons, their order and icons, your own buttons', 'toolbar bar position left right top bottom size icon icons button buttons custom macro macros shortcut shortcuts order hide hidden move'],
      ['profiles', 'Profiles', macHost ? 'Setups you can switch between; share them as codes' : 'Setups per game that switch by themselves; share them as codes', 'profile profiles game games switch auto automatic share code preset setup'],
      ...(isTouch && !macHost ? [['controls', 'On-screen controller layout', 'Move, resize and fade the on-screen controller', 'controller layout move resize touch phone opacity buttons']] : []),
    ];
    const tabs = TAB_HITS.filter(([, , , hay]) => words.every(w => hay.includes(w)));
    html = tabs.map(([id, label, note]) => `<button class="menu-item" data-goto-tab="${id}" style="margin-top:6px"><span>${esc(label)}</span><small>${esc(note)}</small></button>`).join('') + html;
    return html || `<p class="help" style="margin-top:12px">Nothing matches “${esc(q)}”.</p>`;
  }

  $('#panel').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.close) return closePanel();
    if (b.dataset.tab) { S.kcBinding = null; S.hkBinding = null; S.btnEdit = null; S.iconPick = null; S.profRename = null; S.panelTab = b.dataset.tab; return renderPanel(); }
    if (b.dataset.bind) {
      if (performance.now() < (S.kcSwallowClick || 0)) { S.kcSwallowClick = 0; return; } // the click that picked a mouse button
      S.kcBinding = S.kcBinding === b.dataset.bind ? null : b.dataset.bind;
      return renderPanel();
    }
    if (b.dataset.hkSet) { S.hkBinding = S.hkBinding === b.dataset.hkSet ? null : b.dataset.hkSet; return renderPanel(); }
    if (b.dataset.hkReset) { delete prefs.client.hotkeys; savePrefs(); S.hkBinding = null; renderPanel(); toast('Shortcuts are back to the defaults.'); return; }
    if (b.dataset.kc === 'reset') { delete prefs.client.kcMap; savePrefs(); kcRelease(); S.kcBinding = null; renderPanel(); toast('Keybinds are back to the defaults.'); return; }
    if (b.dataset.preset != null) {
      const p = S.presets[+b.dataset.preset];
      applyQuality({ resolution: p.resolution, fps: p.fps, bitrateKbps: p.bitrateKbps }, true);
      return renderPanel();
    }
    if (b.dataset.picPreset) return applyPicPreset(b.dataset.picPreset);
    if (b.dataset.local === 'update-install') {
      if (!confirm('Install the update now? Beam Remote on the PC restarts and this page reconnects by itself in about a minute.')) return;
      send({ t: 'update-install' });
      toast(S.update && S.update.state === 'ready' ? 'Installing the update…' : 'Downloading the update; it installs as soon as it is ready.');
      return;
    }
    if (b.dataset.local === 'reset') {
      if ((profileList().length > 1 || buttons().length) && !confirm('Reset everything on this device, including its profiles and buttons?')) return;
      prefs = { client: {} }; savePrefs();
      applyClientSettings(); buildToolbar(); renderPanel();
      toast('This device\'s settings were reset.');
    }
  });

  $('#panel').addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'panel-search') {
      S.panelSearch = t.value.trim();
      const tabs = $('#panel .tabs');
      if (tabs) tabs.hidden = !!S.panelSearch;
      const bodyEl = $('#panel .panel-body');
      if (S.panelSearch) bodyEl.innerHTML = panelSearchBody(S.panelSearch);
      else { renderPanel(); const box = $('#panel-search'); if (box) box.focus(); }
      return;
    }
    if (t.dataset.log) { const out = $('#br-out'); if (out) out.textContent = `${mbps(fromSlider(+t.value))} Mbps`; }
    else if (t.type === 'range') { const out = t.closest('.setting').querySelector('output'); if (out) out.textContent = t.value + (out.dataset.unit || ''); }
    // Picture sliders preview live while dragging.
    if (t.dataset.key && t.dataset.key.startsWith('client.pic')) applyPicture({ [t.dataset.key.slice(7)]: Number(t.value) });
  });

  $('#panel').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.local === 'transport') { prefs.transport = t.value; savePrefs(); restartTransport(); renderPanel(); return; }
    if (t.dataset.local === 'saveDefault') { prefs.saveDefault = t.checked; savePrefs(); return; }
    const key = t.dataset.key;
    if (!key) return;
    let value;
    if (t.type === 'checkbox') value = t.checked;
    else if (t.dataset.log) value = fromSlider(+t.value);
    else if (t.type === 'range') value = Number(t.value);
    else {
      const rule = S.schema[key];
      value = rule && rule.type === 'enumInt' ? Number(t.value) : t.value;
    }
    const [group, k] = key.split('.');
    if (group === 'stream') { applyQuality({ [k]: value }, false); renderPanel(); }
    else if (k === 'latency') setLatencyMode(value);
    else setClient(k, value);
  });

  // ------------------------------------------------------------ game controllers
  // Controllers connected to this device (USB or Bluetooth; Chromebooks, phones, tablets, PCs)
  // and the on-screen controller become Xbox controllers on the PC. The full state goes out
  // on every change over the fast channel, and again every 250 ms, so a lost message can never
  // leave a button held.
  const XB = { up: 0x0001, down: 0x0002, left: 0x0004, right: 0x0008, start: 0x0010, back: 0x0020, ls: 0x0040, rs: 0x0080, lb: 0x0100, rb: 0x0200, guide: 0x0400, a: 0x1000, b: 0x2000, x: 0x4000, y: 0x8000 };
  // Browser "standard" layout: button number -> Xbox button (by position, so Nintendo and
  // PlayStation controllers work the same way).
  const STD = [['a', 0], ['b', 1], ['x', 2], ['y', 3], ['lb', 4], ['rb', 5], ['back', 8], ['start', 9], ['ls', 10], ['rs', 11], ['up', 12], ['down', 13], ['left', 14], ['right', 15], ['guide', 16]];
  const TOUCH_PAD = 100;
  const KEY_PAD = 101; // keyboard and mouse as a controller
  const NEUTRAL = [0, 0, 0, 0, 0, 0, 0];
  const PADS = new Map(); // index -> { seq, key, sentAt, player, name, error }
  let padTimer = 0, padFast = null, padDriverTold = false;

  const padsAllowed = () => !!(S.controllers && S.controllers.allowed && S.control && S.gotFrame && !document.hidden);
  const gamepads = () => { try { return [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(g => g && g.connected); } catch { return []; } };

  function readGamepad(gp) {
    const pressed = i => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
    let w = 0;
    for (const [k, i] of STD) if (pressed(i)) w |= XB[k];
    const trigger = i => Math.round(clamp(gp.buttons[i] ? gp.buttons[i].value : 0, 0, 1) * 255);
    const axis = i => Math.round(clamp(gp.axes[i] || 0, -1, 1) * 32767);
    // Xbox sticks count "up" as positive; browsers count "down" as positive.
    return [w, trigger(6), trigger(7), axis(0), -axis(1), axis(2), -axis(3)];
  }

  function padSend(index, st, force) {
    const p = PADS.get(index);
    if (!p) return;
    const key = st.join(',');
    const now = performance.now();
    if (!force && key === p.key && now - p.sentAt < 250) return;
    const was = p.last;
    if (was && (st[0] !== was[0] || st.some((v, i) => i > 0 && Math.abs(v - was[i]) > (i < 3 ? 40 : 6000)))) noteUse();
    p.last = st;
    p.key = key; p.sentAt = now;
    sendInput(['g', index, ++p.seq, ...st], true);
  }

  function padAdd(index, name) {
    PADS.set(index, { seq: 0, key: '', sentAt: 0, player: 0, name: String(name || 'Controller').replace(/\s*\(.*?Vendor.*?\)\s*/i, ' ').trim().slice(0, 60), error: null });
    sendInput(['gc', index, PADS.get(index).name]);
    buildToolbar();
  }

  function padRemove(index) {
    if (!PADS.delete(index)) return;
    sendInput(['gd', index]);
    buildToolbar();
  }

  function pollPads() {
    const allowed = padsAllowed();
    const seen = new Set();
    for (const gp of gamepads()) {
      seen.add(gp.index);
      if (!allowed) continue;
      if (!PADS.has(gp.index)) padAdd(gp.index, gp.id);
      padSend(gp.index, readGamepad(gp));
    }
    for (const index of [...PADS.keys()]) {
      if (index === TOUCH_PAD) { if (allowed) padSend(index, touchState()); continue; }
      if (index === KEY_PAD) { if (allowed) padSend(index, kcState()); continue; }
      if (!seen.has(index)) padRemove(index);
    }
    // Poll fast (about 250 times a second) only while a controller is around.
    const fast = seen.size > 0 || PADS.size > 0;
    if (fast !== padFast) { padFast = fast; clearInterval(padTimer); padTimer = setInterval(pollPads, fast ? 4 : 500); }
  }
  addEventListener('gamepadconnected', () => { padFast = null; pollPads(); });
  addEventListener('gamepaddisconnected', () => pollPads());
  // Hidden page: the browser stops updating controllers, so let go of everything.
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const index of PADS.keys()) padSend(index, NEUTRAL, true); });
  pollPads();

  // A new session on the PC (not a resumed one) has none of our controllers yet.
  function padsForget() { PADS.clear(); padDriverTold = false; buildToolbar(); }

  function onPadReply(m) {
    const p = PADS.get(m.i);
    if (!p) return;
    if (m.error) {
      p.error = m.error;
      if (m.error === 'nodriver' && !padDriverTold) {
        padDriverTold = true;
        toast('Controllers need a one-time driver on your PC. On the PC, open the app: Controllers, Install controller driver.', 'error');
      } else if (m.error === 'full') toast('Up to 4 controllers can be used at once.');
      buildToolbar();
      return;
    }
    const first = !p.player;
    p.player = m.player || p.player || 1;
    p.error = null;
    if (first) toast(m.i === TOUCH_PAD ? `On-screen controller ready · Player ${p.player}` : m.i === KEY_PAD ? `Keyboard controller ready · Player ${p.player}${cfg('keyControllerMouse') !== false ? ' · click the picture to aim with the mouse' : ''}` : `Controller connected · Player ${p.player}`);
    buildToolbar();
  }

  // Vibration from the game, played on the controller in your hand.
  const rumbleTimers = new Map();
  function onRumble(m) {
    clearInterval(rumbleTimers.get(m.i));
    rumbleTimers.delete(m.i);
    if (cfg('controllerVibration') === false) return;
    if (m.i === TOUCH_PAD) { if ((m.l || m.s) && navigator.vibrate) navigator.vibrate(Math.min(400, 60 + Math.max(m.l, m.s))); return; }
    const gp = gamepads().find(g => g.index === m.i);
    const act = gp && gp.vibrationActuator;
    if (!act) return;
    if (!m.l && !m.s) { try { act.reset ? act.reset() : act.playEffect('dual-rumble', { duration: 0, weakMagnitude: 0, strongMagnitude: 0 }); } catch { /* ignore */ } return; }
    const play = () => { try { act.playEffect('dual-rumble', { startDelay: 0, duration: 1000, weakMagnitude: m.s / 255, strongMagnitude: m.l / 255 }).catch(() => {}); } catch { /* ignore */ } };
    play();
    rumbleTimers.set(m.i, setInterval(play, 900)); // games set vibration until they change it
  }

  // ------------------------------------------------------------ on-screen controller
  const tpad = $('#tpad');
  const TP = { buttons: 0, lt: 0, rt: 0, l: [0, 0], r: [0, 0], ptr: new Map() };
  const touchState = () => [TP.buttons, TP.lt, TP.rt, Math.round(TP.l[0] * 32767), Math.round(-TP.l[1] * 32767), Math.round(TP.r[0] * 32767), Math.round(-TP.r[1] * 32767)];
  const touchPush = () => { if (PADS.has(TOUCH_PAD)) padSend(TOUCH_PAD, touchState(), true); };

  function updateTouchPad() {
    const want = isTouch && cfg('touchController') === true && padsAllowed();
    tpad.hidden = !want && !TPE.on;
    if (want && !PADS.has(TOUCH_PAD)) { padAdd(TOUCH_PAD, 'On-screen controller'); padFast = null; pollPads(); }
    if (!want && PADS.has(TOUCH_PAD)) { padSend(TOUCH_PAD, NEUTRAL, true); padRemove(TOUCH_PAD); }
  }

  function stickMove(p, e) {
    let dx = (e.clientX - p.cx) / p.rad, dy = (e.clientY - p.cy) / p.rad;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    if (len > 0.15) p.moved = true;
    TP[p.stick] = [dx, dy];
    p.knob.style.transform = `translate(${dx * p.rad * 0.6}px, ${dy * p.rad * 0.6}px)`;
  }

  tpad.addEventListener('pointerdown', e => {
    const el = e.target.closest('[data-b], [data-t], [data-stick]');
    if (!el) return;
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    el.classList.add('on');
    if (el.dataset.stick) {
      const r = el.getBoundingClientRect();
      const p = { stick: el.dataset.stick, cx: r.left + r.width / 2, cy: r.top + r.height / 2, rad: r.width / 2, knob: el.firstElementChild, el, at: performance.now(), moved: false };
      TP.ptr.set(e.pointerId, p);
      stickMove(p, e);
    } else if (el.dataset.t) {
      TP[el.dataset.t] = 255;
      TP.ptr.set(e.pointerId, { trig: el.dataset.t, el });
    } else {
      TP.buttons |= XB[el.dataset.b];
      TP.ptr.set(e.pointerId, { btn: el.dataset.b, el });
    }
    touchPush();
  });
  tpad.addEventListener('pointermove', e => {
    const p = TP.ptr.get(e.pointerId);
    if (!p || !p.stick) return;
    e.preventDefault();
    stickMove(p, e);
    touchPush();
  });
  const touchEndPad = e => {
    const p = TP.ptr.get(e.pointerId);
    if (!p) return;
    TP.ptr.delete(e.pointerId);
    p.el.classList.remove('on');
    if (p.stick) {
      TP[p.stick] = [0, 0];
      p.knob.style.transform = '';
      // A quick tap on a stick clicks it (L3 / R3).
      if (!p.moved && performance.now() - p.at < 250) {
        const bit = p.stick === 'l' ? XB.ls : XB.rs;
        TP.buttons |= bit; touchPush();
        setTimeout(() => { TP.buttons &= ~bit; touchPush(); }, 90);
      }
    } else if (p.trig) TP[p.trig] = 0;
    else TP.buttons &= ~XB[p.btn];
    touchPush();
  };
  tpad.addEventListener('pointerup', touchEndPad);
  tpad.addEventListener('pointercancel', touchEndPad);
  tpad.addEventListener('contextmenu', e => e.preventDefault());

  // ------------------------------------------------------------ keyboard and mouse as a controller
  // Keys, mouse buttons and the wheel press buttons on another Xbox controller on the PC, and the
  // mouse can move its right stick, for games that play best with a controller. Each device keeps
  // its own keybinds (prefs.client.kcMap: control -> KeyboardEvent.code, Mouse0-4, WheelUp/Down).
  const KC_CONTROLS = [
    ['Left stick', [['lsUp', 'Up'], ['lsDown', 'Down'], ['lsLeft', 'Left'], ['lsRight', 'Right'], ['walk', 'Walk (half way)']]],
    ['Right stick', [['rsUp', 'Up'], ['rsDown', 'Down'], ['rsLeft', 'Left'], ['rsRight', 'Right']]],
    ['Buttons', [['a', 'A'], ['b', 'B'], ['x', 'X'], ['y', 'Y']]],
    ['Bumpers and triggers', [['lb', 'LB'], ['rb', 'RB'], ['lt', 'LT'], ['rt', 'RT']]],
    ['Stick clicks', [['ls', 'L3 (left stick)'], ['rs', 'R3 (right stick)']]],
    ['D-pad', [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right']]],
    ['Menu', [['back', 'View (Back)'], ['start', 'Menu (Start)']]],
  ];
  // GTA style: the keys people know from playing on PC, on the controller buttons that do the same
  // things. No Ctrl or Alt, so no browser shortcut (like Ctrl+W) can fire while playing.
  const KC_DEFAULT = {
    lsUp: 'KeyW', lsDown: 'KeyS', lsLeft: 'KeyA', lsRight: 'KeyD', walk: 'KeyZ',
    rsUp: '', rsDown: '', rsLeft: '', rsRight: '',
    a: 'ShiftLeft', b: 'KeyR', x: 'Space', y: 'KeyF', lb: 'Tab', rb: 'KeyQ', lt: 'Mouse2', rt: 'Mouse0',
    ls: 'KeyC', rs: 'KeyV', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', back: 'KeyM', start: 'KeyP',
  };
  const KC_BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'back', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right'];
  const KC_NAMES = {};
  for (const [group, items] of KC_CONTROLS) for (const [id, label] of items) KC_NAMES[id] = /stick|D-pad/.test(group) ? `${group} ${label.toLowerCase()}` : label.replace(/ \(.*\)$/, '');
  const KC = { held: new Set(), rs: [0, 0], hist: [], timer: 0, wheelAt: {} };
  const MOUSE_WINDOW = 20; // ms of mouse movement averaged into one stick position

  const kcMap = () => { const m = prefs.client.kcMap; return m && typeof m === 'object' ? { ...KC_DEFAULT, ...m } : KC_DEFAULT; };
  const kcBound = code => !!code && Object.values(kcMap()).includes(code);
  const hasKeyboard = () => !isTouch || matchMedia('(pointer: fine)').matches;
  const kcAllowed = () => !!(S.controllers && S.controllers.allowed && S.control && S.gotFrame);
  // On, and the PC took the controller (no missing driver): only then do keys stop typing.
  function kcActive() { const p = PADS.get(KEY_PAD); return !!(p && !p.error) && cfg('keyController') === true; }
  function kcMouse() { return kcActive() && cfg('keyControllerMouse') !== false; }

  function keyName(code) {
    if (!code) return 'Not set';
    const named = { Mouse0: 'Mouse left', Mouse1: 'Mouse middle', Mouse2: 'Mouse right', Mouse3: 'Mouse back', Mouse4: 'Mouse forward', WheelUp: 'Wheel up', WheelDown: 'Wheel down',
      ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt', MetaLeft: 'Windows', MetaRight: 'Windows',
      ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow', CapsLock: 'Caps Lock', Backquote: '`', Minus: '-', Equal: '=',
      BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', PageUp: 'Page Up', PageDown: 'Page Down' };
    if (macHost && /^(Meta|Alt|Control)/.test(code)) return { Meta: 'Command', Alt: 'Option', Control: 'Control' }[code.replace(/Left$|Right$/, '')];
    if (named[code]) return named[code];
    let m;
    if ((m = /^Key([A-Z])$/.exec(code)) || (m = /^Digit(\d)$/.exec(code))) return m[1];
    if ((m = /^Numpad(.+)$/.exec(code))) return `Num ${m[1]}`;
    return code.replace(/([a-z])([A-Z0-9])/g, '$1 $2');
  }

  // The controller state from the keys held and the mouse.
  function kcState() {
    const map = kcMap();
    const on = c => !!map[c] && KC.held.has(map[c]);
    let w = 0;
    for (const b of KC_BUTTONS) if (on(b)) w |= XB[b];
    const stick = (u, d, l, r) => {
      let x = (on(r) ? 1 : 0) - (on(l) ? 1 : 0), y = (on(u) ? 1 : 0) - (on(d) ? 1 : 0);
      if (x && y) { x *= Math.SQRT1_2; y *= Math.SQRT1_2; } // diagonals stay on the circle
      return [x, y];
    };
    let [lx, ly] = stick('lsUp', 'lsDown', 'lsLeft', 'lsRight');
    if (on('walk')) { lx *= 0.5; ly *= 0.5; }
    let [rx, ry] = stick('rsUp', 'rsDown', 'rsLeft', 'rsRight');
    if (!rx && !ry) [rx, ry] = kcMouseStick();
    const a = v => Math.round(clamp(v, -1, 1) * 32767);
    return [w, on('lt') ? 255 : 0, on('rt') ? 255 : 0, a(lx), a(ly), a(rx), a(ry)];
  }
  // Games ignore a stick barely moved (their dead zone), so any mouse movement starts a little way out.
  function kcMouseStick() {
    const [x, y] = KC.rs, mag = Math.hypot(x, y);
    if (mag < 0.02) return [0, 0];
    const boost = clamp(Number(cfg('keyControllerBoost')) || 0, 0, 40) / 100;
    const out = Math.min(1, boost + (1 - boost) * Math.min(1, mag));
    return [(x / mag) * out, (y / mag) * out];
  }
  // Mouse speed -> right stick, about 125 times a second, averaged over a few ms so it stays
  // smooth whatever rate the mouse reports at.
  function kcTick() {
    if (!PADS.has(KEY_PAD)) return;
    const now = performance.now();
    while (KC.hist.length && now - KC.hist[0][0] > MOUSE_WINDOW) KC.hist.shift();
    let sx = 0, sy = 0;
    for (const [, dx, dy] of KC.hist) { sx += dx; sy += dy; }
    if (!sx && !sy && !KC.rs[0] && !KC.rs[1]) return;
    const k = (clamp(Number(cfg('keyControllerSens')) || 6, 1, 20) * 0.15) / MOUSE_WINDOW;
    const inv = cfg('keyControllerInvert') === true ? -1 : 1;
    const tx = clamp(sx * k, -1, 1), ty = clamp(-sy * k * inv, -1, 1);
    let [x, y] = KC.rs;
    x += (tx - x) * 0.6; y += (ty - y) * 0.6;
    if (!sx && !sy && Math.hypot(x, y) < 0.03) x = y = 0;
    KC.rs = [x, y];
    kcPush(false);
  }
  function kcPush(force = true) { if (PADS.has(KEY_PAD)) padSend(KEY_PAD, kcState(), force); }
  function kcRelease() {
    const had = KC.held.size || KC.rs[0] || KC.rs[1];
    KC.held.clear(); KC.rs = [0, 0]; KC.hist = [];
    if (had) kcPush();
  }
  function kcUnlock() {
    let changed = !!(KC.rs[0] || KC.rs[1]);
    for (const c of [...KC.held]) if (c.startsWith('Mouse')) { KC.held.delete(c); changed = true; }
    KC.rs = [0, 0]; KC.hist = [];
    if (changed) kcPush();
  }
  // A key pressed while this is on: a mapped key presses its button; other keys type as usual
  // unless that is turned off. Esc always stays a key (it releases the mouse).
  function kcKey(e) {
    if (e.code === 'Escape') return false;
    if (kcBound(e.code)) {
      e.preventDefault();
      if (!KC.held.has(e.code)) { KC.held.add(e.code); kcPush(); }
      return true;
    }
    if (cfg('keyControllerPass') === false) { e.preventDefault(); return true; }
    return false;
  }
  // Each wheel notch is a short tap, with a gap so the game sees every one.
  function kcWheel(dy) {
    const code = dy < 0 ? 'WheelUp' : dy > 0 ? 'WheelDown' : '';
    if (!code || !kcBound(code)) return false;
    const now = performance.now();
    if (KC.held.has(code) || now < (KC.wheelAt[code] || 0)) return true;
    KC.held.add(code); kcPush();
    KC.wheelAt[code] = now + 140;
    setTimeout(() => { if (KC.held.delete(code)) kcPush(); }, 70);
    return true;
  }

  function updateKeyPad() {
    const want = cfg('keyController') === true && hasKeyboard() && kcAllowed();
    if (want && !PADS.has(KEY_PAD)) { padAdd(KEY_PAD, 'Keyboard and mouse'); padFast = null; pollPads(); }
    if (!want && PADS.has(KEY_PAD)) {
      kcRelease(); padSend(KEY_PAD, NEUTRAL, true); padRemove(KEY_PAD);
      if (document.pointerLockElement === stage && cfg('mouseMode') !== 'relative') document.exitPointerLock();
    }
    const tick = want && cfg('keyControllerMouse') !== false;
    if (tick && !KC.timer) KC.timer = setInterval(kcTick, 8);
    if (!tick && KC.timer) { clearInterval(KC.timer); KC.timer = 0; KC.rs = [0, 0]; KC.hist = []; }
  }
  function toggleKeyController() {
    if (macHost) { toast('Controllers don\'t work on a Mac yet.'); return; }
    if (!S.controllers || !S.controllers.allowed) { toast('Controllers are turned off on this PC. They can be turned on in the app on the PC, under Controllers.'); return; }
    setClient('keyController', cfg('keyController') !== true);
    if (cfg('keyController') !== true) toast('Keyboard controller off. Keys type on the PC again.');
  }

  // Picking a key: the next key, mouse button or wheel turn becomes the control's keybind.
  function kcBind(id, code) {
    const map = { ...kcMap() };
    let moved = null;
    if (code) for (const k of Object.keys(map)) if (k !== id && map[k] === code) { map[k] = ''; moved = k; }
    map[id] = code;
    prefs.client.kcMap = map; savePrefs();
    S.kcBinding = null; S.kcJustBound = performance.now();
    kcRelease();
    renderPanel();
    if (moved) toast(`${keyName(code)} now does ${KC_NAMES[id]} instead of ${KC_NAMES[moved]}.`);
  }
  addEventListener('keydown', e => {
    if (!S.kcBinding) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') { S.kcBinding = null; renderPanel(); return; }
    if (e.code) kcBind(S.kcBinding, e.code === 'Backspace' || e.code === 'Delete' ? '' : e.code);
  }, true);
  addEventListener('keyup', e => { if (S.kcBinding || performance.now() - (S.kcJustBound || 0) < 600) e.preventDefault(); }, true);
  addEventListener('mousedown', e => {
    if (!S.kcBinding) return;
    const t = e.target instanceof Element ? e.target : null;
    // A left click on another setting, tab or button stops picking and does what it says.
    if (e.button === 0 && t && t.closest('#panel button, #panel input, #panel select') && !t.closest(`[data-bind="${S.kcBinding}"]`)) { S.kcBinding = null; return; }
    e.preventDefault(); e.stopImmediatePropagation();
    S.kcSwallowClick = performance.now() + 500;
    kcBind(S.kcBinding, `Mouse${e.button}`);
  }, true);
  addEventListener('contextmenu', e => { if (S.kcBinding || performance.now() - (S.kcJustBound || 0) < 800) e.preventDefault(); }, true);
  addEventListener('wheel', e => {
    if (!S.kcBinding || !e.deltaY) return;
    e.preventDefault(); e.stopImmediatePropagation();
    kcBind(S.kcBinding, e.deltaY < 0 ? 'WheelUp' : 'WheelDown');
  }, { capture: true, passive: false });

  function controllerTabHtml() {
    const c = S.controllers || {};
    let h = '';
    if (!c.allowed) h += '<p class="notice">Controllers are turned off on this PC. They can be turned on in the Beam Remote app on the PC, under Controllers.</p>';
    else if (c.driver === 'missing') h += '<p class="notice">The PC needs its one-time controller driver first: on the PC, open Beam Remote, then Controllers, Install controller driver.</p>';
    h += TAB_KEYS.controller.map(settingHtml).join('');
    const map = kcMap();
    h += `<div class="setting"><label class="title">Keybinds</label>
      <p class="help">Click a control, then press a key or mouse button, or turn the wheel. Backspace clears it, Esc cancels. Games see an Xbox controller. Full screen lets every key reach the game.</p>`;
    for (const [group, items] of KC_CONTROLS) {
      h += `<div class="kb-group"><h5>${group}</h5>${items.map(([id, label]) => {
        const listening = S.kcBinding === id;
        return `<div class="kb-row"><span>${label}</span><button class="kb-key${listening ? ' listening' : ''}${map[id] ? '' : ' empty'}" data-bind="${id}">${listening ? 'Press a key…' : esc(keyName(map[id]))}</button></div>`;
      }).join('')}</div>`;
    }
    h += '<div class="row kb-foot"><button class="btn" data-kc="reset">Reset to the default keys</button></div></div>';
    return h;
  }

  // ------------------------------------------------------------ picture adjustments
  // Done by this browser on the picture it shows: costs the PC nothing and doesn't change
  // the stream. Sharpness uses a small sharpening filter; the rest are standard CSS filters.
  const PIC_KEYS = ['picBrightness', 'picContrast', 'picSaturation', 'picHue', 'picWarmth', 'picSharpen'];
  const PIC_NORMAL = { picBrightness: 100, picContrast: 100, picSaturation: 100, picHue: 0, picWarmth: 0, picSharpen: 0 };
  const PIC_PRESETS = [
    ['Normal', {}],
    ['Vivid', { picContrast: 110, picSaturation: 140 }],
    ['Cinema', { picBrightness: 95, picContrast: 115, picSaturation: 90, picWarmth: 10 }],
    ['Night', { picBrightness: 85, picContrast: 95, picWarmth: 40 }],
    ['High contrast', { picContrast: 140, picSaturation: 110 }],
    ['Crisp text', { picContrast: 105, picSharpen: 50 }],
    ['Grayscale', { picSaturation: 0 }],
  ];
  function picValue(k, over) {
    const v = Number(over && k in over ? over[k] : cfg(k));
    return Number.isFinite(v) ? v : PIC_NORMAL[k];
  }
  function applyPicture(over) {
    const v = k => picValue(k, over);
    const parts = [];
    const sharp = clamp(v('picSharpen'), 0, 100);
    if (sharp > 0) {
      const k = (sharp / 100) * 0.9;
      $('#beam-sharpen-k').setAttribute('kernelMatrix', `0 ${-k} 0 ${-k} ${1 + 4 * k} ${-k} 0 ${-k} 0`);
      parts.push('url(#beam-sharpen)');
    }
    if (v('picBrightness') !== 100) parts.push(`brightness(${v('picBrightness') / 100})`);
    if (v('picContrast') !== 100) parts.push(`contrast(${v('picContrast') / 100})`);
    if (v('picSaturation') !== 100) parts.push(`saturate(${v('picSaturation') / 100})`);
    if (v('picHue')) parts.push(`hue-rotate(${v('picHue')}deg)`);
    if (v('picWarmth')) parts.push(`sepia(${v('picWarmth') / 100})`);
    $('#stage').style.setProperty('--pic', parts.length ? parts.join(' ') : 'none');
  }
  function picPresetActive(values) {
    const want = { ...PIC_NORMAL, ...values };
    return PIC_KEYS.every(k => picValue(k) === want[k]);
  }
  function applyPicPreset(name) {
    const preset = PIC_PRESETS.find(p => p[0] === name);
    if (!preset) return;
    for (const [k, v] of Object.entries({ ...PIC_NORMAL, ...preset[1] })) prefs.client[k] = v;
    savePrefs();
    applyClientSettings();
    if (!$('#panel').hidden) renderPanel();
  }

  // ------------------------------------------------------------ updates on the PC
  // The person connected hears about a new version of Beam Remote on the PC (once per
  // version) and can install it from Settings, About.
  function onUpdateInfo(m) {
    S.update = m;
    const fresh = m && m.latest && ['available', 'downloading', 'ready'].includes(m.state);
    if (fresh && S.updateToasted !== m.latest) {
      S.updateToasted = m.latest;
      toast(`Beam Remote ${m.latest} is ${m.state === 'ready' ? 'ready to install' : 'available'} for this PC. Settings, About to install it now.`);
    }
    if (!$('#panel').hidden && S.panelTab === 'about') renderPanel();
  }

  function updateRowHtml() {
    const u = S.update;
    if (!u || !u.latest || !['available', 'downloading', 'ready', 'installing'].includes(u.state)) return '';
    const what = u.state === 'installing' ? 'Installing now…' : u.state === 'downloading' ? `Downloading (${u.progress || 0}%)` : u.state === 'ready' ? 'Downloaded, ready to install' : 'Available';
    const auto = u.mode === 'auto' ? ' It also installs by itself once nobody is connected.' : '';
    return `<div class="setting"><label class="title">Update for this PC: version ${esc(u.latest)}</label>
      <p class="help">${what}.${auto}</p>
      ${u.state === 'installing' ? '' : '<button class="btn" data-local="update-install">Install now</button>'}</div>`;
  }

  // ------------------------------------------------------------ go
  boot();
})();
