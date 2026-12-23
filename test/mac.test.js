// The Mac version: keyboard and mouse events, and which tunnel tool it downloads.
// Core Graphics is stood in for, so these run on any computer.
const test = require('node:test');
const assert = require('node:assert');
const { createInput, KEYS } = require('../src/main/input-mac');
const { cloudflaredFor } = require('../src/main/tunnel');
const { Updater } = require('../src/main/updater');
const { text } = require('../src/web/mac');

function setup(extra = {}) {
  const log = [];
  let time = 0, at = { x: 500, y: 400 };
  const cg = {
    mouse: (type, x, y, button, o) => log.push(['mouse', type, Math.round(x), Math.round(y), button, o.clicks || 0]),
    key: (code, down, flags, repeat) => log.push(['key', code, down, flags, repeat]),
    media: (key, down) => log.push(['media', key, down]),
    text: chars => log.push(['text', chars.join('')]),
    scroll: (up, left) => log.push(['scroll', up, left]),
    position: () => ({ ...at }), // where macOS says the pointer is
  };
  const input = createInput({ cg, now: () => time, ...extra });
  input.setTarget({ x: 100, y: 50, width: 1001, height: 501 });
  return { input, take: () => log.splice(0), tick: ms => { time += ms; }, pointer: (x, y) => { at = { x, y }; } };
}

test('mac: the pointer lands inside the streamed screen', () => {
  const { input, take } = setup();
  input.handle(['a', 0.5, 0.5]);
  input.handle(['a', 2, -1]);
  assert.deepStrictEqual(take().map(e => e.slice(1, 4)), [[5, 600, 300], [5, 1100, 50]]);
});

test('mac: a click lands where the pointer was just sent, even if macOS is a moment behind', () => {
  const { input, take } = setup();
  input.handle(['b', 0, 1, 0.5, 0.5]); input.handle(['b', 0, 0]);
  assert.deepStrictEqual(take().map(e => e.slice(1, 4)), [[5, 600, 300], [1, 600, 300], [2, 600, 300]]);
});

test('mac: quick small moves add up, and moves made at the Mac itself count', () => {
  const { input, take, tick, pointer } = setup();
  const x = () => take().map(e => e[2]);
  input.handle(['m', 10, 0]); input.handle(['m', 10, 0]); input.handle(['m', 10, 0]);
  assert.deepStrictEqual(x(), [510, 520, 530], 'macOS still says 500 and nothing is lost');
  pointer(520, 400); input.handle(['m', 10, 0]);
  assert.deepStrictEqual(x(), [540], 'macOS caught up halfway');
  pointer(800, 400); input.handle(['m', 10, 0]);
  assert.deepStrictEqual(x(), [810], 'a game or someone at the Mac moved it');
  tick(5000); pointer(300, 400); input.handle(['m', -10, 0]); input.handle(['m', -900, 0]);
  assert.deepStrictEqual(x(), [290, 100], 'and it stops at the edge of the streamed screen');
});

test('mac: clicking, double clicking and dragging', () => {
  const { input, take, tick } = setup();
  input.handle(['b', 0, 1, 0.5, 0.5]); input.handle(['a', 0.6, 0.5]); input.handle(['b', 0, 0]);
  assert.deepStrictEqual(take().map(e => e[1]), [5, 1, 6, 2], 'move, press, drag, release');
  tick(2000);
  for (let i = 0; i < 2; i++) { input.handle(['b', 0, 1]); input.handle(['b', 0, 0]); tick(100); }
  assert.deepStrictEqual(take().map(e => e[5]), [1, 1, 2, 2], 'the second click counts as a double click');
  input.handle(['b', 2, 0]);
  assert.deepStrictEqual(take(), [], 'a release without a press does nothing');
});

test('mac: modifier keys stay with the keys pressed after them, and say which side they are on', () => {
  const { input, take } = setup();
  input.handle(['c', ['MetaLeft', 'KeyC']]);
  assert.deepStrictEqual(take(), [['key', KEYS.MetaLeft, true, 0x100008, false], ['key', KEYS.KeyC, true, 0x100008, false], ['key', KEYS.KeyC, false, 0x100008, false], ['key', KEYS.MetaLeft, false, 0, false]]);
  input.handle(['c', ['ControlLeft', 'ArrowRight']]);
  assert.strictEqual(take()[1][3], 0x40001 | 0x200000 | 0x800000, 'arrows carry the mark that switching Spaces needs');
});

test('mac: held keys repeat, held modifiers and Caps Lock do not', () => {
  const { input, take } = setup();
  const down = code => input.handle(['k', code, 1]), up = code => input.handle(['k', code, 0]);
  down('KeyA'); down('KeyA'); up('KeyA');
  assert.deepStrictEqual(take().map(e => [e[2], e[4]]), [[true, false], [true, true], [false, false]]);
  down('ShiftRight'); down('ShiftRight'); up('ShiftRight');
  assert.deepStrictEqual(take().map(e => e[2]), [true, false]);
  down('CapsLock'); down('CapsLock'); up('CapsLock'); take();
  down('KeyA'); up('KeyA');
  assert.strictEqual(take()[0][3], 0x10000, 'Caps Lock on: capital letters');
  down('CapsLock'); up('CapsLock'); take();
  down('KeyA'); up('KeyA');
  assert.strictEqual(take()[0][3], 0, 'and off again');
});

test('mac: volume and media keys, and blocking Command', () => {
  const { input, take } = setup();
  input.handle(['c', ['AudioVolumeUp']]); input.handle(['k', 'MediaPlayPause', 0]); input.handle(['k', 'constructor', 1]);
  assert.deepStrictEqual(take(), [['media', 0, true], ['media', 0, false]]);
  input.setOptions({ blockWinKey: true });
  input.handle(['c', ['MetaLeft', 'KeyQ']]);
  assert.deepStrictEqual(take().map(e => [e[1], e[3]]), [[KEYS.KeyQ, 0], [KEYS.KeyQ, 0]], 'Command is left out');
});

test('mac: typing, scrolling and letting go of everything', () => {
  const { input, take } = setup();
  input.handle(['t', 'é\n']); input.handle(['w', 120]); input.handle(['h', 120]);
  assert.deepStrictEqual(take(), [['text', 'é'], ['key', 36, true, 0, false], ['key', 36, false, 0, false], ['scroll', 60, 0], ['scroll', 0, -60]]);
  input.handle(['k', 'ShiftLeft', 1]); input.handle(['b', 0, 1]); take();
  input.releaseAll();
  assert.deepStrictEqual(take().map(e => e[0]), ['key', 'mouse']);
});

test('mac: control is unavailable until macOS allows it, with the reason', () => {
  let ok = false;
  const { input } = setup({ trusted: () => ok });
  assert.strictEqual(input.available(), false);
  assert.match(input.loadError(), /Accessibility/);
  ok = true;
  assert.strictEqual(input.available(), true);
});

test('mac: the wording says Mac, and names people chose stay', () => {
  const same = s => assert.strictEqual(text(s), s);
  for (const [from, to] of [
    ['Sign in to connect to this PC.', 'Sign in to connect to this Mac.'],
    ['The PC\'s monitor. Your PC is back.', 'The Mac\'s monitor. Your Mac is back.'],
    ['a phone, tablet, laptop or another PC. Nothing', 'a phone, tablet, laptop or another computer. Nothing'],
    ['installs it on their own PC; nobody can reach anyone else\'s PC.', 'installs it on their own computer; nobody can reach anyone else\'s computer.'],
    ['On their Windows PC, the first screen', 'On their computer, the first screen'],
    ['Search by name, PC name or code', 'Search by name, computer name or code'],
    ['Keep it running; it lives in the tray.', 'Keep it running; it lives in the menu bar.'],
    ['(or use "Copy remote link" in the tray menu)', '(or use "Copy remote link" in the menu bar)'],
    ['PC', 'Computer'],
  ]) assert.strictEqual(text(from), to);
  ['Living room PC', 'PC-7F3K', 'My PC', 'PCI card', 'portray', ''].forEach(same);
  assert.strictEqual(text(undefined), undefined);
});

test('mac: new versions are only announced; the button opens the download page', () => {
  const opened = [];
  const u = new Updater({ app: {}, version: '1.0.0', getMode: () => 'auto', isBusy: () => false, beforeInstall: () => {}, openPage: url => opened.push(url), manual: true });
  u.au = { downloadUpdate: () => assert.fail('it must not download'), quitAndInstall: () => assert.fail('it must not install') };
  u.set({ state: 'available', latest: '1.1.0' });
  u.proceed();
  assert.strictEqual(u.status.state, 'available');
  u.download();
  assert.deepStrictEqual(opened, [u.status.url]);
  assert.match(u.status.url, /^https:\/\/github\.com\/.+\/releases$/);
});

test('tunnel tool: the right download for each computer', () => {
  assert.match(cloudflaredFor('win32', 'x64').url, /cloudflared-windows-amd64\.exe$/);
  assert.match(cloudflaredFor('darwin', 'arm64').url, /cloudflared-darwin-arm64\.tgz$/);
  assert.match(cloudflaredFor('darwin', 'x64').url, /cloudflared-darwin-amd64\.tgz$/);
  assert.strictEqual(cloudflaredFor('win32', 'x64').file, 'cloudflared.exe');
  assert.strictEqual(cloudflaredFor('darwin', 'arm64').file, 'cloudflared');
});
