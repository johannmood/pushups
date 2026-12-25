// Mitteilungen. The phone registers with a small script in Johann's Google
// account (push/Code.js) and tells it, after every change, the day's count,
// the goal and the streak. The script sends an empty push when a reminder is
// due; the service worker (sw.js) then writes the words from the numbers kept
// here in Cache Storage, so the push carries nothing about the day.
//
// iOS sends web push only to an app opened from the home screen (16.4+).

import * as store from './store.js';

export const EXEC = 'https://script.google.com/macros/s/AKfycbzRxvfw-SDPvUYM0JKUIEjz5GG0y6IZqoTHRDhZkbc7otqJYOKNS08edZGDc60nDCq2/exec';
const VAPID = 'BN6DZhxh6QSdbR5P_TrUVS_oIvLZb3Q_TyyyVMZPYJFRbP2Ru9TBoXSQBiK1sAyvLt7vqybXEM4gnFtzkN_o_Y4';
const KEY = 'pushups.push';       // this phone's registration, never in a backup
const STATE = 'state';            // Cache Storage name the service worker reads

const DEFAULTS = { remindOn: false, remind: '18:00', streakOn: false, streakAt: '21:00' };

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { ...DEFAULTS }; }
}
let me = load();
function save() { localStorage.setItem(KEY, JSON.stringify(me)); }

export function settings() {
  return {
    remindOn: me.remindOn, remind: me.remind, streakOn: me.streakOn, streakAt: me.streakAt,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
  };
}

export function on() { return !!(me.subscribed && (me.remindOn || me.streakOn)); }

// What can this phone do right now? 'ok', 'browser' (open from the home
// screen first), 'denied' (switched off in the iOS settings), 'none'.
export function support() {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) {
    return isIOS() && !standalone() ? 'browser' : 'none';
  }
  if (!('PushManager' in window)) return isIOS() && !standalone() ? 'browser' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function status(now = Date.now()) {
  const one = ex => {
    const st = store.stats(now, ex);
    return { today: st.today, goal: st.goal, streakBefore: st.today >= st.goal ? st.streak - 1 : st.streak };
  };
  const out = { day: store.dayKey(now), ...one('push') };
  // What the next two days look like if nothing more happens. The server does
  // not know the history, so it cannot work out the catching up itself.
  const noon = new Date(now).setHours(12, 0, 0, 0);
  const ahead = days => { const st = store.stats(noon + days * 864e5, 'push'); return { goal: st.goal, streak: st.streak }; };
  out.next = ahead(1);
  out.later = ahead(2);
  if (store.used('crunch')) out.crunch = one('crunch');
  return out;
}

async function post(body) {
  const res = await fetch(EXEC, {
    method: 'POST',
    // text/plain keeps it a simple request: no preflight, which Apps Script cannot answer
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ id: me.id, key: me.key, ...body }),
  });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error || (out.code ? `Push-Dienst antwortet ${out.code}` : 'Fehler'));
  return out;
}

// The service worker's registration, fetched ahead: on iOS the push
// subscription has to be asked for in the same moment as the tap, with no
// waiting in between, or iOS answers "User denied push permission".
let swReg = null;
if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(r => { swReg = r; }, () => {});

// The service worker, or a clear failure instead of waiting forever.
function worker() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, no) => setTimeout(() => no(new Error('Die App ist noch nicht fertig geladen. Einmal schließen und neu öffnen.')), 5000)),
  ]);
}

function b64urlBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}

function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The numbers the service worker words its notification from.
async function keepState() {
  try {
    const c = await caches.open(STATE);
    await c.put('state', new Response(JSON.stringify({ settings: settings(), status: status() })));
  } catch {}
}

// Switch one kind on or off: 'remind' or 'streak'. Must run from a tap, since
// iOS asks for permission only then. Throws with a message to show.
export async function set(kind, value) {
  const was = { ...me };
  if (kind === 'remind') me.remindOn = value; else me.streakOn = value;
  if (!me.remindOn && !me.streakOn) { save(); await keepState(); await unsubscribe(); return; }
  if (!me.subscribed) {
    try { await subscribe(); }
    catch (err) { me = was; save(); throw err; }
  } else {
    save();
    await keepState();
    post({ action: 'settings', settings: settings() }).catch(() => { me.dirty = true; save(); });
  }
}

export async function setTime(kind, hhmm) {
  if (!/^\d{1,2}:\d{2}$/.test(hhmm)) return;
  if (kind === 'remind') me.remind = hhmm; else me.streakAt = hhmm;
  save();
  await keepState();
  if (me.subscribed) post({ action: 'settings', settings: settings() }).catch(() => { me.dirty = true; save(); });
}

// Must be called straight from a tap, before anything is awaited: iOS asks
// for permission inside subscribe() and refuses once the tap is past.
async function subscribe() {
  const s = support();
  if (s === 'browser') throw new Error('Mitteilungen gehen nur in der App vom Home-Bildschirm.');
  if (s === 'denied') throw new Error('Mitteilungen sind für diese App aus. In den iOS-Einstellungen unter Mitteilungen einschalten.');
  if (s !== 'ok') throw new Error('Dieses Gerät kann keine Mitteilungen von Web-Apps.');
  if (!swReg) throw new Error('Die App ist noch nicht fertig geladen. Einmal schließen und neu öffnen.');
  const asking = swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlBytes(VAPID) });
  let sub;
  try {
    sub = await asking;
  } catch (err) {
    if (Notification.permission === 'denied') throw new Error('Mitteilungen sind für diese App aus. In den iOS-Einstellungen unter Mitteilungen einschalten.');
    if (err.name === 'NotAllowedError') throw new Error('Ohne Erlaubnis keine Mitteilungen.');
    throw new Error(`Anmelden ging nicht: ${err.message}`);
  }
  await register(sub);
}

// Tell the script where to reach this phone.
async function register(sub) {
  me.id = me.id || crypto.randomUUID();
  me.key = me.key || randomKey();
  save();
  await keepState();
  const st = status();
  try {
    await post({ action: 'subscribe', sub: { endpoint: sub.endpoint }, settings: settings(), status: st });
  } catch (err) {
    throw new Error(`Das Skript hat nicht geantwortet: ${err.message}`);
  }
  me.subscribed = true;
  me.endpoint = sub.endpoint;
  me.sent = JSON.stringify(st);
  me.dirty = false;
  save();
}

async function unsubscribe() {
  if (!me.subscribed) return;
  me.subscribed = false;
  save();
  try {
    const reg = await worker();
    const sub = await reg.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {}
  post({ action: 'unsubscribe' }).catch(() => {});
}

// A failure, sent to the script so it can be read there: the message, the
// iOS version, this app's state. Nothing about the day.
export function report(msg) {
  const ios = /OS (\d+[._]\d+)/.exec(navigator.userAgent)?.[1] || '-';
  const perm = 'Notification' in window ? Notification.permission : 'none';
  caches.keys().then(k => k.filter(x => /^v\d+$/.test(x)).join(',')).catch(() => '?').then(v => {
    const line = `${msg} | iOS ${ios} | ${standalone() ? 'app' : 'browser'} | perm ${perm} | ${v}`;
    fetch(EXEC, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'log', msg: line }) }).catch(() => {});
  });
}

export async function test() {
  if (!me.subscribed) throw new Error('Erst einschalten.');
  await keepState();
  const out = await post({ action: 'test' }).catch(err => {
    throw new Error(err.message === 'wait' ? 'Kurz warten, dann noch mal.' : `Nicht gesendet: ${err.message}`);
  });
  return out;
}

// After every change to the numbers, and when the app opens: keep the state
// for the service worker, and tell the script if something is new. Quiet on
// failure; the next call tries again.
export async function changed() {
  await keepState();
  if (!me.subscribed) return;
  try {
    // the subscription can change or vanish (iOS settings, reinstall)
    const reg = await worker();
    const sub = await reg.pushManager.getSubscription();
    if (!sub) { me.subscribed = false; save(); return; }
    if (sub.endpoint !== me.endpoint) { await register(sub); return; }
    const st = status();
    const json = JSON.stringify(st);
    if (json === me.sent && !me.dirty) return;
    await post({ action: 'status', status: st, settings: settings() });
    me.sent = json;
    me.dirty = false;
    save();
  } catch {}
}
