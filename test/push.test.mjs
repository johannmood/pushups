// push/Code.js in a stand-in for Apps Script: registering, reporting, the
// 15-minute tick, and that the VAPID token it signs is valid. The stand-ins
// copy what matters most: Apps Script hands bytes around as signed Java
// bytes (-128..127).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const PRIV = privateKey.export({ format: 'jwk' }).d;
const PUB = publicKey.export({ format: 'der', type: 'spki' }).subarray(-65).toString('base64url');

const toSigned = buf => [...buf].map(b => (b > 127 ? b - 256 : b));
const toBuf = bytes => Buffer.from(bytes.map(b => b & 255));

function appsScript(now) {
  const props = new Map();
  const cache = new Map();
  const sent = [];
  let pushCode = 201;
  const triggers = [];
  const env = {
    BigInt, console: { log() {}, warn() {} },
    Utilities: {
      newBlob: s => ({ getBytes: () => toSigned(Buffer.from(s, 'utf8')) }),
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, bytes) => toSigned(crypto.createHash(alg).update(toBuf(bytes)).digest()),
      computeHmacSha256Signature: (bytes, key) => toSigned(crypto.createHmac('sha256', toBuf(key)).update(toBuf(bytes)).digest()),
      base64EncodeWebSafe: bytes => toBuf(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: s => toSigned(Buffer.from(s, 'base64url')),
      formatDate(date, tz, pattern) {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
          timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
        }).formatToParts(date).map(p => [p.type, p.value]));
        if (pattern === 'yyyy-MM-dd') return `${parts.year}-${parts.month}-${parts.day}`;
        if (pattern === 'H') return String(Number(parts.hour));
        if (pattern === 'm') return String(Number(parts.minute));
        throw new Error('pattern ' + pattern);
      },
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v), deleteProperty: k => props.delete(k),
    }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    UrlFetchApp: { fetch: (url, opts) => { sent.push({ url, opts }); return { getResponseCode: () => pushCode }; } },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: s => ({ setMimeType: () => ({ body: JSON.parse(s) }) }),
    },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: name => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({ getHandlerFunction: () => name }) }) }) }),
    },
    Date: class extends Date {
      constructor(...a) { super(...(a.length ? a : [now.value])); }
      static now() { return now.value; }
    },
  };
  vm.createContext(env);
  const src = ['due.js', 'es256.js', 'Code.js'].map(f => readFileSync(new URL('../push/' + f, import.meta.url), 'utf8')).join('\n');
  vm.runInContext(`var VAPID_PRIVATE = '${PRIV}'; var VAPID_PUBLIC = '${PUB}';\n` + src, env);
  const post = req => env.doPost({ postData: { contents: JSON.stringify(req) } }).body;
  return { env, post, sent, props, setPushCode: c => { pushCode = c; } };
}

// 2026-12-21 at hh:mm in Berlin (UTC+1 in winter)
const berlin = (hh, mm = 0) => Date.UTC(2026, 11, 21, hh - 1, mm);
const dev = { id: 'phone-abcdefghijklmnop', key: 'k'.repeat(40) };
const sub = { endpoint: 'https://web.push.apple.com/QGuQyavXutnMH' };
const settings = { remindOn: true, remind: '18:00', streakOn: true, streakAt: '21:00', tz: 'Europe/Berlin' };

test('register, report, and the tick sends once at the reminder time', () => {
  const now = { value: berlin(12) };
  const s = appsScript(now);
  assert.equal(s.post({ ...dev, action: 'subscribe', sub, settings }).ok, true);
  assert.equal(s.post({ ...dev, action: 'status', status: { day: '2026-12-21', today: 20, goal: 50, streakBefore: 2, next: { goal: 80, streak: 2 }, later: { goal: 100, streak: 0, x: 'y' } } }).ok, true);
  now.value = berlin(17, 45); s.env.tick();
  assert.equal(s.sent.length, 0);
  now.value = berlin(18, 0); s.env.tick();
  assert.equal(s.sent.length, 1);
  now.value = berlin(18, 15); s.env.tick();
  assert.equal(s.sent.length, 1, 'only once');
  now.value = berlin(21, 0); s.env.tick();
  assert.equal(s.sent.length, 2, 'streak warning');
  now.value = berlin(21, 15); s.env.tick();
  assert.equal(s.sent.length, 2);
});

test('the push is empty and carries a valid VAPID token', () => {
  const now = { value: berlin(18) };
  const s = appsScript(now);
  s.post({ ...dev, action: 'subscribe', sub, settings, status: { day: '2026-12-21', today: 0, goal: 50, streakBefore: 0 } });
  s.env.tick();
  const { url, opts } = s.sent[0];
  assert.equal(url, sub.endpoint);
  assert.equal(opts.payload, '');
  assert.equal(opts.headers.TTL, '14400');
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(opts.headers.Authorization);
  assert.ok(m, opts.headers.Authorization);
  assert.equal(m[2], PUB);
  const [h, c, sig] = m[1].split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { typ: 'JWT', alg: 'ES256' });
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.equal(claims.sub, 'https://johannmood.github.io/pushups/');
  assert.ok(claims.exp > now.value / 1000 && claims.exp <= now.value / 1000 + 24 * 3600);
  assert.ok(!/=/.test(m[1]), 'no padding in the token');
  const ok = crypto.verify('sha256', Buffer.from(h + '.' + c), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
  assert.ok(ok, 'signature verifies');
});

test('no reminder when the goal is met', () => {
  const now = { value: berlin(18) };
  const s = appsScript(now);
  s.post({ ...dev, action: 'subscribe', sub, settings, status: { day: '2026-12-21', today: 50, goal: 50, streakBefore: 3 } });
  s.env.tick();
  now.value = berlin(21); s.env.tick();
  assert.equal(s.sent.length, 0);
});

test('push-ups done, crunches open: still a reminder', () => {
  const now = { value: berlin(18) };
  const s = appsScript(now);
  s.post({ ...dev, action: 'subscribe', sub, settings, status: {
    day: '2026-12-21', today: 50, goal: 50, streakBefore: 3, crunch: { today: 10, goal: 40, streakBefore: 0 },
  } });
  s.env.tick();
  assert.equal(s.sent.length, 1);
  now.value = berlin(21); s.env.tick();
  assert.equal(s.sent.length, 1, 'no crunch streak to lose');
});

test('a second phone with the same id but another key is refused', () => {
  const s = appsScript({ value: berlin(12) });
  s.post({ ...dev, action: 'subscribe', sub, settings });
  assert.deepEqual(s.post({ id: dev.id, key: 'x'.repeat(40), action: 'status', status: {} }), { ok: false, error: 'wrong key' });
  assert.deepEqual(s.post({ id: dev.id, key: 'x'.repeat(40), action: 'unsubscribe' }), { ok: false, error: 'wrong key' });
  assert.equal(s.post({ id: 'other-phone-abcdefgh', key: 'y'.repeat(40), action: 'status', status: {} }).error, 'unknown device');
});

test('a gone subscription is dropped', () => {
  const now = { value: berlin(18) };
  const s = appsScript(now);
  s.post({ ...dev, action: 'subscribe', sub, settings, status: { day: '2026-12-21', today: 0, goal: 50, streakBefore: 0 } });
  s.setPushCode(410);
  s.env.tick();
  now.value = berlin(18, 15); s.env.tick();
  assert.equal(s.sent.length, 1, 'not tried again');
  assert.equal(JSON.parse(s.props.get('devices'))[0].sub, undefined);
});

test('test push on request, at most every 20 seconds', () => {
  const now = { value: berlin(12) };
  const s = appsScript(now);
  s.post({ ...dev, action: 'subscribe', sub, settings });
  assert.equal(s.post({ ...dev, action: 'test' }).ok, true);
  assert.equal(s.post({ ...dev, action: 'test' }).error, 'wait');
  now.value += 21000;
  assert.equal(s.post({ ...dev, action: 'test' }).ok, true);
  assert.equal(s.sent.length, 2);
});

test('setup makes one trigger, selftest signs', () => {
  const s = appsScript({ value: berlin(12) });
  s.env.setup(); s.env.setup();
  assert.equal(s.env.ScriptApp.getProjectTriggers().length, 1);
  const out = s.env.doGet({ parameter: { selftest: '1' } }).body;
  assert.equal(out.jwtParts, 3);
  assert.equal(out.trigger, true);
  assert.equal(out.publicKey, PUB);
});

test('only push services are accepted as addresses', () => {
  const s = appsScript({ value: berlin(12) });
  for (const endpoint of ['https://example.com/x', 'http://web.push.apple.com/x', 'https://web.push.apple.com.evil.example/x']) {
    assert.equal(s.post({ ...dev, action: 'subscribe', sub: { endpoint }, settings }).error, 'no subscription', endpoint);
  }
  assert.equal(s.post({ ...dev, action: 'subscribe', sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }, settings }).ok, true);
});

test('a phone can leave an error line, the last 10 are kept', () => {
  const s = appsScript({ value: berlin(12) });
  for (let i = 0; i < 12; i++) assert.equal(s.post({ action: 'log', msg: 'Fehler ' + i + 'x'.repeat(400) }).ok, true);
  const log = s.env.doGet({ parameter: { selftest: '1' } }).body.log;
  assert.equal(log.length, 10);
  assert.ok(log[9].m.startsWith('Fehler 11'));
  assert.equal(log[9].m.length, 300);
});

// ---------- zu zweit ----------

const ann = { id: 'ann-0000-0000-0000', key: 'a'.repeat(48) };
const ben = { id: 'ben-0000-0000-0000', key: 'b'.repeat(48) };
const eve = { id: 'eve-0000-0000-0000', key: 'e'.repeat(48) };
const day = (p, c = 0) => [{ d: '2026-12-21', p, c }];

test('a pair: create, join, see each other, leave', () => {
  const now = { value: berlin(10) };
  const s = appsScript(now);
  const made = s.post({ action: 'duo-create', ...ann, name: 'Ann', days: day(30) });
  assert.equal(made.ok, true);
  assert.match(made.code, /^[A-Z0-9]{8}$/);
  const joined = s.post({ action: 'duo-join', ...ben, code: made.code.toLowerCase(), name: 'Ben <b>', days: day(12, 5) });
  assert.equal(joined.ok, true);
  assert.deepEqual(joined.members.map(m => [m.me, m.name, m.days[0].p]), [[false, 'Ann', 30], [true, 'Ben b', 12]]);
  assert.ok(!JSON.stringify(joined).includes(ann.id), 'no ids of the other');
  const seen = s.post({ action: 'duo-sync', ...ann, code: made.code, name: 'Ann', days: day(45) });
  assert.equal(seen.members.find(m => !m.me).days[0].c, 5);
  assert.equal(seen.members.find(m => m.me).days[0].p, 45);
  assert.equal(s.post({ action: 'duo-leave', ...ben, code: made.code }).ok, true);
  assert.equal(s.post({ action: 'duo-sync', ...ann, code: made.code, days: day(45) }).members.length, 1);
  s.post({ action: 'duo-leave', ...ann, code: made.code });
  assert.equal(s.post({ action: 'duo-sync', ...ann, code: made.code }).error, 'gone');
  assert.equal(s.props.get('duos'), '[]');
});

test('a pair takes no third, no wrong key and no stranger', () => {
  const s = appsScript({ value: berlin(10) });
  const { code } = s.post({ action: 'duo-create', ...ann, name: 'Ann' });
  s.post({ action: 'duo-join', ...ben, code, name: 'Ben' });
  assert.equal(s.post({ action: 'duo-join', ...eve, code, name: 'Eve' }).error, 'taken');
  assert.equal(s.post({ action: 'duo-sync', ...eve, code }).error, 'not a member');
  assert.equal(s.post({ action: 'duo-sync', ...ann, key: 'x'.repeat(48), code }).error, 'wrong key');
  assert.equal(s.post({ action: 'duo-join', ...eve, code: 'AAAAAAAA', name: 'Eve' }).error, 'unknown code');
});

test('at most ten pairs, unused ones make room', () => {
  const now = { value: berlin(10) };
  const s = appsScript(now);
  for (let i = 0; i < 10; i++) assert.equal(s.post({ action: 'duo-create', ...ann, name: 'Ann' }).ok, true);
  assert.equal(s.post({ action: 'duo-create', ...ann, name: 'Ann' }).error, 'full');
  now.value += 91 * 864e5;
  assert.equal(s.post({ action: 'duo-create', ...ann, name: 'Ann' }).ok, true);
  assert.equal(JSON.parse(s.props.get('duos')).length, 1);
});

test('after a short day the streak warning still goes out', () => {
  const now = { value: berlin(21) };
  const s = appsScript(now);
  s.post({ ...dev, action: 'subscribe', sub, settings, status: {
    day: '2026-12-20', today: 30, goal: 50, streakBefore: 4, next: { goal: 70, streak: 4 }, later: { goal: 100, streak: 0 },
  } });
  s.env.tick();
  assert.equal(s.sent.length, 1);
});
