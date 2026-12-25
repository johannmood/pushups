// Liegestütze, Mitteilungen. A web app in Johann's Google account: the phone
// registers here for push and reports its count after every set; every 15
// minutes `tick` looks whether a reminder is due and sends an empty push.
// The phone writes the words itself (sw.js), so nothing about the day leaves
// this script except "now".
//
// Files: due.js (when, shared with the phone), es256.js (the signature web
// push needs), secret.js (the VAPID key pair, never in git).
//
// Set up once, in the editor: open this file (Code), pick `setup` in the
// function list next to "Debuggen", click "Ausführen", allow what Google asks.
// A phone that should no longer get anything: run `forgetDevices`.

var APP_URL = 'https://johannmood.github.io/pushups/';
var MAX_DEVICES = 6;
var MAX_DUOS = 10;
var DUO_IDLE_MS = 90 * 24 * 3600 * 1000; // a pair nobody has used this long makes room
var CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
var TEST_GAP_MS = 20 * 1000;
// Only real push services: this script posts to the address it is given.
var PUSH_HOSTS = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

function doGet(e) {
  var out = { ok: true, app: 'pushups-push', publicKey: VAPID_PUBLIC };
  if (e && e.parameter && e.parameter.selftest) {
    var t = Date.now();
    var jwt = makeJwt('https://web.push.apple.com');
    out.signMs = Date.now() - t;
    out.jwtParts = jwt.split('.').length;
    out.devices = loadDevices().length;
    out.trigger = ScriptApp.getProjectTriggers().some(function (tr) { return tr.getHandlerFunction() === 'tick'; });
    out.log = loadLog();
  }
  return json(out);
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json({ ok: false, error: 'bad json' }); }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ ok: false, error: 'busy' });
  try {
    return json(handle(req));
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function handle(req) {
  // What went wrong on a phone, so it can be seen here. Text only, last 10.
  if (req.action === 'log') {
    var log = loadLog();
    log.push({ t: new Date().toISOString(), m: String(req.msg || '').slice(0, 300) });
    PropertiesService.getScriptProperties().setProperty('log', JSON.stringify(log.slice(-10)));
    return { ok: true };
  }
  if (/^duo-/.test(req.action)) return handleDuo(req);
  var devices = loadDevices();
  var id = String(req.id || '');
  var key = String(req.key || '');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(id) || key.length < 32) return { ok: false, error: 'no device' };
  var hash = sha256Hex(key);
  var dev = null;
  for (var i = 0; i < devices.length; i++) if (devices[i].id === id) dev = devices[i];
  if (dev && dev.hash !== hash) return { ok: false, error: 'wrong key' };

  if (req.action === 'subscribe') {
    if (!req.sub || !PUSH_HOSTS.test(req.sub.endpoint || '')) return { ok: false, error: 'no subscription' };
    if (!dev) {
      if (devices.length >= MAX_DEVICES) return { ok: false, error: 'full' };
      dev = { id: id, hash: hash, created: Date.now() };
      devices.push(dev);
    }
    dev.sub = { endpoint: req.sub.endpoint };
    if (req.settings) dev.settings = cleanSettings(req.settings);
    if (req.status) dev.status = cleanStatus(req.status);
    saveDevices(devices);
    return { ok: true };
  }
  if (!dev) return { ok: false, error: 'unknown device' };

  if (req.action === 'status') {
    dev.status = cleanStatus(req.status);
    if (req.settings) dev.settings = cleanSettings(req.settings);
    saveDevices(devices);
    return { ok: true };
  }
  if (req.action === 'settings') {
    dev.settings = cleanSettings(req.settings);
    saveDevices(devices);
    return { ok: true };
  }
  if (req.action === 'unsubscribe') {
    saveDevices(devices.filter(function (d) { return d.id !== id; }));
    return { ok: true };
  }
  if (req.action === 'test') {
    if (dev.lastTest && Date.now() - dev.lastTest < TEST_GAP_MS) return { ok: false, error: 'wait' };
    dev.lastTest = Date.now();
    var code = sendPush(dev);
    if (code === 404 || code === 410) delete dev.sub;
    saveDevices(devices);
    return { ok: code >= 200 && code < 300, code: code };
  }
  return { ok: false, error: 'unknown action' };
}

// Every 15 minutes.
function tick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var devices = loadDevices();
    var changed = false;
    var now = new Date();
    devices.forEach(function (dev) {
      if (!dev.sub || !dev.settings) return;
      var tz = dev.settings.tz || 'Europe/Berlin';
      var clock = {
        day: Utilities.formatDate(now, tz, 'yyyy-MM-dd'),
        yesterday: Utilities.formatDate(new Date(now.getTime() - 864e5), tz, 'yyyy-MM-dd'),
        minutes: Number(Utilities.formatDate(now, tz, 'H')) * 60 + Number(Utilities.formatDate(now, tz, 'm')),
      };
      var due = pushupDue(dev.settings, dev.status, dev.sent, clock);
      if (!due.length) return;
      var code = sendPush(dev);
      if (code === 404 || code === 410) { delete dev.sub; changed = true; return; }
      if (code >= 200 && code < 300) {
        var kinds = dev.sent && dev.sent.day === clock.day ? dev.sent.kinds : [];
        // a streak warning also covers the day's reminder
        if (due.indexOf('streak') >= 0 && kinds.indexOf('remind') < 0) kinds.push('remind');
        dev.sent = { day: clock.day, kinds: kinds.concat(due) };
        changed = true;
      } else {
        console.warn('push failed', code);
      }
    });
    if (changed) saveDevices(devices);
  } finally {
    lock.releaseLock();
  }
}

// ---------- zu zweit ----------
// A pair is two seats under one code: { members: [{ id, hash, name, updated,
// days: [{ d, p, c }] }] }. A phone proves its seat with its key.

function handleDuo(req) {
  var id = String(req.id || '');
  var key = String(req.key || '');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(id) || key.length < 32) return { ok: false, error: 'no device' };
  var hash = sha256Hex(key);

  if (req.action === 'duo-create') {
    var codes = pruneDuos();
    if (codes.length >= MAX_DUOS) return { ok: false, error: 'full' };
    var code = newCode(key);
    var duo = { created: Date.now(), members: [seatOf(req, id, hash)] };
    saveDuo(code, duo);
    saveCodes(codes.concat(code));
    return { ok: true, code: code, members: publicMembers(duo, id) };
  }

  var code = String(req.code || '').toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) return { ok: false, error: 'unknown code' };
  var duo = loadDuo(code);
  if (!duo) return { ok: false, error: req.action === 'duo-join' ? 'unknown code' : 'gone' };
  var at = -1;
  for (var i = 0; i < duo.members.length; i++) if (duo.members[i].id === id) at = i;
  if (at >= 0 && duo.members[at].hash !== hash) return { ok: false, error: 'wrong key' };

  if (req.action === 'duo-join') {
    if (at < 0 && duo.members.length >= 2) return { ok: false, error: 'taken' };
    if (at < 0) duo.members.push(seatOf(req, id, hash));
    saveDuo(code, duo);
    return { ok: true, members: publicMembers(duo, id) };
  }
  if (at < 0) return { ok: false, error: 'not a member' };
  if (req.action === 'duo-sync') {
    duo.members[at] = seatOf(req, id, hash);
    saveDuo(code, duo);
    return { ok: true, members: publicMembers(duo, id) };
  }
  if (req.action === 'duo-leave') {
    duo.members.splice(at, 1);
    if (duo.members.length) saveDuo(code, duo);
    else dropDuo(code);
    return { ok: true };
  }
  return { ok: false, error: 'unknown action' };
}

function seatOf(req, id, hash) {
  var name = String(req.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) || 'Ohne Namen';
  var n = function (v) { v = Math.floor(Number(v)); return v > 0 ? Math.min(v, 100000) : 0; };
  var days = (Array.isArray(req.days) ? req.days.slice(0, 8) : [])
    .filter(function (x) { return x && /^\d{4}-\d{2}-\d{2}$/.test(x.d); })
    .map(function (x) { return { d: x.d, p: n(x.p), c: n(x.c) }; });
  return { id: id, hash: hash, name: name, updated: Date.now(), days: days };
}

// What a phone gets to see: names and totals, no ids and no keys.
function publicMembers(duo, me) {
  return duo.members.map(function (m) { return { me: m.id === me, name: m.name, updated: m.updated, days: m.days }; });
}

function newCode(key) {
  var hex = sha256Hex(key + ':' + Date.now() + ':' + Math.random());
  var out = '';
  for (var i = 0; i < 8; i++) out += CODE_LETTERS.charAt(parseInt(hex.substr(i * 4, 4), 16) % CODE_LETTERS.length);
  return out;
}

function loadCodes() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('duos') || '[]'); } catch (err) { return []; }
}
function saveCodes(codes) { PropertiesService.getScriptProperties().setProperty('duos', JSON.stringify(codes)); }
function loadDuo(code) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('duo_' + code) || 'null'); } catch (err) { return null; }
}
function saveDuo(code, duo) { PropertiesService.getScriptProperties().setProperty('duo_' + code, JSON.stringify(duo)); }
function dropDuo(code) {
  PropertiesService.getScriptProperties().deleteProperty('duo_' + code);
  saveCodes(loadCodes().filter(function (c) { return c !== code; }));
}

// Forgets pairs nobody has used for a long time; returns the codes in use.
function pruneDuos() {
  loadCodes().forEach(function (code) {
    var duo = loadDuo(code);
    var used = duo && duo.members.some(function (m) { return Date.now() - m.updated < DUO_IDLE_MS; });
    if (!used) dropDuo(code);
  });
  return loadCodes();
}

// ---------- web push ----------

function sendPush(dev) {
  var origin = /^https:\/\/[^\/]+/.exec(dev.sub.endpoint)[0];
  var res = UrlFetchApp.fetch(dev.sub.endpoint, {
    method: 'post',
    payload: '',
    headers: {
      TTL: '14400',
      Urgency: 'normal',
      Topic: 'pushups',
      Authorization: 'vapid t=' + makeJwt(origin) + ', k=' + VAPID_PUBLIC,
    },
    muteHttpExceptions: true,
    followRedirects: false,
  });
  return res.getResponseCode();
}

// The VAPID token for one push service, signed with our key, kept for 6 hours.
function makeJwt(aud) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('jwt:' + aud);
  if (hit) return hit;
  var head = b64url(utf8('{"typ":"JWT","alg":"ES256"}'));
  var claims = b64url(utf8(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP_URL })));
  var input = head + '.' + claims;
  var sig = P256.sign(utf8(input), unb64url(VAPID_PRIVATE), sha256, hmacSha256);
  var jwt = input + '.' + b64url(sig);
  cache.put('jwt:' + aud, jwt, 6 * 3600);
  return jwt;
}

// ---------- storage ----------

function loadDevices() {
  var raw = PropertiesService.getScriptProperties().getProperty('devices');
  try { return raw ? JSON.parse(raw) : []; } catch (err) { return []; }
}

function loadLog() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('log') || '[]'); } catch (err) { return []; }
}

function saveDevices(devices) {
  PropertiesService.getScriptProperties().setProperty('devices', JSON.stringify(devices));
}

function cleanSettings(s) {
  var t = function (v, d) { return /^\d{1,2}:\d{2}$/.test(v || '') ? v : d; };
  return {
    remindOn: !!s.remindOn, remind: t(s.remind, '18:00'),
    streakOn: !!s.streakOn, streakAt: t(s.streakAt, '21:00'),
    tz: /^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/.test(s.tz || '') ? s.tz : 'Europe/Berlin',
  };
}

function cleanStatus(s) {
  s = s || {};
  var n = function (v, max) { v = Math.floor(Number(v) || 0); return Math.max(0, Math.min(max, v)); };
  var out = {
    day: /^\d{4}-\d{2}-\d{2}$/.test(s.day || '') ? s.day : '',
    today: n(s.today, 100000), goal: Math.max(1, n(s.goal, 100000)), streakBefore: n(s.streakBefore, 100000),
  };
  ['next', 'later'].forEach(function (k) {
    if (s[k] && typeof s[k] === 'object') {
      out[k] = { goal: Math.max(1, n(s[k].goal, 100000)), streak: n(s[k].streak, 100000) };
    }
  });
  if (s.crunch && typeof s.crunch === 'object') {
    out.crunch = {
      today: n(s.crunch.today, 100000), goal: Math.max(1, n(s.crunch.goal, 100000)),
      streakBefore: n(s.crunch.streakBefore, 100000),
    };
  }
  return out;
}

// ---------- once, by hand ----------

function setup() {
  var has = ScriptApp.getProjectTriggers().some(function (tr) { return tr.getHandlerFunction() === 'tick'; });
  if (!has) ScriptApp.newTrigger('tick').timeBased().everyMinutes(15).create();
  var t = Date.now();
  makeJwt('https://web.push.apple.com');
  console.log('ready: trigger every 15 minutes, signing took ' + (Date.now() - t) + ' ms, devices: ' + loadDevices().length);
}

function forgetDevices() {
  PropertiesService.getScriptProperties().deleteProperty('devices');
  console.log('all devices forgotten');
}

// ---------- bytes ----------

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function unsigned(bytes) { return bytes.map(function (b) { return b & 255; }); }
function signed(bytes) { return bytes.map(function (b) { return b > 127 ? b - 256 : b; }); }
function utf8(s) { return unsigned(Utilities.newBlob(s).getBytes()); }
function sha256(bytes) {
  return unsigned(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signed(bytes)));
}
function hmacSha256(key, bytes) {
  return unsigned(Utilities.computeHmacSha256Signature(signed(bytes), signed(key)));
}
function sha256Hex(s) {
  return sha256(utf8(s)).map(function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
}
function b64url(bytes) { return Utilities.base64EncodeWebSafe(signed(bytes)).replace(/=+$/, ''); }
function unb64url(s) {
  while (s.length % 4) s += '=';
  return unsigned(Utilities.base64DecodeWebSafe(s));
}
