// Paid copies: activation codes, seller copies and the activation server (the "hub").
//
// Every copy is one of:
//   hub      the owner's PC. It holds the signing key, makes every code and activates copies.
//   founder  set up before copies were paid for: free for good, and allowed to sell.
//   seller   activated with a seller code, or a founder the hub has accepted.
//   user     activated with a normal code.
//   none     needs a code before it can be set up or used.
// A license is a short statement signed with the hub's private key and tied to one PC. Copies
// check it with the public key below, so a copy keeps working when the hub can't be reached.
// Codes are one-time: the hub records which PC used each one. Activated copies check in with the
// hub now and then (PC name, Windows and app version), which is how the owner sees every copy
// and can make it a seller, take selling away, or remove its access.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { EventEmitter } = require('events');

// The hub's public key (Ed25519, SPKI DER, base64). Its private key exists only on the hub.
const PUBLIC_KEY = 'MCowBQYDK2VwAyEA2EU2974hxbbUxzTYmAhi3oDmMtRPMqmotVF8MPO4jBc=';
// Where copies reach the hub.
const HUB_URL = 'https://remote.darthsmp.online';
// Copies whose settings folder is older than this were set up before copies were paid for.
const FOUNDER_CUTOFF = Date.parse('2026-11-22T01:44:00Z');
// The link sellers give to buyers.
const DOWNLOAD_URL = 'https://github.com/AncientRemain/remoteweb/releases/latest';

const KEY_FILE = 'license-hub-key.pem';
const HUB_FILE = 'license-hub.json';
const STATE_FILE = 'license.json';
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O or 1/I: easy to read out
const MAX_UNUSED = 30;   // a seller's unsold codes at any time
const MAX_BATCH = 10;    // codes made in one go
const MAX_WAITING = 200; // open access requests at any time
const MAX_KEPT = 600;    // access requests remembered (open ones are never dropped)
const MAX_FOUNDER_WAIT = 100; // early copies waiting for the owner to let them sell

// Text someone typed, made safe to keep and show: one line, no control characters, capped.
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// "Windows 11" / "Windows 10", from the build number.
function windowsName() {
  if (process.platform === 'darwin') return 'macOS';
  const build = Number(String(os.release()).split('.')[2]) || 0;
  return build >= 22000 ? 'Windows 11' : build ? 'Windows 10' : os.type();
}

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const cleanCode = c => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const validCode = c => typeof c === 'string' && c.length === 8 && [...c].every(ch => CODE_CHARS.includes(ch));
const showCode = c => `${c.slice(0, 4)}-${c.slice(4)}`;
const validPc = pc => typeof pc === 'string' && /^[0-9a-f]{24}$/.test(pc);
const pcFromGuid = guid => (guid ? sha256(`beam-remote-pc:${guid}`).slice(0, 24) : null);
const founderTag = (pc, since) => crypto.createHmac('sha256', `beam-founder:${pc}`).update(String(since)).digest('hex').slice(0, 32);

function makeCode() {
  let s = '';
  for (const b of crypto.randomBytes(8)) s += CODE_CHARS[b & 31];
  return s;
}

function publicKeyFrom(b64) {
  return crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
}

function signLicense(privateKey, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  return `${body.toString('base64url')}.${crypto.sign(null, body, privateKey).toString('base64url')}`;
}

// The license's contents if the signature is good, else null.
function readLicense(token, publicKey) {
  if (typeof token !== 'string' || token.length > 4000) return null;
  const [a, b] = token.split('.');
  if (!a || !b) return null;
  try {
    const body = Buffer.from(a, 'base64url');
    if (!crypto.verify(null, body, publicKey, Buffer.from(b, 'base64url'))) return null;
    const p = JSON.parse(body.toString('utf8'));
    return p && p.v === 1 && (p.kind === 'user' || p.kind === 'seller') && validPc(p.pc) ? p : null;
  } catch { return null; }
}

// This PC's id: a hash of Windows' machine id (the same after reinstalling the app).
function machineGuid() {
  try {
    if (process.platform === 'darwin') {
      const id = /"IOPlatformUUID" = "([^"]+)"/.exec(execFileSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 5000 }));
      return id ? id[1].toLowerCase() : null;
    }
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const m = /MachineGuid\s+REG_SZ\s+(\S+)/i.exec(out);
    return m ? m[1].toLowerCase() : null;
  } catch { return null; }
}

// When this copy was first set up: the oldest of the settings folder and its first files.
function setupTime(dir) {
  let t = Infinity;
  for (const f of ['', 'config.json', 'secrets.json', 'security-log.txt']) {
    try {
      const s = fs.statSync(path.join(dir, f));
      const b = s.birthtimeMs || s.ctimeMs;
      if (b > 0) t = Math.min(t, b);
    } catch { /* not there */ }
  }
  return Number.isFinite(t) ? Math.round(t) : Date.now();
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function writeJson(file, obj) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

// ---------------------------------------------------------------- the hub (owner's PC only)
class Hub {
  constructor({ dir, privateKey, publicKey, cutoff = FOUNDER_CUTOFF, log = () => {}, notify = () => {}, onRequest = () => {} }) {
    this.file = path.join(dir, HUB_FILE);
    this.key = privateKey;
    this.publicKey = publicKey;
    this.cutoff = cutoff;
    this.log = log;
    this.notify = notify;       // one line for the owner's activity log
    this.onRequest = onRequest; // someone asked for access
    const db = readJson(this.file) || {};
    this.db = {
      v: 1,
      settings: { price: '$20', note: '', ...(db.settings || {}) },
      sellers: db.sellers || {},
      codes: db.codes || {},
      pending: db.pending || {},
      requests: db.requests || {},
      copies: db.copies || {},
      dismissed: db.dismissed || {},
    };
    // Before 1.10.3 early copies could become sellers by themselves; anyone could pretend to be one.
    delete this.db.settings.autoFounders;
    this.syncCopies();
    this.hits = new Map();   // ip -> request times (everything)
    this.fails = new Map();  // ip -> wrong-code times
    this.asks = new Map();   // ip -> access-request times
    this.founderAsks = new Map(); // ip -> times an early copy first asked to sell
  }

  sellerName(by) {
    if (by === 'hub') return 'you';
    const s = this.db.sellers[by];
    return s ? s.label || s.sid : 'a seller';
  }

  waiting() { return Object.values(this.db.requests).filter(r => r.status === 'pending').length; }

  // ---- every activated copy, one record per PC
  // Copies activated before the hub kept this list are added from its codes, requests and sellers.
  syncCopies() {
    const C = this.db.copies;
    const add = (pc, rec) => { if (validPc(pc) && !C[pc]) C[pc] = this.newCopy(pc, rec); };
    for (const c of Object.values(this.db.codes)) {
      if (!c.used) continue;
      const sl = c.used.sid ? this.db.sellers[c.used.sid] : null;
      add(c.used.pc, { via: c.kind === 'seller' ? 'seller-code' : 'code', code: c.code, by: c.by, at: c.used.at, kind: c.kind === 'seller' && !(sl && sl.blocked) ? 'seller' : 'user', sid: c.used.sid || null });
    }
    for (const r of Object.values(this.db.requests)) {
      if (r.status !== 'unlocked') continue;
      add(r.pc, { via: 'request', name: r.name, pcName: r.pcName, os: r.os, by: r.by, reason: r.reason, at: r.doneAt || r.at });
      const c = C[r.pc];
      if (c && !c.name) c.name = r.name;
      if (c && !c.pcName && r.pcName) { c.pcName = r.pcName; c.os = c.os || r.os; }
    }
    for (const sl of Object.values(this.db.sellers)) {
      add(sl.pc, { via: sl.kind === 'founder' ? 'founder' : 'seller-code', by: 'hub', at: sl.at, kind: sl.blocked ? 'user' : 'seller', sid: sl.sid, label: sl.label });
      const c = C[sl.pc];
      if (c && !c.sid) c.sid = sl.sid;
    }
  }

  newCopy(pc, rec = {}) {
    return {
      pc, label: '', name: '', pcName: '', os: '', version: '', via: 'code', code: null, by: 'hub', reason: null,
      at: Date.now(), seen: null, kind: 'user', sid: null, revoked: false, revokedAt: null, ...rec,
    };
  }

  // What a copy told the hub about itself: its PC's name, Windows and app version.
  touch(c, { pcName, os: osName, version } = {}) {
    if (pcName) c.pcName = clip(pcName, 40);
    if (osName) c.os = clip(osName, 30);
    if (version) c.version = clip(version, 20);
    c.seen = Date.now();
  }

  // The record for a copy that just got access (a code, an unlocked request, a founder).
  gained(pc, rec, info) {
    const c = this.db.copies[pc] || (this.db.copies[pc] = this.newCopy(pc));
    for (const [k, v] of Object.entries(rec)) if (v !== undefined && v !== null && v !== '') c[k] = v;
    if (info) this.touch(c, info);
    return c;
  }

  removedError() { return { ok: false, revoked: true, error: 'The owner removed this PC\'s access to Beam Remote. If you think that\'s a mistake, talk to the person you got it from.' }; }
  isRemoved(pc) { const c = this.db.copies[pc]; return !!(c && c.revoked); }

  // A copy checking in. Answers whether it still has access and, when the owner changed what it
  // may do (made it a seller, took selling away, gave access back), sends the license it needs.
  check({ pc, license, pcName, os: osName, version }) {
    if (!validPc(pc)) return { ok: false, error: 'This copy sent a bad request.' };
    const lic = readLicense(license, this.publicKey);
    const held = lic && lic.pc === pc ? lic : null;
    let c = this.db.copies[pc];
    if (!c) {
      if (!held) return { ok: true, status: 'unknown' };
      // Activated in a way the hub has no record of (e.g. its records were reset): keep it.
      const via = held.code === 'founder' ? 'founder' : String(held.code || '').startsWith('request:') ? 'request' : held.kind === 'seller' ? 'seller-code' : 'code';
      c = this.db.copies[pc] = this.newCopy(pc, { via, by: held.by || 'hub', kind: held.kind, sid: held.sid || null, at: held.at || Date.now(), code: /^[0-9A-Z]{8}$/.test(String(held.code)) ? held.code : null });
    }
    this.touch(c, { pcName, os: osName, version });
    if (c.revoked) { this.save(); return { ok: true, status: 'revoked' }; }
    const out = { ok: true, status: 'active', kind: c.kind };
    const own = c.sid ? this.db.sellers[c.sid] : null;
    // Seller keys go only to a copy that holds a license for this PC: anyone can claim a PC's id.
    if (c.kind === 'seller' && held && (held.kind !== 'seller' || held.sid !== c.sid || !own || !own.secret)) {
      let sl = own;
      if (!sl || sl.pc !== pc) { sl = this.newSeller('granted', pc); c.sid = sl.sid; }
      sl.blocked = false;
      out.secret = this.rekey(sl);
      out.license = this.sign({ kind: 'seller', pc, by: 'hub', code: 'granted', sid: sl.sid });
    } else if (c.kind === 'user' && (!held || held.kind !== 'user')) {
      out.license = this.sign({ kind: 'user', pc, by: c.by || 'hub', code: c.code || 'granted' });
    }
    this.save();
    return out;
  }

  // The owner renames a copy, makes it a seller or a normal copy, or removes or restores access.
  setCopy(pc, { label, kind, revoked } = {}) {
    const c = this.db.copies[pc];
    if (!c) return false;
    const sl = c.sid ? this.db.sellers[c.sid] : null;
    if (typeof label === 'string') c.label = clip(label, 40);
    if (kind === 'seller' || kind === 'user') {
      c.kind = kind;
      if (sl) sl.blocked = kind !== 'seller' || c.revoked;
      if (kind === 'seller' && sl) sl.secret = null; // a fresh key next time this copy asks or checks in
      if (kind === 'seller' && !sl) { const n = this.newSeller('granted', pc); n.blocked = !!c.revoked; c.sid = n.sid; }
      this.notify(`${this.copyName(c)} ${kind === 'seller' ? 'can now sell copies' : 'can no longer sell copies'}.`);
    }
    if (typeof revoked === 'boolean' && revoked !== c.revoked) {
      c.revoked = revoked;
      c.revokedAt = revoked ? Date.now() : null;
      const s2 = c.sid ? this.db.sellers[c.sid] : null;
      if (s2) s2.blocked = revoked || c.kind !== 'seller';
      // A copy that loses access stops waiting for an answer to its old request.
      if (revoked) for (const r of Object.values(this.db.requests)) if (r.pc === pc && r.status === 'pending') { r.status = 'declined'; r.by = 'hub'; r.doneAt = Date.now(); }
      this.notify(`${this.copyName(c)} ${revoked ? 'lost access to Beam Remote' : 'has access to Beam Remote again'}.`);
    }
    this.save();
    return true;
  }

  copyName(c) { return c.label || c.name || c.pcName || 'A copy'; }

  copiesList() {
    return Object.values(this.db.copies).sort((a, b) => (b.at || 0) - (a.at || 0)).map(c => ({
      pc: c.pc, label: c.label, name: c.name, pcName: c.pcName, os: c.os, version: c.version, via: c.via,
      code: c.code ? showCode(c.code) : '', by: this.sellerName(c.by), reason: c.reason, at: c.at, seen: c.seen,
      kind: c.kind, revoked: c.revoked, revokedAt: c.revokedAt,
    }));
  }

  // ---- access requests: someone without a code asks, with their name and a short message
  request({ pc, name, message, pcName, os: osName }, ip) {
    if (!validPc(pc)) return { ok: false, error: 'This copy sent a bad request. Update it and try again.' };
    const who = clip(name, 40);
    if (!who) return { ok: false, error: 'Type your name first.' };
    if (this.isRemoved(pc)) return this.removedError();
    const now = Date.now();
    const recent = (this.asks.get(ip) || []).filter(t => now - t < 3600000);
    if (recent.length >= 5) return { ok: false, error: 'Too many requests from this network. Try again in an hour.' };
    // One open request per PC: a new one replaces the old.
    for (const r of Object.values(this.db.requests)) if (r.pc === pc && r.status === 'pending') { r.status = 'replaced'; r.doneAt = now; }
    if (this.waiting() >= MAX_WAITING) return { ok: false, error: 'Too many people are waiting right now. Try again later.' };
    recent.push(now);
    this.asks.set(ip, recent);
    if (this.asks.size > 5000) this.asks.clear();
    let id;
    do { id = crypto.randomBytes(4).toString('hex'); } while (this.db.requests[id]);
    const secret = crypto.randomBytes(24).toString('hex');
    const r = {
      id, pc, secret: sha256(secret), name: who, message: clip(message, 200), pcName: clip(pcName, 40), os: clip(osName, 30),
      at: now, status: 'pending', by: null, reason: null, doneAt: null, license: null,
    };
    this.db.requests[id] = r;
    this.trimRequests();
    this.save();
    this.notify(`${who} asked for access${r.message ? `: "${r.message}"` : ''}.`);
    this.onRequest(this.publicRequest(r));
    return { ok: true, id, secret };
  }

  // The asking copy checks on its request; once unlocked it gets its license here.
  requestStatus({ id, secret }) {
    const r = this.db.requests[String(id)];
    if (!r || !secret || sha256(secret) !== r.secret) return { ok: false, gone: true, error: 'That request no longer exists.' };
    return { ok: true, status: r.status, license: r.status === 'unlocked' ? r.license : undefined };
  }

  cancelRequest({ id, secret }) {
    const r = this.db.requests[String(id)];
    if (!r || !secret || sha256(secret) !== r.secret) return { ok: false };
    if (r.status === 'pending') { r.status = 'cancelled'; r.doneAt = Date.now(); this.save(); }
    return { ok: true };
  }

  publicRequest(r) { return { id: r.id, name: r.name, message: r.message, pcName: r.pcName, os: r.os, at: r.at }; }

  trimRequests() {
    const all = Object.values(this.db.requests);
    if (all.length <= MAX_KEPT) return;
    for (const r of all.filter(x => x.status !== 'pending').sort((a, b) => (a.doneAt || a.at) - (b.doneAt || b.at)).slice(0, all.length - MAX_KEPT)) delete this.db.requests[r.id];
  }

  save() { writeJson(this.file, this.db); }

  sign(payload) {
    const clean = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined));
    return signLicense(this.key, { v: 1, id: crypto.randomBytes(6).toString('hex'), at: Date.now(), ...clean });
  }

  newCode(kind, by) {
    let c;
    do { c = makeCode(); } while (this.db.codes[c]);
    this.db.codes[c] = { code: c, kind, by, at: Date.now(), used: null, cancelled: false };
    return c;
  }

  newSeller(kind, pc) {
    let sid;
    do { sid = `S${makeCode().slice(0, 6)}`; } while (this.db.sellers[sid]);
    this.db.sellers[sid] = { sid, kind, pc, secret: null, label: '', blocked: false, at: Date.now(), seen: Date.now() };
    return this.db.sellers[sid];
  }

  // A fresh secret for a seller copy: it proves the copy when it asks for codes.
  rekey(seller) {
    const secret = crypto.randomBytes(24).toString('hex');
    seller.secret = sha256(secret);
    seller.seen = Date.now();
    return secret;
  }

  allow(ip) {
    const now = Date.now();
    const list = (this.hits.get(ip) || []).filter(t => now - t < 600000);
    list.push(now);
    this.hits.set(ip, list);
    if (this.hits.size > 5000) this.hits.clear();
    return list.length <= 60;
  }
  wrongCodes(ip) { const now = Date.now(); return (this.fails.get(ip) || []).filter(t => now - t < 3600000); }
  wrong(ip) {
    const list = this.wrongCodes(ip);
    list.push(Date.now());
    this.fails.set(ip, list);
    if (this.fails.size > 5000) this.fails.clear();
  }

  // Requests from other copies, over the internet (POST /api/license/<what>).
  handle(what, body, ip = '?') {
    if (!this.allow(ip)) return { ok: false, error: 'Too many tries. Wait a few minutes and try again.' };
    try {
      if (what === 'redeem') return this.redeem(body || {}, ip);
      if (what === 'founder') return this.founder(body || {}, ip);
      if (what === 'seller') return this.sellerRequest(body || {});
      if (what === 'request') return this.request(body || {}, ip);
      if (what === 'request-status') return this.requestStatus(body || {});
      if (what === 'request-cancel') return this.cancelRequest(body || {});
      if (what === 'check') return this.check(body || {});
    } catch (e) {
      this.log(`license hub: ${e.message}`);
      return { ok: false, error: 'The activation server had a problem. Try again in a minute.' };
    }
    return { ok: false, error: 'Unknown request.' };
  }

  redeem({ code, pc, pcName, os: osName, version }, ip) {
    if (this.wrongCodes(ip).length >= 10) return { ok: false, error: 'Too many wrong codes. Wait an hour, then try again.' };
    if (!validPc(pc)) return { ok: false, error: 'This copy sent a bad request. Update it and try again.' };
    if (this.isRemoved(pc)) return this.removedError();
    const c = cleanCode(code);
    const rec = validCode(c) ? this.db.codes[c] : null;
    if (!rec || rec.cancelled) { this.wrong(ip); return { ok: false, error: 'That code doesn\'t exist or was cancelled. Check it with the person you got it from.' }; }
    const seller = rec.by !== 'hub' ? this.db.sellers[rec.by] : null;
    if (seller && seller.blocked && !rec.used) return { ok: false, error: 'That code can\'t be used any more. Ask the person you got it from for a new one.' };
    if (rec.used && rec.used.pc !== pc) { this.wrong(ip); return { ok: false, error: 'That code was already used on another PC. Each code works on one PC only.' }; }
    // First use, or the same PC again (reinstalled): hand out its license.
    const first = !rec.used;
    let secret, sid;
    if (rec.kind === 'seller') {
      let s = rec.used && rec.used.sid ? this.db.sellers[rec.used.sid] : null;
      if (!s) s = this.newSeller('granted', pc);
      secret = this.rekey(s);
      sid = s.sid;
    }
    rec.used = { pc, at: rec.used ? rec.used.at : Date.now(), sid };
    const license = this.sign({ kind: rec.kind, pc, by: rec.by, code: c, sid });
    this.gained(pc, { via: rec.kind === 'seller' ? 'seller-code' : 'code', code: c, by: rec.by, at: rec.used.at, kind: rec.kind, sid }, { pcName, os: osName, version });
    this.save();
    if (first) this.notify(`A copy was activated with code ${showCode(c)}${rec.kind === 'seller' ? ' as a seller copy' : ''}${seller ? ` (sold by ${seller.label || seller.sid})` : ''}.`);
    return { ok: true, kind: rec.kind, license, secret };
  }

  // A copy that was set up before copies were paid for asks to sell. That claim can't be checked
  // (anyone can send it), so the owner allows each one from the Seller tab. Once allowed and given
  // its seller key, only that copy (with its key or its seller license) can ask again.
  founder({ pc, since, secret: key, license: held, pcName, os: osName, version }, ip = '?') {
    if (!validPc(pc)) return { ok: false, error: 'This copy sent a bad request.' };
    const known = this.db.copies[pc];
    if (known && known.revoked) return this.removedError();
    const off = { ok: false, blocked: true, error: 'Selling is turned off for this copy.' };
    if (known && known.kind === 'user') return off;
    const s = Object.values(this.db.sellers).find(x => x.pc === pc && x.kind === 'founder');
    if (s && s.blocked) return off;
    if (!s) {
      if (this.db.dismissed[pc]) return off;
      const waiting = this.db.pending[pc];
      if (!waiting) {
        const now = Date.now();
        const recent = (this.founderAsks.get(ip) || []).filter(t => now - t < 3600000);
        if (recent.length >= 5) return { ok: false, pending: true, error: 'Too many requests from this network. Try again in an hour.' };
        if (Object.keys(this.db.pending).length >= MAX_FOUNDER_WAIT) return { ok: false, pending: true, error: 'Too many copies are waiting right now. Try again later.' };
        recent.push(now);
        this.founderAsks.set(ip, recent);
        if (this.founderAsks.size > 5000) this.founderAsks.clear();
      }
      this.db.pending[pc] = {
        pc, since: Number(since) || 0, at: waiting ? waiting.at : Date.now(), early: Number(since) > 0 && Number(since) < this.cutoff,
        pcName: clip(pcName, 40) || (waiting && waiting.pcName) || '', os: clip(osName, 30) || (waiting && waiting.os) || '', version: clip(version, 20) || (waiting && waiting.version) || '',
      };
      this.save();
      if (!waiting) this.notify(`A copy that says it had Beam Remote before it was paid for asked to sell${pcName ? ` (${clip(pcName, 40)})` : ''}. Allow it or dismiss it in the Seller tab.`);
      return { ok: false, pending: true, error: 'The owner needs to allow this copy to sell first. It starts working by itself once they do.' };
    }
    if (s.secret) {
      const lic = readLicense(held, this.publicKey);
      const proven = (typeof key === 'string' && sha256(key) === s.secret) || (lic && lic.pc === pc && lic.kind === 'seller' && lic.sid === s.sid);
      if (!proven) return { ok: false, error: 'This copy\'s seller key doesn\'t match. Ask the owner to turn selling off and back on for it.' };
    }
    delete this.db.pending[pc];
    const secret = this.rekey(s);
    const license = this.sign({ kind: 'seller', pc, by: 'hub', code: 'founder', sid: s.sid, founder: true });
    this.gained(pc, { via: 'founder', by: 'hub', kind: 'seller', sid: s.sid, at: known ? known.at : s.at }, { pcName, os: osName, version });
    this.save();
    return { ok: true, kind: 'seller', license, secret };
  }

  sellerRequest({ license, secret, action, count, code, id, reason }) {
    const lic = readLicense(license, this.publicKey);
    if (!lic || lic.kind !== 'seller' || !lic.sid) return { ok: false, error: 'This isn\'t a seller copy.' };
    const s = this.db.sellers[lic.sid];
    if (!s || s.pc !== lic.pc || !s.secret || sha256(secret) !== s.secret) return { ok: false, unknown: true, error: 'The activation server doesn\'t recognise this seller copy any more.' };
    if (this.isRemoved(lic.pc)) return this.removedError();
    if (s.blocked) return { ok: false, blocked: true, error: 'Selling is turned off for this copy.' };
    s.seen = Date.now();
    return this.act(s.sid, action, { count, code, id, reason });
  }

  // Make, cancel or list codes, and unlock or decline access requests, for one seller
  // ('hub' = the owner). Every unlock records why: paid or free.
  act(by, action, { count, code, kind, id, reason } = {}) {
    if (action === 'unlock' || action === 'decline') {
      const r = this.db.requests[String(id)];
      if (!r || r.status !== 'pending') return { ok: false, error: 'That request was already handled or withdrawn.', ...this.view(by) };
      r.status = action === 'unlock' ? 'unlocked' : 'declined';
      r.by = by;
      r.doneAt = Date.now();
      if (action === 'unlock') {
        r.reason = reason === 'free' ? 'free' : 'paid';
        r.license = this.sign({ kind: 'user', pc: r.pc, by, code: `request:${r.id}`, reason: r.reason });
        this.gained(r.pc, { via: 'request', name: r.name, by, reason: r.reason, at: r.doneAt, kind: 'user' }, { pcName: r.pcName, os: r.os });
        this.notify(`${r.name}'s copy was unlocked (${r.reason}) by ${this.sellerName(by)}.`);
      } else this.notify(`${r.name}'s request was declined by ${this.sellerName(by)}.`);
      this.save();
      return { ok: true, ...this.view(by) };
    }
    if (action === 'make') {
      const unused = Object.values(this.db.codes).filter(c => c.by === by && !c.used && !c.cancelled).length;
      const n = Math.max(1, Math.min(MAX_BATCH, Math.floor(Number(count) || 1)));
      if (by !== 'hub' && unused + n > MAX_UNUSED) return { ok: false, error: `You already have ${unused} unsold codes. Sell or cancel some first.`, ...this.view(by) };
      const k = by === 'hub' && kind === 'seller' ? 'seller' : 'user';
      const made = Array.from({ length: n }, () => showCode(this.newCode(k, by)));
      this.save();
      return { ok: true, made, ...this.view(by) };
    }
    if (action === 'cancel') {
      const rec = this.db.codes[cleanCode(code)];
      if (!rec || rec.by !== by || rec.cancelled) return { ok: false, error: 'That code isn\'t one of yours.', ...this.view(by) };
      if (rec.used) return { ok: false, error: 'That code was already used, so it can\'t be cancelled.', ...this.view(by) };
      rec.cancelled = true;
      this.save();
      return { ok: true, ...this.view(by) };
    }
    return { ok: true, ...this.view(by) };
  }

  view(by) {
    const codes = Object.values(this.db.codes).filter(c => c.by === by && !c.cancelled).sort((a, b) => b.at - a.at);
    const reqs = Object.values(this.db.requests);
    // Every seller sees who is waiting; past decisions only their own (the owner sees all).
    const done = reqs.filter(r => (r.status === 'unlocked' || r.status === 'declined') && (by === 'hub' || r.by === by))
      .sort((a, b) => b.doneAt - a.doneAt);
    return {
      price: this.db.settings.price, note: this.db.settings.note,
      codes: codes.slice(0, 300).map(c => ({ code: showCode(c.code), kind: c.kind, at: c.at, used: c.used ? c.used.at : null })),
      ready: codes.filter(c => !c.used).length, sold: codes.filter(c => c.used).length,
      requests: reqs.filter(r => r.status === 'pending').sort((a, b) => a.at - b.at).map(r => this.publicRequest(r)),
      handled: done.slice(0, 40).map(r => ({
        ...this.publicRequest(r), status: r.status, reason: r.reason, doneAt: r.doneAt, byYou: r.by === by,
        by: by === 'hub' ? this.sellerName(r.by) : undefined,
      })),
      unlocked: { paid: done.filter(r => r.by === by && r.reason === 'paid').length, free: done.filter(r => r.by === by && r.reason === 'free').length },
    };
  }

  // ---- owner only (from the dashboard on this PC)
  overview() {
    const counts = {};
    const k = by => counts[by] || (counts[by] = { made: 0, sold: 0, paid: 0, free: 0 });
    for (const c of Object.values(this.db.codes)) {
      if (!c.cancelled) k(c.by).made++;
      if (c.used) k(c.by).sold++;
    }
    const unlocks = Object.values(this.db.requests).filter(r => r.status === 'unlocked');
    for (const r of unlocks) k(r.by)[r.reason === 'free' ? 'free' : 'paid']++;
    const all = Object.values(this.db.codes);
    return {
      settings: { ...this.db.settings },
      sellers: Object.values(this.db.sellers).sort((a, b) => a.at - b.at).map(s => ({
        sid: s.sid, kind: s.kind, label: s.label, blocked: s.blocked, at: s.at, seen: s.seen, ...k(s.sid),
      })),
      pending: Object.values(this.db.pending).sort((a, b) => b.at - a.at),
      copies: this.copiesList(),
      totals: {
        sold: all.filter(c => c.used).length + unlocks.filter(r => r.reason !== 'free').length,
        free: unlocks.filter(r => r.reason === 'free').length,
        ready: all.filter(c => !c.used && !c.cancelled).length,
        sellers: Object.keys(this.db.sellers).length,
        waiting: this.waiting() + Object.keys(this.db.pending).length,
        copies: Object.values(this.db.copies).filter(c => !c.revoked).length,
      },
    };
  }

  setSeller(sid, { label, blocked } = {}) {
    const s = this.db.sellers[sid];
    if (!s) return false;
    if (typeof label === 'string') s.label = label.slice(0, 40);
    if (typeof blocked === 'boolean') {
      s.blocked = blocked;
      const c = this.db.copies[s.pc];
      if (c && c.sid === s.sid && !c.revoked) c.kind = blocked ? 'user' : 'seller';
    }
    this.save();
    return true;
  }

  setSettings({ price, note } = {}) {
    const st = this.db.settings;
    if (typeof price === 'string') st.price = price.trim().slice(0, 20) || '$20';
    if (typeof note === 'string') st.note = note.slice(0, 600);
    this.save();
    return { ...st };
  }

  // Lets a copy that asked (it was set up before paid copies, but too late or by hand) sell.
  allowPending(pc) {
    if (!this.db.pending[pc]) return false;
    delete this.db.dismissed[pc];
    let sl = Object.values(this.db.sellers).find(x => x.pc === pc && x.kind === 'founder');
    if (!sl) sl = this.newSeller('founder', pc);
    const c = this.db.copies[pc];
    if (c) { c.kind = 'seller'; c.sid = sl.sid; }
    delete this.db.pending[pc];
    this.save();
    return true;
  }
  dismissPending(pc) { if (this.db.pending[pc]) this.db.dismissed[pc] = Date.now(); delete this.db.pending[pc]; this.save(); return true; }
}

// ---------------------------------------------------------------- this copy's license
class License extends EventEmitter {
  constructor({ dir, log = () => {}, hubUrl = HUB_URL, publicKey = PUBLIC_KEY, cutoff = FOUNDER_CUTOFF, pc = null, fetchImpl = null, onHubEvent = () => {}, version = '' } = {}) {
    super();
    this.version = String(version || '');
    this.dir = dir;
    this.log = log;
    this.onHubEvent = onHubEvent;
    this.hubUrl = String(hubUrl).replace(/\/+$/, '');
    this.publicKey = publicKeyFrom(publicKey);
    this.cutoff = cutoff;
    this.pc = pc;
    this.fetch = fetchImpl || ((...a) => globalThis.fetch(...a));
    this.kind = 'none';
    this.info = null;       // the license's contents, when there is one
    this.founder = false;
    this.hub = null;
    this.state = {};
    this.sellerStatus = 'idle';  // founders: idle | ok | pending | blocked | offline
    this.sellerError = '';
  }

  get activated() { return this.kind !== 'none'; }
  get canSell() { return this.kind === 'hub' || this.kind === 'seller' || this.kind === 'founder'; }

  save() { try { writeJson(path.join(this.dir, STATE_FILE), this.state); } catch (e) { this.log(`license: can't save: ${e.message}`); } }

  load() {
    this.state = readJson(path.join(this.dir, STATE_FILE)) || {};
    if (!this.pc) this.pc = pcFromGuid(machineGuid()) || this.state.fallbackPc || (this.state.fallbackPc = crypto.randomBytes(12).toString('hex'));
    // The owner's PC holds the signing key that matches the public key every copy checks.
    const keyFile = path.join(this.dir, KEY_FILE);
    if (fs.existsSync(keyFile)) {
      try {
        const priv = crypto.createPrivateKey(fs.readFileSync(keyFile));
        const pub = crypto.createPublicKey(priv).export({ format: 'der', type: 'spki' });
        if (pub.equals(this.publicKey.export({ format: 'der', type: 'spki' }))) {
          this.hub = new Hub({
            dir: this.dir, privateKey: priv, publicKey: this.publicKey, cutoff: this.cutoff, log: this.log, notify: this.onHubEvent,
            onRequest: r => { this.emit('request', r); this.emit('change'); },
          });
          this.kind = 'hub';
          this.state.seen = this.state.seen || Date.now();
          this.save();
          return this.kind;
        }
        this.log('license: the signing key in the settings folder belongs to a different version');
      } catch (e) { this.log(`license: the signing key can't be read: ${e.message}`); }
    }
    // First start of a version with paid copies: was this copy set up before they existed?
    if (!this.state.seen) {
      this.state.seen = Date.now();
      const since = setupTime(this.dir);
      if (since < this.cutoff) this.state.founder = { pc: this.pc, since, tag: founderTag(this.pc, since) };
    }
    const f = this.state.founder;
    this.founder = !!(f && f.pc === this.pc && f.tag === founderTag(this.pc, f.since));
    const lic = readLicense(this.state.license, this.publicKey);
    this.info = lic && lic.pc === this.pc ? lic : null;
    this.resolve();
    this.save();
    return this.kind;
  }

  resolve() {
    // The owner removed this copy's access: locked until the hub says otherwise.
    if (this.state.revoked) { this.kind = 'none'; return; }
    this.kind = this.info && this.info.kind === 'seller' ? 'seller' : this.founder ? 'founder' : this.info ? 'user' : 'none';
  }

  // What this copy tells the hub about itself (shown only to the owner).
  about() { return { pcName: clip(os.hostname(), 40), os: windowsName(), version: this.version }; }

  // Every so often an activated (or removed) copy checks in with the hub. Only a clear answer
  // changes anything: no answer, or a hub too old to know about check-ins, leaves things as they are.
  async checkIn() {
    if (this.kind === 'hub' || this.checkingIn) return;
    if (this.kind === 'none' && !this.state.revoked) return;
    this.checkingIn = true;
    try {
      const r = await this.call('check', { pc: this.pc, license: this.state.license, ...this.about() });
      if (!r || !r.ok) return;
      if (r.status === 'revoked') {
        if (this.state.revoked) return;
        this.state.revoked = Date.now();
        this.resolve();
        this.save();
        this.emit('change');
        this.emit('revoked');
        return;
      }
      if (r.status !== 'active') return;
      const was = !!this.state.revoked;
      if (was) delete this.state.revoked;
      if (r.license) this.accept(r, true);
      else if (was) { this.resolve(); this.save(); this.emit('change'); }
      if (was && this.kind !== 'none') this.emit('restored');
    } catch { /* offline: the next check tries again */ } finally { this.checkingIn = false; }
  }

  async call(what, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await this.fetch(`${this.hubUrl}/api/license/${what}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal,
      });
      let j = null;
      try { j = JSON.parse(await res.text()); } catch { /* not json */ }
      if (!j || typeof j !== 'object') throw new Error(`the activation server answered ${res.status}`);
      return j;
    } finally { clearTimeout(timer); }
  }

  // Stores a license the hub sent, after checking it.
  accept(r, fromRequest = false) {
    const lic = readLicense(r && r.license, this.publicKey);
    if (!lic || lic.pc !== this.pc) return { ok: false, error: 'The activation server sent something this copy can\'t use. Update the app and try again.' };
    this.state.license = r.license;
    if (r.secret) this.state.secret = r.secret;
    else if (lic.kind === 'user') delete this.state.secret;
    this.info = lic;
    this.resolve();
    if (this.kind === 'seller') { this.sellerStatus = 'ok'; this.sellerError = ''; }
    // Activated with a code while a request was still waiting: withdraw the request.
    const q = this.state.request;
    if (!fromRequest && q && q.status === 'pending') {
      this.call('request-cancel', { id: q.id, secret: q.secret }).catch(() => {});
      delete this.state.request;
    }
    this.save();
    this.emit('change');
    return { ok: true, kind: this.kind };
  }

  // No code: ask the people who sell it to unlock this copy. Only what the person typed, this
  // PC's name and the Windows version are sent; the form shows exactly that before sending.
  async requestAccess({ name, message } = {}) {
    if (this.kind !== 'none') return { ok: false, error: 'This copy is already activated.' };
    const who = clip(name, 40);
    if (!who) return { ok: false, error: 'Type your name first.' };
    let r;
    try { r = await this.call('request', { pc: this.pc, name: who, message: clip(message, 200), pcName: clip(os.hostname(), 40), os: windowsName() }); } catch (e) {
      this.log(`license: request failed: ${e.message}`);
      return { ok: false, error: 'Couldn\'t reach the activation server. Check this PC\'s internet connection and try again in a minute.' };
    }
    if (!r.ok || !r.id) return { ok: false, error: r.error || 'The request wasn\'t sent. Try again.' };
    this.state.request = { id: r.id, secret: r.secret, name: who, at: Date.now(), status: 'pending' };
    this.save();
    this.emit('change');
    return { ok: true };
  }

  // Checked by the app every so often while a request waits; unlocking activates this copy.
  async checkRequest() {
    const q = this.state.request;
    if (!q || q.status !== 'pending' || this.kind !== 'none' || this.checking) return;
    this.checking = true;
    try {
      const r = await this.call('request-status', { id: q.id, secret: q.secret });
      if (r.ok && r.status === 'unlocked' && r.license) {
        const a = this.accept(r, true);
        if (a.ok) { this.state.request = { ...q, status: 'unlocked' }; this.save(); this.emit('unlocked'); }
      } else if ((r.ok && r.status !== 'pending') || r.gone) {
        q.status = r.status === 'declined' ? 'declined' : 'gone';
        this.save();
        this.emit('change');
      }
    } catch { /* offline: the next check tries again */ } finally { this.checking = false; }
  }

  async cancelRequest() {
    const q = this.state.request;
    if (q && q.status === 'pending') { try { await this.call('request-cancel', { id: q.id, secret: q.secret }); } catch { /* it simply stays unanswered */ } }
    delete this.state.request;
    this.save();
    this.emit('change');
    return { ok: true };
  }

  // Sellers: remember who's waiting, so the app can tell them about new requests.
  noteRequests(list) {
    if (!Array.isArray(list)) return;
    this.seenRequests = this.seenRequests || new Set();
    const fresh = list.filter(r => !this.seenRequests.has(r.id));
    for (const r of list) this.seenRequests.add(r.id);
    const before = this.waitingCount;
    this.waitingCount = list.length;
    if (fresh.length) this.emit('requests', fresh);
    if (before !== this.waitingCount) this.emit('change');
  }

  async activate(code) {
    const c = cleanCode(code);
    if (this.kind === 'hub') return { ok: false, error: 'This PC runs the activation server, so it never needs a code.' };
    if (!validCode(c)) return { ok: false, error: 'That doesn\'t look like a code. Codes have 8 letters and numbers, like K7Q2-M9XD.' };
    let r;
    try { r = await this.call('redeem', { code: c, pc: this.pc, ...this.about() }); } catch (e) {
      this.log(`license: activation failed: ${e.message}`);
      return { ok: false, error: 'Couldn\'t reach the activation server. Check this PC\'s internet connection and try again in a minute.' };
    }
    if (!r.ok) { if (r.revoked) this.checkIn(); return { ok: false, error: r.error || 'That code didn\'t work.' }; }
    return this.accept(r);
  }

  // Founders ask the hub for seller access in the background (retried by the app).
  async registerFounder() {
    if (this.kind !== 'founder' || this.registering) return;
    this.registering = true;
    try {
      const r = await this.call('founder', { pc: this.pc, since: this.state.founder.since, secret: this.state.secret, license: this.state.license, ...this.about() });
      if (r.ok && r.license) this.accept(r);
      else { this.sellerStatus = r.blocked ? 'blocked' : 'pending'; this.sellerError = r.error || ''; this.emit('change'); }
    } catch (e) {
      this.sellerStatus = 'offline';
      this.sellerError = '';
      this.emit('change');
    } finally { this.registering = false; }
  }

  // 'info' | 'make' | 'cancel' (codes) and 'unlock' | 'decline' (access requests). The hub
  // answers for itself; sellers ask it over the internet.
  async seller(action, extra = {}) {
    if (this.kind === 'hub') {
      const r = this.hub.act('hub', action, extra);
      if (action === 'unlock' || action === 'decline') this.emit('change');
      return r;
    }
    if (this.kind === 'founder') {
      await this.registerFounder();
      if (this.kind !== 'seller') return { ok: false, status: this.sellerStatus, error: this.sellerStatus === 'offline' ? 'Couldn\'t reach the activation server. Try again in a minute.' : this.sellerError || 'Selling isn\'t turned on for this copy yet.' };
    }
    if (this.kind !== 'seller' || !this.state.secret) return { ok: false, error: 'This copy can\'t sell.' };
    try {
      const r = await this.call('seller', {
        license: this.state.license, secret: this.state.secret, action, count: extra.count, code: extra.code, id: extra.id, reason: extra.reason,
      });
      if (r.blocked) { this.sellerStatus = 'blocked'; this.emit('change'); }
      if (r.revoked) this.checkIn();
      this.noteRequests(r.requests);
      return r;
    } catch (e) {
      return { ok: false, status: 'offline', error: 'Couldn\'t reach the activation server. Try again in a minute.' };
    }
  }

  public() {
    return {
      kind: this.kind, activated: this.activated, canSell: this.canSell, founder: this.founder || !!(this.info && this.info.founder),
      sellerId: (this.info && this.info.sid) || null, sellerStatus: this.kind === 'hub' ? 'ok' : this.sellerStatus,
      activatedAt: (this.info && this.info.at) || null, downloadUrl: DOWNLOAD_URL, keyFile: KEY_FILE,
      revoked: !!this.state.revoked,
      // Access requests: this copy's own (when it isn't activated) and, for sellers, how many wait.
      request: this.state.request ? { name: this.state.request.name, at: this.state.request.at, status: this.state.request.status } : null,
      pcName: clip(os.hostname(), 40), osName: windowsName(),
      waiting: this.kind === 'hub' ? this.hub.waiting() : this.waitingCount || 0,
    };
  }
}

module.exports = {
  License, Hub, signLicense, readLicense, publicKeyFrom, makeCode, cleanCode, validCode, showCode, setupTime,
  PUBLIC_KEY, HUB_URL, FOUNDER_CUTOFF, DOWNLOAD_URL, KEY_FILE, HUB_FILE, STATE_FILE, CODE_CHARS,
};
