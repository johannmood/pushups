// Zu zweit: two people see each other's push-ups and crunches of the last
// seven days. Both phones report their daily totals to the app's script
// (push/Code.js) under a shared code and get the other's back. Only a name
// and daily totals go there: no single sets, no photos.

import { EXEC } from './notify.js';
import * as store from './store.js';

const KEY = 'pushups.duo'; // this phone's seat, never in a backup
const FRESH_MS = 20000;    // nothing new to tell: don't ask again this soon

const WORDS = {
  'unknown code': 'Diesen Code gibt es nicht. Vertippt?',
  taken: 'Zu diesem Code gehören schon zwei.',
  full: 'Der Server hat keinen Platz für weitere Paare.',
  busy: 'Gerade viel los, gleich noch einmal.',
};

let data = load(); // { code, id, key, name, members } or null
let lastSent = '', lastAt = 0, running = null;
const listeners = new Set();

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    return d?.code && d.id && d.key ? d : null;
  } catch { return null; }
}
function keep(d) {
  data = d;
  if (d) localStorage.setItem(KEY, JSON.stringify(d));
  else localStorage.removeItem(KEY);
  for (const fn of listeners) fn();
}

export const get = () => data;
export const onChange = fn => listeners.add(fn);

function seat() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return { id: crypto.randomUUID(), key: [...bytes].map(b => b.toString(16).padStart(2, '0')).join('') };
}

async function call(body) {
  let out;
  try {
    const res = await fetch(EXEC, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
    });
    out = await res.json();
  } catch {
    throw new Error('Keine Verbindung. Später noch einmal.');
  }
  if (!out.ok) throw Object.assign(new Error(WORDS[out.error] || `Hat nicht geklappt: ${out.error}`), { code: out.error });
  return out;
}

export async function create(name) {
  const me = seat();
  const out = await call({ action: 'duo-create', ...me, name, days: store.lastDays() });
  keep({ ...me, name, code: out.code, members: out.members });
}

export async function join(name, code) {
  const clean = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 8) throw new Error('Der Code hat 8 Zeichen.');
  const me = seat();
  const out = await call({ action: 'duo-join', ...me, code: clean, name, days: store.lastDays() });
  keep({ ...me, name, code: clean, members: out.members });
}

// Tells the own numbers and fetches the other's. Quiet when offline: the last
// numbers stay, with their time.
export function sync() {
  if (!data) return Promise.resolve();
  if (running) return running.then(sync);
  const { id, key, code, name } = data;
  const days = store.lastDays();
  const sending = JSON.stringify(days);
  if (sending === lastSent && Date.now() - lastAt < FRESH_MS) return Promise.resolve();
  lastSent = sending;
  lastAt = Date.now();
  running = call({ action: 'duo-sync', id, key, code, name, days })
    .then(out => { if (data?.code === code) keep({ ...data, members: out.members }); })
    .catch(err => {
      if (data?.code === code && (err.code === 'gone' || err.code === 'not a member')) keep(null);
    })
    .finally(() => { running = null; });
  return running;
}

export async function leave() {
  const { id, key, code } = data;
  try { await call({ action: 'duo-leave', id, key, code }); }
  catch (err) { if (err.code !== 'gone' && err.code !== 'not a member') throw err; }
  keep(null);
}
