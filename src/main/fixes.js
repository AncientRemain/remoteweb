// When something on the PC gets stuck: force-close the window in front or every open app, show the
// desktop, or find out what's in front. These run inside Beam Remote instead of as simulated keys,
// so they still work when a window that Windows shields from simulated input (a passkey or
// security prompt, an installer) is in front and the mouse seems frozen.
'use strict';
const path = require('path');
const { execFile } = require('child_process');

let fn = null;
try {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  fn = {
    GetForegroundWindow: user32.func('__stdcall', 'GetForegroundWindow', 'void *', []),
    GetWindowThreadProcessId: user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', ['void *', 'void *']),
    GetWindowTextW: user32.func('__stdcall', 'GetWindowTextW', 'int', ['void *', 'void *', 'int']),
    OpenProcess: kernel32.func('__stdcall', 'OpenProcess', 'void *', ['uint32', 'bool', 'uint32']),
    QueryFullProcessImageNameW: kernel32.func('__stdcall', 'QueryFullProcessImageNameW', 'bool', ['void *', 'uint32', 'void *', 'void *']),
    CloseHandle: kernel32.func('__stdcall', 'CloseHandle', 'bool', ['void *']),
  };
} catch { fn = null; }

// Windows' own processes: closing these would take the desktop, the taskbar or sign-in with them.
const PROTECTED = new Set([
  'explorer.exe', 'dwm.exe', 'csrss.exe', 'winlogon.exe', 'wininit.exe', 'lsass.exe', 'services.exe', 'smss.exe', 'svchost.exe',
  'sihost.exe', 'ctfmon.exe', 'fontdrvhost.exe', 'logonui.exe', 'lockapp.exe', 'shellexperiencehost.exe', 'startmenuexperiencehost.exe',
  'searchhost.exe', 'searchapp.exe', 'textinputhost.exe', 'runtimebroker.exe', 'taskhostw.exe', 'conhost.exe', 'system', 'registry',
]);

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

function imagePath(pid) {
  if (!fn || !pid) return '';
  const h = fn.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!h) return '';
  try {
    const buf = Buffer.alloc(1040);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(520, 0);
    return fn.QueryFullProcessImageNameW(h, 0, buf, size) ? buf.toString('utf16le', 0, size.readUInt32LE(0) * 2) : '';
  } finally { fn.CloseHandle(h); }
}

// The window in front: its process id, program file and title.
function foreground() {
  if (!fn) return null;
  const hwnd = fn.GetForegroundWindow();
  if (!hwnd) return null;
  const pidBuf = Buffer.alloc(4);
  fn.GetWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf.readUInt32LE(0);
  const titleBuf = Buffer.alloc(1024);
  const len = fn.GetWindowTextW(hwnd, titleBuf, 512);
  const file = imagePath(pid);
  return { pid, file, exe: file ? path.basename(file) : '', title: len > 0 ? titleBuf.toString('utf16le', 0, len * 2) : '' };
}

const nameOf = w => (w.title ? w.title.slice(0, 60) : '') || (w.exe ? w.exe.replace(/\.exe$/i, '') : '') || 'That window';

// Why a process must be left alone, or '' if it may be closed.
function keepReason(p, ownExe) {
  const exe = String(p.exe || '').toLowerCase();
  if (p.pid === process.pid || (p.file && ownExe && p.file.toLowerCase() === ownExe.toLowerCase())) return 'beam';
  if (PROTECTED.has(exe)) return 'windows';
  if (!exe && p.pid <= 4) return 'windows';
  return '';
}

function kill(pid) {
  try { process.kill(pid); return 'ok'; } catch (e) { return e.code === 'ESRCH' ? 'gone' : 'denied'; }
}

const ADMIN_HINT = 'Windows shields it from normal apps (it runs as administrator or is a Windows security window). On the PC, App & updates → Restart as administrator lets Beam Remote handle those.';

// Force-closes the program whose window is in front.
function closeFront({ ownExe, dryRun = false } = {}) {
  const w = foreground();
  if (!w || !w.pid) return { ok: false, message: 'Nothing is in front to close.' };
  const name = nameOf(w);
  const why = keepReason(w, ownExe);
  if (why === 'beam') return { ok: false, message: 'Beam Remote itself is in front, so nothing was closed.' };
  if (why === 'windows') return { ok: false, message: `${name} is part of Windows (${w.exe || 'system'}), so it wasn't closed.` };
  if (dryRun) return { ok: true, dryRun: true, message: `Test copy: would close ${name} (${w.exe || `process ${w.pid}`}).`, target: w };
  const r = kill(w.pid);
  if (r === 'ok' || r === 'gone') return { ok: true, message: `Closed ${name}.`, target: w };
  return { ok: false, message: `${name} couldn't be closed. ${ADMIN_HINT}`, target: w };
}

// Every program with a window open, except Windows' own and Beam Remote.
function windowedApps(cb) {
  const ps = "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [pscustomobject]@{ pid = $_.Id; exe = $_.ProcessName + '.exe'; file = $_.Path; title = $_.MainWindowTitle } } | ConvertTo-Json -Compress";
  execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000, maxBuffer: 4 << 20 }, (err, out) => {
    if (err) return cb([]);
    let list = [];
    try { list = JSON.parse(out || '[]'); } catch { list = []; }
    cb(Array.isArray(list) ? list : [list]);
  });
}

function pickToClose(list, ownExe) {
  return list.filter(p => p && p.pid && !keepReason({ ...p, exe: p.exe }, ownExe) && p.pid !== process.pid);
}

// Force-closes every open app (unsaved work is lost). Windows' own and Beam Remote stay.
function closeAll({ ownExe, dryRun = false } = {}, cb) {
  windowedApps(list => {
    const targets = pickToClose(list, ownExe);
    if (!targets.length) return cb({ ok: true, message: 'No apps were open.' });
    const names = [...new Set(targets.map(t => t.exe.replace(/\.exe$/i, '')))];
    if (dryRun) return cb({ ok: true, dryRun: true, message: `Test copy: would close ${targets.length} app${targets.length > 1 ? 's' : ''} (${names.slice(0, 8).join(', ')}${names.length > 8 ? '…' : ''}).`, targets });
    let closed = 0, denied = 0;
    for (const t of targets) { const r = kill(t.pid); if (r === 'ok' || r === 'gone') closed++; else denied++; }
    cb({
      ok: denied === 0,
      message: `Closed ${closed} app${closed === 1 ? '' : 's'}.${denied ? ` ${denied} couldn't be closed: ${ADMIN_HINT}` : ''}`,
    });
  });
}

// Minimizes every window (the same as Win+D), through Windows' shell rather than a simulated key.
function showDesktop({ dryRun = false } = {}, cb) {
  if (dryRun) return cb({ ok: true, dryRun: true, message: 'Test copy: would show the desktop.' });
  execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', '(New-Object -ComObject Shell.Application).MinimizeAll()'], { windowsHide: true, timeout: 15000 }, err => {
    cb(err ? { ok: false, message: 'The desktop couldn\'t be shown.' } : { ok: true, message: 'Showing the desktop.' });
  });
}

module.exports = { foreground, closeFront, closeAll, showDesktop, pickToClose, keepReason, PROTECTED, available: () => !!fn };
