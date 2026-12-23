// Power & sign-in: reading Windows' answers, and what the setup button would change.
const test = require('node:test');
const assert = require('node:assert');
const { planValues, regText, hibernateListed, setCommands, setupCommands, wakeTimeProblem } = require('../src/main/power');

const LOCK = `Power Scheme GUID: 446e4ef8-dc92-47db-9ba6-d5db74386e18  (Ultimate Performance)
  Subgroup GUID: fea3413e-7e05-4911-9a71-700331f1c294  (Settings belonging to no subgroup)
    Power Setting GUID: 0e796bdb-100d-47d6-a2d5-f7d2daa51f51  (Require a password on wakeup)
      Possible Setting Index: 000
      Possible Setting Index: 001
    Current AC Power Setting Index: 0x00000000
    Current DC Power Setting Index: 0x00000001`;

test('power: reads the plan values in any Windows language', () => {
  assert.deepStrictEqual(planValues(LOCK), { ac: 0, dc: 1 });
  assert.deepStrictEqual(planValues('Index der aktuellen Wechselstromeinstellung: 0x00000001\n Index der Gleichstromeinstellung: 0x00000000'), { ac: 1, dc: 0 });
  // Settings with a range list their limits first.
  assert.deepStrictEqual(planValues('Min: 0x00000000\nMax: 0xffffffff\nStep: 0x00000001\nAC: 0x00000000\nDC: 0x00000258'), { ac: 0, dc: 600 });
});

test('power: a setting Windows left out is unknown, not a value', () => {
  assert.strictEqual(planValues('Power Scheme GUID: 446e4ef8-dc92-47db-9ba6-d5db74386e18  (Ultimate Performance)'), null);
  assert.strictEqual(planValues(null), null);
  assert.strictEqual(regText(null, 'AutoAdminLogon'), null);
  assert.strictEqual(regText('    AutoAdminLogon    REG_SZ    1\r\n', 'AutoAdminLogon'), '1');
});

test('power: hibernate counts only when Windows lists it as available', () => {
  assert.strictEqual(hibernateListed('available on this system:\n    Standby (S3)\n    Hibernate\n\nThe following sleep states are not available:\n'), true);
  assert.strictEqual(hibernateListed('available on this system:\n    Standby (S3)\n\nThe following sleep states are not available:\n    Hibernate\n'), false);
});

test('power: setup changes only what is not right yet', () => {
  const good = { signInOnWake: false, signInOnWakeLocked: false, wakeTimers: true };
  assert.deepStrictEqual(setupCommands(good), [], 'nothing to change, so no Windows prompt');
  assert.strictEqual(setupCommands({ ...good, wakeTimers: false }).length, 3);
  assert.strictEqual(setupCommands({ ...good, signInOnWake: true, wakeTimers: false }).length, 6);
  assert.deepStrictEqual(setupCommands({ ...good, signInOnWake: true, signInOnWakeLocked: true }), [], 'a policy can\'t be changed from here');
  assert.deepStrictEqual(setCommands('something else', true), []);
});

test('power: wake-up times that are too soon or too far are refused', () => {
  const now = Date.parse('2026-12-03T21:54:00');
  assert.match(wakeTimeProblem(now + 60000, now), /2 minutes/);
  assert.match(wakeTimeProblem(NaN, now), /2 minutes/);
  assert.match(wakeTimeProblem(now + 8 * 86400000, now), /within a week/);
  assert.strictEqual(wakeTimeProblem(now + 3 * 60000, now), '');
});
