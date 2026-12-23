// The Windows settings behind "Restart this PC" and "Sleep until…": reading them, and which
// powercfg commands put them right. Reading needs no admin rights and never blocks the app.
const { execFile } = require('child_process');

const ID = {
  SUB_NONE: 'fea3413e-7e05-4911-9a71-700331f1c294', CONSOLELOCK: '0e796bdb-100d-47d6-a2d5-f7d2daa51f51',
  SUB_SLEEP: '238c9fa8-0aad-41ed-83f4-97be242c8f20', RTCWAKE: 'bd3b718a-0680-4d9d-8ab2-e1d2b4ac806d',
};
const WINLOGON = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon';

const run = (cmd, args) => new Promise(resolve => {
  execFile(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 6000 }, (err, out) => resolve(err ? null : String(out || '')));
});

// "powercfg /qh" ends with the plugged-in value and then the battery value. The words around them
// depend on the Windows language, so only the numbers are read. null = Windows didn't say.
function planValues(out) {
  const all = String(out || '').match(/0x[0-9a-f]+/gi);
  if (!all || all.length < 2) return null;
  const [ac, dc] = all.slice(-2).map(x => parseInt(x, 16));
  return { ac, dc };
}

function regText(out, name) {
  const m = new RegExp(`${name}\\s+REG_\\w+\\s+(\\S+)`, 'i').exec(String(out || ''));
  return m ? m[1] : null;
}

const hibernateListed = out => /^\s+Hibernate\s*$/im.test(String(out || '').split(/not available/i)[0]);

async function read() {
  if (process.platform !== 'win32') return { supported: false };
  // /qh, not /q: "Require a password on wakeup" is a hidden setting that /q leaves out.
  const plan = (sub, setting) => run('powercfg', ['/qh', 'SCHEME_CURRENT', sub, setting]).then(planValues);
  const [lock, timers, states, policy, logon] = await Promise.all([
    plan(ID.SUB_NONE, ID.CONSOLELOCK), plan(ID.SUB_SLEEP, ID.RTCWAKE), run('powercfg', ['/a']),
    run('reg', ['query', `HKLM\\SOFTWARE\\Policies\\Microsoft\\Power\\PowerSettings\\${ID.CONSOLELOCK}`, '/v', 'ACSettingIndex']),
    run('reg', ['query', WINLOGON, '/v', 'AutoAdminLogon']),
  ]);
  const forced = regText(policy, 'ACSettingIndex');
  return {
    supported: true,
    autoSignIn: regText(logon, 'AutoAdminLogon') === '1',
    signInOnWake: forced != null ? Number(forced) !== 0 : !lock || lock.ac !== 0, // unknown = Windows' default: ask
    signInOnWakeLocked: forced != null,
    wakeTimers: !timers || timers.ac === 1, // 2 = "important ones only", which skips ours
    hibernate: hibernateListed(states),
  };
}

// Commands for one setting, plugged in and on battery.
function setCommands(what, on) {
  const [sub, setting] = what === 'signInOnWake' ? [ID.SUB_NONE, ID.CONSOLELOCK] : what === 'wakeTimers' ? [ID.SUB_SLEEP, ID.RTCWAKE] : [];
  if (!sub) return [];
  return ['/setacvalueindex', '/setdcvalueindex'].map(x => ['powercfg', x, 'SCHEME_CURRENT', sub, setting, on ? '1' : '0'])
    .concat([['powercfg', '/setactive', 'SCHEME_CURRENT']]);
}

// Only what still has to change, so a PC that is already set up never shows Windows' prompt.
function setupCommands(p) {
  return [
    ...(p.signInOnWake && !p.signInOnWakeLocked ? setCommands('signInOnWake', false) : []),
    ...(!p.wakeTimers ? setCommands('wakeTimers', true) : []),
  ];
}

// Why this wake-up time can't be used, or '' when it's fine.
function wakeTimeProblem(until, now = Date.now()) {
  if (!Number.isFinite(until) || until <= now + 2 * 60000) return 'Pick a wake-up time at least 2 minutes from now.';
  if (until >= now + 7 * 86400000) return 'Pick a wake-up time within a week.';
  return '';
}

module.exports = { read, planValues, regText, hibernateListed, setCommands, setupCommands, wakeTimeProblem };
