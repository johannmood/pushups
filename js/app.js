import { createCounter, DEPTH } from './counter.js';
import * as store from './store.js';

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
}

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

$('export').onclick = async () => {
  const name = `liegestuetze-${store.dayKey(Date.now())}.json`;
  const file = new File([store.exportJSON()], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Liegestütze Sicherung' }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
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
    case 'idle':
      finishSet();
      return;
  }
  $('rejected').textContent = c.rejected ? `${c.rejected} nicht gezählt` : '';
}

function onFrame(t, size, box, clipped = false) {
  if (!session || session.over) return;
  for (const e of session.counter.update(t, size, clipped)) {
    handle(e);
    if (session.over) return;
  }
  const c = session.counter.state;

  if (c.phase === 'search') {
    if (session.restingStatus !== 'search') {
      session.restingStatus = 'search';
      setStatus('Handy flach unter dein Gesicht. Arme strecken, kurz still halten.');
    }
    setRing(0);
  } else if (c.phase === 'calib') {
    if (session.restingStatus !== 'calib') { session.restingStatus = 'calib'; setStatus('Still halten'); }
    setRing(c.calibProgress);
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
    $('readout').textContent = [
      `${c.phase}`,
      `Höhe ${c.d == null ? '-' : c.d.toFixed(2)}`,
      `Gesicht ${size == null ? '-' : size.toFixed(3)}`,
      `oben ${c.ref == null ? '-' : c.ref.toFixed(3)}`,
      `${session.frames.length} fps`,
    ].join('\n');
    drawBox(box);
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
    restingStatus: '',
  };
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
  const { count, rejected } = s.counter.state;
  if (!count && !rejected) {
    session = null;
    renderHome();
    show('home');
    return;
  }
  store.addSet({ start: s.start ?? Date.now(), end: Date.now(), n: count, rejected });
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
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
  navigator.serviceWorker.register('sw.js');
}
navigator.storage?.persist?.().catch(() => {});
