import { createCounter, DEPTH } from './counter.js';
import * as store from './store.js';
import * as notify from './notify.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SIM = params.get('sim'); // ?sim=reps plays a made-up set, for testing

const DEPTH_HINT = {
  locker: 'Gezählt wird ab 55 % der Höhe, die dein Gesicht mit gestreckten Armen hat. Etwa Ellbogen im rechten Winkel.',
  normal: 'Gezählt wird ab 45 % der Höhe mit gestreckten Armen. Etwas tiefer als der rechte Winkel.',
  streng: 'Gezählt wird ab 35 % der Höhe mit gestreckten Armen. Brust fast am Boden.',
};
const WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

// ---------- Home ----------

function renderHome() {
  const st = store.stats();
  const s = store.settings();
  $('date').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('today-n').textContent = st.today;
  const left = st.goal - st.today;
  $('today-goal').textContent = left > 0 ? `von ${st.goal} heute, noch ${left}` : `von ${st.goal} heute, Ziel erreicht`;
  $('today-bar').style.width = `${Math.min(100, (st.today / st.goal) * 100)}%`;
  $('today-bar').parentElement.classList.toggle('reached', st.today >= st.goal);
  $('streak').textContent = st.streak === 1 ? '1 Tag' : `${st.streak} Tage`;
  $('week').textContent = st.week;
  $('best-set').textContent = st.bestSet;
  $('best-day').textContent = st.bestDay;

  const list = $('sets');
  list.replaceChildren();
  if (!st.todaySets.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Noch kein Satz heute.';
    list.append(li);
  }
  for (const set of st.todaySets) {
    const li = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = new Date(set.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const n = document.createElement('b');
    n.textContent = set.n;
    if (set.rejected) {
      const small = document.createElement('small');
      small.textContent = `${set.rejected} nicht gezählt`;
      n.append(small);
    }
    const del = document.createElement('button');
    del.textContent = 'Löschen';
    del.onclick = () => {
      if (confirm(`Satz von ${time.textContent} mit ${set.n} löschen?`)) { store.removeSet(set.start); renderHome(); }
    };
    li.append(time, n, del);
    list.append(li);
  }

  const chart = $('chart');
  chart.replaceChildren();
  const max = Math.max(st.goal, ...st.days.map(d => d.n)) * 1.1;
  st.days.forEach((d, i) => {
    const col = document.createElement('div');
    col.className = 'col' + (d.n >= st.goal ? ' met' : '') + (i === st.days.length - 1 ? ' today' : '');
    col.title = `${d.key}: ${d.n}`;
    const bar = document.createElement('i');
    bar.style.height = `${(d.n / max) * 100}%`;
    const label = document.createElement('span');
    label.textContent = WEEKDAY[new Date(d.time).getDay()];
    col.append(bar, label);
    chart.append(col);
  });
  const line = document.createElement('div');
  line.className = 'goal';
  line.style.bottom = `calc(20px + (100% - 20px) * ${st.goal / max})`;
  chart.append(line);

  $('goal').textContent = s.goal;
  for (const b of $('depth').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.depth === s.depth));
  $('depth-hint').textContent = DEPTH_HINT[s.depth];
  $('debug').setAttribute('aria-pressed', String(s.debug));
  $('trace-row').hidden = !s.debug;
  renderPush();
  notify.changed();
}

// ---------- Mitteilungen ----------

let pushNote = '';

function renderPush() {
  const p = notify.settings();
  const sub = notify.on();
  const support = notify.support();
  $('remind-on').setAttribute('aria-pressed', String(sub && p.remindOn));
  $('streak-on').setAttribute('aria-pressed', String(sub && p.streakOn));
  $('remind-at').value = p.remind;
  $('streak-at').value = p.streakAt;
  $('push-test-row').hidden = !sub;
  let hint = pushNote;
  if (!hint) {
    if (support === 'browser') hint = 'Geht nur in der App vom Home-Bildschirm. In Safari: Teilen, dann "Zum Home-Bildschirm".';
    else if (support === 'denied') hint = 'Mitteilungen sind für diese App aus. Einschalten in den iOS-Einstellungen unter Mitteilungen.';
    else if (support === 'none') hint = 'Dieses Gerät kann keine Mitteilungen von Web-Apps.';
    else if (!sub) hint = 'Kommt nur, wenn das Tagesziel zur Uhrzeit noch offen ist. Die Serie-Warnung nur, wenn es eine Serie gibt.';
    else hint = 'Kommt höchstens einmal am Tag je Art, bis zu 15 Minuten nach der Uhrzeit.';
  }
  $('push-hint').textContent = hint;
}

async function pushToggle(kind, btn) {
  const value = btn.getAttribute('aria-pressed') !== 'true';
  btn.disabled = true;
  pushNote = value ? 'Wird eingeschaltet' : '';
  renderPush();
  try {
    await notify.set(kind, value);
    pushNote = '';
  } catch (err) {
    pushNote = err.message;
    notify.report(`${kind}: ${err.message}`);
  }
  btn.disabled = false;
  renderPush();
}

$('remind-on').onclick = e => pushToggle('remind', e.currentTarget);
$('streak-on').onclick = e => pushToggle('streak', e.currentTarget);
$('remind-at').onchange = e => notify.setTime('remind', e.target.value);
$('streak-at').onchange = e => notify.setTime('streak', e.target.value);
$('push-test').onclick = async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    await notify.test();
    pushNote = 'Gesendet. Kommt in ein paar Sekunden, auch wenn die App offen ist.';
  } catch (err) {
    pushNote = err.message;
    notify.report(`test: ${err.message}`);
  }
  btn.disabled = false;
  renderPush();
  setTimeout(() => { pushNote = ''; renderPush(); }, 8000);
};

for (const b of document.querySelectorAll('[data-goal]')) {
  b.onclick = () => {
    const g = Math.max(10, Math.min(1000, store.settings().goal + Number(b.dataset.goal)));
    store.setSetting('goal', g);
    renderHome();
  };
}
for (const b of $('depth').querySelectorAll('button')) {
  b.onclick = () => { store.setSetting('depth', b.dataset.depth); renderHome(); };
}
$('debug').onclick = () => { store.setSetting('debug', !store.settings().debug); renderHome(); };

async function shareFile(text, name, title) {
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

$('trace').onclick = () => {
  const t = localStorage.getItem(TRACE_KEY);
  if (!t) { alert('Noch kein Satz aufgezeichnet.'); return; }
  const when = new Date(JSON.parse(t).start);
  const pad = n => String(n).padStart(2, '0');
  shareFile(t, `messprotokoll-${store.dayKey(when)}-${pad(when.getHours())}${pad(when.getMinutes())}.json`, 'Messprotokoll');
};

$('export').onclick = () => shareFile(store.exportJSON(), `liegestuetze-${store.dayKey(Date.now())}.json`, 'Liegestütze Sicherung');
$('import').onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const added = store.importJSON(await f.text());
    alert(added === 1 ? '1 Satz eingespielt.' : `${added} Sätze eingespielt.`);
    renderHome();
  } catch (err) {
    alert(`Nicht eingespielt: ${err.message}`);
  }
  e.target.value = '';
};

// ---------- Screens ----------

function show(id) {
  for (const s of ['home', 'train', 'done']) $(s).hidden = s !== id;
  window.scrollTo(0, 0);
}

let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}
function letSleep() {
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
}

// ---------- A set ----------

let session = null;
let trackerModule = null;
const tracker = () => (trackerModule ??= import('./tracker.js'));

function setStatus(text, flash = false) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('flash', flash);
}

function flash(text) {
  setStatus(text, true);
  clearTimeout(session.flashTimer);
  session.flashTimer = setTimeout(() => { if (session && !session.over) setStatus(session.restingStatus); }, 1600);
}

function setRing(fraction, deep) {
  $('ring').style.strokeDasharray = `${Math.max(0, Math.min(1, fraction)) * 100} 100`;
  $('ring').closest('.ring').classList.toggle('deep', !!deep);
}

function handle(e) {
  const c = session.counter.state;
  switch (e.type) {
    case 'calibrated':
      session.start ??= Date.now();
      session.restingStatus = 'Runter, bis der Ring voll ist';
      setStatus(session.restingStatus);
      break;
    case 'deep':
      session.restingStatus = 'Tief genug, jetzt ganz hoch';
      setStatus(session.restingStatus);
      break;
    case 'rep': {
      const el = $('count');
      el.textContent = e.count;
      el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
      session.restingStatus = 'Runter, bis der Ring voll ist';
      setStatus(session.restingStatus);
      break;
    }
    case 'shallow':
      flash('Zu flach, nicht gezählt');
      break;
    case 'notTop':
      flash('Nicht ganz hoch, nicht gezählt');
      break;
    case 'topUnseen':
      flash('Oben nicht gesehen, nicht gezählt');
      break;
    case 'idle':
      finishSet();
      return;
  }
  $('rejected').textContent = c.rejected ? `${c.rejected} nicht gezählt` : '';
}

// ---------- Light ----------
// In a dim room the face under you is dark: the phone then lights it, like a
// selfie flash, by turning the set screen white. Once on, it stays on for the
// set (switching back and forth would make the camera chase its exposure).

const LIGHT = {
  luma: 70,      // face darker than this (0 to 255, before brightening)
  score: 0.6,    // or the detector this unsure, on average
  misses: 0.3,   // or the face missing in this share of the last second's frames
  searchMs: 2000, // or no face at all this long in a dim picture
};
let litUntil = 0; // a set started soon after a lit one starts lit

function setLit(on, why) {
  if (!session || session.light.on === on) return;
  session.light.on = on;
  session.light.why = why;
  $('train').classList.toggle('lit', on);
  if (on) {
    litUntil = Date.now() + 15 * 60 * 1000;
    if (session.counter.state.phase !== 'search') flash('Wenig Licht, der Bildschirm leuchtet dich an');
  }
}

// How often the face came and went within the last second.
function flicker(frames) {
  let n = 0;
  for (let i = 1; i < frames.length; i++) if (frames[i].hit !== frames[i - 1].hit) n++;
  return n;
}

function watchLight(t, f, c) {
  const L = session.light;
  L.t0 ??= t;
  // A face missing right above the phone (too close to see) is no sign of
  // poor light, so those frames are left out.
  if (f.size != null || !(c.d != null && c.d <= 0.6)) L.frames.push({ t, hit: f.size != null });
  while (L.frames.length && t - L.frames[0].t > 1000) L.frames.shift();
  L.lumaAll = L.lumaAll == null ? f.luma : L.lumaAll + 0.1 * (f.luma - L.lumaAll);
  if (f.size != null) {
    L.seen++;
    L.luma = L.luma == null ? f.luma : L.luma + 0.15 * (f.luma - L.luma);
    L.score = L.score == null ? f.score : L.score + 0.15 * (f.score - L.score);
  }
  if (L.on) return;
  // Missing now and then means poor light; gone for good means standing up,
  // which is no reason for the light: so the face has to come and go.
  const missRate = L.frames.length ? L.frames.filter(x => !x.hit).length / L.frames.length : 0;
  if (L.seen >= 10 && L.luma < LIGHT.luma) setLit(true, 'dunkel');
  else if (L.seen >= 10 && L.score < LIGHT.score) setLit(true, 'unsicher');
  else if (L.seen >= 10 && L.frames.length >= 10 && missRate > LIGHT.misses && flicker(L.frames) >= 4) setLit(true, 'Aussetzer');
  else if (!L.seen && t - L.t0 > LIGHT.searchMs && L.lumaAll < LIGHT.luma * 1.4) setLit(true, 'kein Gesicht');
}

// ---------- Recording ----------
// The numbers of the last set (never a picture), for tuning: settings can
// share them as a file when "Messwerte zeigen" is on.

const TRACE_KEY = 'pushups.trace';
const TRACE_MAX = 30 * 60 * 4; // four minutes at 30 frames a second

function record(t, f, c) {
  const tr = session.trace;
  if (tr.length >= TRACE_MAX) return;
  session.t0 ??= t;
  const r = (x, k) => (x == null ? null : Math.round(x * k) / k);
  tr.push([Math.round(t - session.t0), r(f.size, 1e4), r(f.score, 100), r(c.d, 1e3), c.phase[0], Math.round(f.luma || 0), session.light.on ? 1 : 0, f.clipped ? 1 : 0]);
}

function saveTrace(s) {
  try {
    const c = s.counter.state;
    localStorage.setItem(TRACE_KEY, JSON.stringify({
      app: 'pushups', kind: 'trace', start: s.start ?? Date.now(), depth: store.settings().depth,
      count: c.count, rejected: c.rejected, ref: c.ref, light: s.light.why || null,
      columns: ['ms', 'size', 'score', 'd', 'phase', 'luma', 'lit', 'clipped'],
      frames: s.trace,
    }));
  } catch {}
}

function onFrame(t, f) {
  if (!session || session.over) return;
  watchLight(t, f, session.counter.state);
  for (const e of session.counter.update(t, f.size, f.clipped)) {
    handle(e);
    if (session.over) return;
  }
  const c = session.counter.state;
  record(t, f, c);

  // Before the count starts, the status follows the phase. (Kept apart from
  // the text itself, which a short hint may cover for a moment.)
  if (c.phase === 'search' || c.phase === 'calib') {
    if (session.shown !== c.phase) {
      session.shown = c.phase;
      session.restingStatus = c.phase === 'search'
        ? 'Handy flach unter dein Gesicht. Arme strecken, kurz still halten.'
        : 'Still halten';
      setStatus(session.restingStatus);
    }
    setRing(c.phase === 'calib' ? c.calibProgress : 0);
  } else if (c.phase === 'rest') {
    setStatus('Wieder ganz hoch, dann weiter');
    setRing(0);
  } else {
    const fill = (1 - c.d) / (1 - c.deep);
    setRing(c.phase === 'bottom' ? 1 : fill, c.phase === 'bottom');
  }

  // frames per second, for the debug readout
  session.frames.push(t);
  while (session.frames.length && t - session.frames[0] > 1000) session.frames.shift();

  if (session.debug) {
    const L = session.light;
    $('readout').textContent = [
      `${c.phase}`,
      `Höhe ${c.d == null ? '-' : c.d.toFixed(2)}`,
      `Gesicht ${f.size == null ? '-' : f.size.toFixed(3)}`,
      `sicher ${f.size == null ? '-' : f.score.toFixed(2)}`,
      `oben ${c.ref == null ? '-' : c.ref.toFixed(3)}`,
      `hell ${Math.round(f.luma || 0)}${L.on ? ' Licht' : ''}`,
      `${session.frames.length} fps`,
    ].join('\n');
    drawBox(f.box);
  }
}

function drawBox(box) {
  const v = $('video'), cv = $('overlay');
  if (!v.videoWidth) return;
  if (cv.width !== v.videoWidth) { cv.width = v.videoWidth; cv.height = v.videoHeight; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  if (!box) return;
  g.strokeStyle = '#ff5a1f';
  g.lineWidth = Math.max(2, cv.width / 120);
  g.strokeRect(box.originX, box.originY, box.width, box.height);
}

async function startSet() {
  const s = store.settings();
  session = {
    counter: createCounter({ deep: DEPTH[s.depth] }),
    start: null,
    stop: null,
    over: false,
    debug: s.debug,
    frames: [],
    trace: [],
    t0: null,
    light: { on: false, why: null, frames: [], seen: 0, luma: null, score: null, lumaAll: null, t0: null },
    restingStatus: '',
    shown: null,
  };
  $('train').classList.remove('lit');
  if (Date.now() < litUntil) setLit(true, 'vorher dunkel');
  $('count').textContent = '0';
  $('rejected').textContent = '';
  $('readout').hidden = !s.debug;
  $('readout').textContent = '';
  setRing(0);
  setStatus('Kamera startet');
  show('train');
  keepAwake();

  const mine = session;
  try {
    if (SIM) {
      const { simulate } = await import('./sim.js');
      mine.stop = simulate(SIM, onFrame);
      return;
    }
    const t = await tracker();
    const video = $('video');
    const [detector] = await Promise.all([t.loadDetector(), t.startCamera(video)]);
    if (mine.over) { t.stopCamera(video); return; }
    const stopTrack = t.track(video, detector, onFrame);
    mine.stop = () => { stopTrack(); t.stopCamera(video); };
  } catch (err) {
    console.error(err);
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    setStatus(denied
      ? 'Kein Kamerazugriff. In den Einstellungen erlauben und neu starten.'
      : `Kamera geht nicht: ${err.message || err}`, true);
  }
}

function finishSet() {
  if (!session || session.over) return;
  const s = session;
  s.over = true;
  clearTimeout(s.flashTimer);
  s.stop?.();
  letSleep();
  if (s.trace.length) saveTrace(s);
  const { count, rejected } = s.counter.state;
  if (!count && !rejected) {
    session = null;
    renderHome();
    show('home');
    return;
  }
  store.addSet({ start: s.start ?? Date.now(), end: Date.now(), n: count, rejected });
  notify.changed();
  const st = store.stats();
  $('done-n').textContent = count;
  $('done-sub').textContent = (count === 1 ? 'Liegestütz' : 'Liegestütze') + (rejected ? `, ${rejected} nicht gezählt` : '');
  const left = st.goal - st.today;
  $('done-today').textContent = left > 0
    ? `Heute ${st.today} von ${st.goal}, noch ${left}`
    : `Heute ${st.today} von ${st.goal}, Ziel erreicht`;
  session = null;
  show('done');
}

$('start').onclick = startSet;
$('again').onclick = startSet;
$('finish').onclick = finishSet;
$('close').onclick = () => { renderHome(); show('home'); };

// Locking the phone or leaving the app ends the set with what was counted.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) finishSet();
  else if (!$('home').hidden) renderHome();
});

renderHome();

// Warm up the face detector in the background so the first set starts fast.
if (!SIM) setTimeout(() => tracker().then(t => t.loadDetector()).catch(() => {}), 1500);

// Offline cache, only on the real address (on localhost it would hide edits).
// It looks for a new version each time the app comes to the front (iOS keeps
// home screen apps alive for days), and switches to it at once on the
// overview; never during a set.
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadWorker && !reloading && !session && !$('home').hidden) { reloading = true; location.reload(); }
  });
}
// Which version is running, at the bottom of the overview.
caches?.keys?.().then(keys => {
  const v = keys.filter(k => /^v\d+$/.test(k)).sort((a, b) => b.slice(1) - a.slice(1))[0];
  if (v) $('version').textContent = ` Fassung ${v.slice(1)}.`;
}).catch(() => {});
navigator.storage?.persist?.().catch(() => {});
