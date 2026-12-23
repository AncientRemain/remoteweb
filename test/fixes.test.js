// Fix a stuck PC: which programs "Force-close" and "Close all apps" may close. And updates that can't start.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const { pickToClose, keepReason } = require('../src/main/fixes');

const OWN = 'C:\Users\me\AppData\Local\Programs\Beam Remote\Beam Remote.exe';

test('fixes: Beam Remote and Windows\' own programs are never closed', () => {
  assert.strictEqual(keepReason({ pid: 1234, exe: 'Beam Remote.exe', file: OWN }, OWN), 'beam');
  assert.strictEqual(keepReason({ pid: 99, exe: 'explorer.exe', file: 'C:\Windows\explorer.exe' }, OWN), 'windows');
  assert.strictEqual(keepReason({ pid: 98, exe: 'DWM.EXE', file: '' }, OWN), 'windows');
  assert.strictEqual(keepReason({ pid: 4, exe: '', file: '' }, OWN), 'windows');
  assert.strictEqual(keepReason({ pid: 500, exe: 'CredentialUIBroker.exe', file: 'C:\Windows\System32\CredentialUIBroker.exe' }, OWN), '', 'a stuck Windows prompt can be closed');
  assert.strictEqual(keepReason({ pid: 501, exe: 'chrome.exe', file: 'C:\Program Files\Google\Chrome\Application\chrome.exe' }, OWN), '');
});

test('fixes: "Close all apps" picks every open app except those', () => {
  const list = [
    { pid: 10, exe: 'chrome.exe', file: 'C:\chrome.exe', title: 'Google' },
    { pid: 11, exe: 'explorer.exe', file: 'C:\Windows\explorer.exe', title: 'Downloads' },
    { pid: 12, exe: 'Beam Remote.exe', file: OWN, title: 'Beam Remote' },
    { pid: 13, exe: 'Discord.exe', file: 'C:\Discord.exe', title: 'Discord' },
    { pid: process.pid, exe: 'node.exe', file: 'C:\node.exe', title: 'tests' },
  ];
  assert.deepStrictEqual(pickToClose(list, OWN).map(p => p.exe), ['chrome.exe', 'Discord.exe']);
});

// ---- updates that can't start (an antivirus program stops the installer) ----

const { Updater } = require('../src/main/updater');
const startUpdate = (installerPath, admin = false) => new Promise(done => {
  const seen = { quit: 0, failed: [], library: 0 };
  const u = new Updater({ app: { quit: () => { seen.quit++; } }, version: '1.0.0', getMode: () => 'auto', isBusy: () => false, manual: false, beforeInstall: () => {}, installFailed: m => seen.failed.push(m) });
  u.au = { installerPath, downloadedUpdateHelper: { downloadedFileInfo: { isAdminRightsRequired: admin } }, quitAndInstall: () => { seen.library++; } };
  u.set({ state: 'ready', latest: '1.1.0' });
  assert.strictEqual(u.installNow(), true);
  setTimeout(() => done({ u, seen }), 1200);
});

test('update: the app stays open when the installer can\'t start, and can try again later', async () => {
  const { u, seen } = await startUpdate(path.join(os.tmpdir(), 'no-such-installer.exe'));
  assert.strictEqual(seen.quit, 0);
  assert.strictEqual(seen.failed.length, 1);
  assert.strictEqual(u.status.state, 'error');
  assert.match(u.status.message, /stopped the update/);
  assert.strictEqual(u.installing, false);
});

test('update: the app closes once the installer is running, and it isn\'t started twice', async () => {
  const { u, seen } = await startUpdate(process.execPath); // any program that starts will do
  assert.strictEqual(seen.quit, 1);
  assert.strictEqual(seen.failed.length, 0);
  assert.strictEqual(u.au.quitAndInstallCalled, true);
});

test('update: a copy for all users still goes through Windows\' permission prompt', async () => {
  const { seen } = await startUpdate(process.execPath, true);
  assert.deepStrictEqual([seen.library, seen.quit], [1, 0]);
});
