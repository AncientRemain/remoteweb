// Fix a stuck PC: which programs "Force-close" and "Close all apps" may close.
const test = require('node:test');
const assert = require('node:assert');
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
