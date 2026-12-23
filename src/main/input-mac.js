// Keyboard, mouse and typing on a Mac (Core Graphics events through koffi). It takes the same
// messages as input.js. macOS drops these events until the user allows the app under
// System Settings, Privacy & Security, Accessibility.
const { spawn } = require('child_process');

// KeyboardEvent.code -> macOS virtual key code
const KEYS = {
  KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyH: 4, KeyG: 5, KeyZ: 6, KeyX: 7, KeyC: 8, KeyV: 9, IntlBackslash: 10, KeyB: 11,
  KeyQ: 12, KeyW: 13, KeyE: 14, KeyR: 15, KeyY: 16, KeyT: 17, Digit1: 18, Digit2: 19, Digit3: 20, Digit4: 21, Digit6: 22,
  Digit5: 23, Equal: 24, Digit9: 25, Digit7: 26, Minus: 27, Digit8: 28, Digit0: 29, BracketRight: 30, KeyO: 31, KeyU: 32,
  BracketLeft: 33, KeyI: 34, KeyP: 35, Enter: 36, KeyL: 37, KeyJ: 38, Quote: 39, KeyK: 40, Semicolon: 41, Backslash: 42,
  Comma: 43, Slash: 44, KeyN: 45, KeyM: 46, Period: 47, Tab: 48, Space: 49, Backquote: 50, Backspace: 51, Escape: 53,
  MetaRight: 54, OSRight: 54, MetaLeft: 55, OSLeft: 55, ShiftLeft: 56, CapsLock: 57, AltLeft: 58, ControlLeft: 59,
  ShiftRight: 60, AltRight: 61, ControlRight: 62, F17: 64, NumpadDecimal: 65, NumpadMultiply: 67, NumpadAdd: 69,
  NumLock: 71, NumpadDivide: 75, NumpadEnter: 76, NumpadSubtract: 78, F18: 79, F19: 80, NumpadEqual: 81, Numpad0: 82,
  Numpad1: 83, Numpad2: 84, Numpad3: 85, Numpad4: 86, Numpad5: 87, Numpad6: 88, Numpad7: 89, F20: 90, Numpad8: 91,
  Numpad9: 92, IntlYen: 93, IntlRo: 94, NumpadComma: 95, F5: 96, F6: 97, F7: 98, F3: 99, F8: 100, F9: 101, Lang2: 102,
  F11: 103, Lang1: 104, F13: 105, F16: 106, F14: 107, F10: 109, F12: 111, F15: 113, Insert: 114, Home: 115, PageUp: 116,
  Delete: 117, F4: 118, End: 119, F2: 120, PageDown: 121, F1: 122, ArrowLeft: 123, ArrowRight: 124, ArrowDown: 125, ArrowUp: 126,
};
// Volume and media keys aren't ordinary keys on a Mac; they have their own numbers and events.
const MEDIA = { AudioVolumeUp: 0, AudioVolumeDown: 1, AudioVolumeMute: 7, MediaPlayPause: 16, MediaTrackNext: 17, MediaTrackPrevious: 18 };
// Each modifier's flag, plus the bit saying which side of the keyboard it's on (games look at that).
const FLAGS = {
  ControlLeft: 0x40001, ControlRight: 0x42000, ShiftLeft: 0x20002, ShiftRight: 0x20004, AltLeft: 0x80020, AltRight: 0x80040,
  MetaLeft: 0x100008, MetaRight: 0x100010, OSLeft: 0x100008, OSRight: 0x100010,
};
const COMMAND = 0x100000, CAPS = 0x10000, NUMPAD = 0x200000, FN = 0x800000;
// Real keyboards mark these keys, and shortcuts like Control + arrow (switch Spaces) need the mark.
const markOf = code => (/^Arrow/.test(code) ? NUMPAD | FN : /^Num(pad|Lock)/.test(code) ? NUMPAD
  : /^(F\d+|Home|End|PageUp|PageDown|Insert|Delete)$/.test(code) ? FN : 0);
// Browser button -> [down event, up event, drag event, macOS button]
const BUTTONS = { 0: [1, 2, 6, 0], 1: [25, 26, 27, 2], 2: [3, 4, 7, 1], 3: [25, 26, 27, 3], 4: [25, 26, 27, 4] };
const MOVED = 5;
const known = code => typeof code === 'string' && (Object.hasOwn(KEYS, code) || Object.hasOwn(MEDIA, code));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The macOS calls this needs, wrapped so tests can stand in for them.
function coreGraphics() {
  const koffi = require('koffi');
  const lib = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');
  const CGPoint = koffi.struct('CGPoint', { x: 'double', y: 'double' });
  const f = (name, ret, args) => lib.func(name, ret, args);
  const CreateMouse = f('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32', CGPoint, 'uint32']);
  const CreateKey = f('CGEventCreateKeyboardEvent', 'void *', ['void *', 'uint16', 'bool']);
  const CreateScroll = f('CGEventCreateScrollWheelEvent2', 'void *', ['void *', 'uint32', 'uint32', 'int32', 'int32', 'int32']);
  const SetText = f('CGEventKeyboardSetUnicodeString', 'void', ['void *', 'ulong', 'uint16 *']);
  const SetFlags = f('CGEventSetFlags', 'void', ['void *', 'uint64']);
  const SetField = f('CGEventSetIntegerValueField', 'void', ['void *', 'uint32', 'int64']);
  const Create = f('CGEventCreate', 'void *', ['void *']);
  const Location = f('CGEventGetLocation', CGPoint, ['void *']);
  const Post = f('CGEventPost', 'void', ['uint32', 'void *']);
  const Release = f('CFRelease', 'void', ['void *']);
  const post = (ev, prepare) => { if (!ev) return; if (prepare) prepare(ev); Post(0, ev); Release(ev); };

  // Volume and media keys: an AppKit "system defined" event. Without it, only those keys don't work.
  let media = () => {};
  try {
    const objc = koffi.load('/usr/lib/libobjc.A.dylib');
    const sel = objc.func('sel_registerName', 'void *', ['str']);
    const NSEvent = objc.func('objc_getClass', 'void *', ['str'])('NSEvent');
    const make = objc.func('objc_msgSend', 'void *', ['void *', 'void *', 'ulong', CGPoint, 'ulong', 'double', 'long', 'void *', 'int16', 'long', 'long']);
    const get = objc.func('objc_msgSend', 'void *', ['void *', 'void *']);
    const other = sel('otherEventWithType:location:modifierFlags:timestamp:windowNumber:context:subtype:data1:data2:');
    const cgEvent = sel('CGEvent');
    media = (key, down) => {
      const state = down ? 0xA00 : 0xB00;
      const ev = make(NSEvent, other, 14, { x: 0, y: 0 }, state, 0, 0, null, 8, (key << 16) | state, -1);
      const cg = ev && get(ev, cgEvent);
      if (cg) Post(0, cg);
    };
  } catch { /* the ordinary keys still work */ }

  return {
    media,
    mouse: (type, x, y, button, { clicks = 0, dx = 0, dy = 0, flags = 0 } = {}) => post(CreateMouse(null, type, { x, y }, button), ev => {
      if (clicks) SetField(ev, 1, clicks); // click count: 2 makes it a double click
      if (dx || dy) { SetField(ev, 4, dx); SetField(ev, 5, dy); }
      if (flags) SetFlags(ev, flags);
    }),
    key: (code, down, flags, repeat) => post(CreateKey(null, code, down), ev => { SetFlags(ev, flags); if (repeat) SetField(ev, 8, 1); }),
    text: chars => { for (const down of [true, false]) post(CreateKey(null, 0, down), ev => { SetFlags(ev, 0); SetText(ev, chars.length, Uint16Array.from(chars, c => c.charCodeAt(0))); }); },
    scroll: (up, left) => post(CreateScroll(null, 0, 2, up, left, 0)),
    position: () => { const ev = Create(null); if (!ev) return { x: 0, y: 0 }; const p = Location(ev); Release(ev); return p; },
  };
}

function createInput({ cg, trusted = () => true, loadError = null, wake = () => {}, now = Date.now }) {
  const held = new Set(), heldButtons = new Set();
  let target = null, options = { blockWinKey: false }, caps = false;
  let last = { button: -1, at: 0, x: 0, y: 0, count: 0 };
  let pos = null, movedAt = -Infinity, sent = [];

  const flags = () => [...held].reduce((f, code) => f | (FLAGS[code] || 0), caps ? CAPS : 0);

  // Where the pointer is. macOS runs a moment behind our own moves: while it still reports a place
  // we were at just now, our newest place counts. Anywhere else means something else moved it.
  function where() {
    const p = cg.position();
    const behind = pos && now() - movedAt < 200 && sent.some(s => Math.abs(s.x - p.x) < 1 && Math.abs(s.y - p.y) < 1);
    return behind ? pos : p;
  }
  function moveTo(x, y, dx = 0, dy = 0) {
    if (now() - movedAt >= 200) sent = [cg.position()];
    pos = { x, y }; movedAt = now();
    sent.push(pos);
    if (sent.length > 64) sent.shift();
    const b = heldButtons.size ? BUTTONS[[...heldButtons][0]] : null; // moving with a button down is a drag
    cg.mouse(b ? b[2] : MOVED, x, y, b ? b[3] : 0, { dx, dy, flags: flags() });
  }
  function moveAbs(nx, ny) {
    if (!target) return;
    moveTo(target.x + clamp(nx, 0, 1) * (target.width - 1), target.y + clamp(ny, 0, 1) * (target.height - 1));
  }
  function moveBy(dx, dy) {
    const p = where();
    const inside = (v, lo, size) => (target ? clamp(v, lo, lo + size - 1) : v);
    moveTo(inside(p.x + dx, target && target.x, target && target.width), inside(p.y + dy, target && target.y, target && target.height), dx, dy);
  }
  function button(id, down) {
    const b = BUTTONS[id];
    if (!b || (!down && !heldButtons.has(id))) return;
    const p = where();
    if (down) {
      const again = last.button === id && now() - last.at < 500 && Math.abs(p.x - last.x) < 5 && Math.abs(p.y - last.y) < 5;
      last = { button: id, at: now(), x: p.x, y: p.y, count: again ? last.count + 1 : 1 };
      heldButtons.add(id);
    } else heldButtons.delete(id);
    cg.mouse(down ? b[0] : b[1], p.x, p.y, b[3], { clicks: last.button === id ? last.count : 1, flags: flags() });
  }
  function key(code, down) {
    if (!known(code) || (options.blockWinKey && FLAGS[code] & COMMAND) || (!down && !held.has(code))) return;
    const repeat = down && held.has(code);
    down ? held.add(code) : held.delete(code);
    if (code in MEDIA) { cg.media(MEDIA[code], down); return; }
    if (repeat && (code in FLAGS || code === 'CapsLock')) return; // these never repeat on a real keyboard
    if (code === 'CapsLock' && down) caps = !caps;
    cg.key(KEYS[code], down, flags() | markOf(code), repeat);
  }
  function type(text) {
    const press = code => { cg.key(KEYS[code], true, 0, false); cg.key(KEYS[code], false, 0, false); };
    for (const ch of String(text).slice(0, 4000)) {
      if (ch === '\r') continue;
      if (ch === '\n') press('Enter'); else if (ch === '\t') press('Tab'); else if (ch === '\b') press('Backspace'); else cg.text(ch.split(''));
    }
  }
  function handle(msg) {
    if (!Array.isArray(msg) || !cg) return;
    switch (msg[0]) {
      case 'a': moveAbs(+msg[1] || 0, +msg[2] || 0); break;
      case 'm': moveBy(clamp(msg[1] | 0, -2000, 2000), clamp(msg[2] | 0, -2000, 2000)); break;
      case 'b':
        if (msg.length >= 5 && Number.isFinite(+msg[3])) moveAbs(+msg[3], +msg[4]);
        button(msg[1], !!msg[2]);
        break;
      // 120 = one notch. Core Graphics counts sideways the other way round.
      case 'w': cg.scroll(Math.round(clamp(msg[1] | 0, -2400, 2400) / 2), 0); break;
      case 'h': cg.scroll(0, -Math.round(clamp(msg[1] | 0, -2400, 2400) / 2)); break;
      case 'k': if (typeof msg[1] === 'string') key(msg[1], !!msg[2]); break;
      case 't': if (typeof msg[1] === 'string') type(msg[1]); break;
      case 'c': {
        if (!Array.isArray(msg[1])) break;
        const codes = msg[1].filter(known).slice(0, 6);
        for (const c of codes) key(c, true);
        for (const c of codes.reverse()) key(c, false);
        break;
      }
      case 'r': releaseAll(); break;
      default: break;
    }
  }
  function releaseAll() {
    if (!cg) return;
    for (const code of [...held]) key(code, false);
    for (const id of [...heldButtons]) button(id, false);
  }
  return {
    handle, releaseAll,
    nudge: () => { wake(); return true; },
    setTarget: rect => { target = rect; },
    setOptions: o => { options = { ...options, ...o }; },
    refreshVirtual: () => {},
    available: () => !!cg && trusted(),
    loadError: () => loadError || 'Allow Beam Remote in System Settings, Privacy & Security, Accessibility.',
    SCAN: KEYS,
  };
}

function load() {
  let cg = null, loadError = null;
  try { cg = coreGraphics(); } catch (e) { loadError = e.message; }
  return createInput({
    cg, loadError,
    trusted: () => { try { return require('electron').systemPreferences.isTrustedAccessibilityClient(false); } catch { return false; } },
    // Tells macOS someone is here, which turns a sleeping screen back on.
    wake: () => { try { spawn('/usr/bin/caffeinate', ['-u', '-t', '2'], { stdio: 'ignore' }).on('error', () => {}); } catch { /* ignore */ } },
  });
}

module.exports = { load, createInput, KEYS };
