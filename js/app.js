import { createCounter, DEPTH } from './counter.js';
import { createAbsCounter, askMotion, watchMotion } from './abs.js';
import * as store from './store.js';
import * as notify from './notify.js';
import * as plan from './plan.js';
import * as photos from './photos.js';
import * as camera from './camera.js';
import * as duo from './duo.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SIM = params.get('sim'); // ?sim=reps plays a made-up set, for testing
const REST_OVERRIDE = params.has('rest') ? Number(params.get('rest')) : null; // ?rest=3, for testing
// A set of a training goes on past its target; this long without a new
// movement and the rest begins.
const EXTRA_MS = 5000;

const DEPTH_HINT = {
  locker: 'Gezählt wird ab 55 % der Höhe, die dein Gesicht mit gestreckten Armen hat. Etwa Ellbogen im rechten Winkel.',
  normal: 'Gezählt wird ab 45 % der Höhe mit gestreckten Armen. Etwas tiefer als der rechte Winkel.',
  streng: 'Gezählt wird ab 35 % der Höhe mit gestreckten Armen. Brust fast am Boden.',
};
const ABS_HINT = {
  locker: 'Eine kleine Bewegung reicht.',
  normal: 'Schultern klar vom Boden, beim V-Up die Arme deutlich hoch.',
  streng: 'Nur volle Wiederholungen, weit hoch.',
};
// The ab exercises, counted by the motion sensor (js/abs.js).
const ABS_EX = {
  crunch: {
    one: 'Crunch', many: 'Crunches', go: 'Hoch, bis der Ring voll ist',
    place: 'Leg dich hin, Handy flach auf die Brust, und halt still, bis es piept.',
  },
  bike: {
    one: 'Bicycle Crunch', many: 'Bicycle Crunches', go: 'Rechts und links im Wechsel',
    place: 'Leg dich hin, Handy flach auf die Brust, und halt still, bis es piept.',
  },
  vup: {
    one: 'V-Up', many: 'V-Ups', go: 'Arme und Beine hoch zum V',
    place: 'Leg dich hin, Handy in beide Hände, Arme gestreckt nach hinten, und halt still, bis es piept.',
  },
};
// after ab work in a rest: time to put the phone back under your face
const SETTLE_MS = 10000;
const WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

// Two groups, each with its own goal, streak and history: push-ups (counted
// by the camera) and abs (counted by the motion sensor). The abs group is
// called 'crunch' in the stored data, from when there was only the one.
const EX = {
  push: {
    one: 'Liegestütz', many: 'Liegestütze',
    hint: 'Handy flach unter dein Gesicht legen, Bildschirm nach oben.',
    search: 'Handy flach unter dein Gesicht. Arme strecken, kurz still halten.',
    again: 'Arme strecken, kurz still halten',
    go: 'Runter, bis der Ring voll ist',
    afterRep: 'Runter, bis der Ring voll ist',
    shallow: 'Zu flach, nicht gezählt',
  },
};
const exNow = () => store.settings().ex === 'crunch' ? 'crunch' : 'push';

// ---------- Home ----------

function renderHome() {
  const s = store.settings();
  const ex = exNow();
  const st = store.stats(Date.now(), ex);
  for (const b of $('ex').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.ex === ex));
  const bauch = ex === 'crunch';
  $('start').hidden = bauch;
  $('abs-start').hidden = !bauch;
  $('start-hint').textContent = bauch
    ? 'Handy flach auf die Brust, beim V-Up in beide Hände. Der Bewegungssensor zählt und piept.'
    : EX.push.hint;
  $('plan').hidden = bauch;
  $('date').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
  $('today-n').textContent = st.today;
  const left = st.goal - st.today;
  $('today-goal').textContent = left > 0 ? `von ${st.goal} heute, noch ${left}` : `von ${st.goal} heute, Ziel erreicht`;
  $('owed').hidden = !st.owed;
  $('owed').textContent = left > 0
    ? `${st.base} plus ${st.owed} zum Nachholen. Schaffst du heute alle ${st.goal}, zählt auch gestern für die Serie.`
    : 'Nachgeholt, gestern zählt mit.';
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
    if (ABS_EX[set.ex]) {
      const what = document.createElement('small');
      what.textContent = ABS_EX[set.ex].many;
      n.append(what);
    }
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
  const max = Math.max(st.base, ...st.days.map(d => d.n)) * 1.1;
  st.days.forEach((d, i) => {
    const col = document.createElement('div');
    col.className = 'col' + (d.met ? ' met' : '') + (i === st.days.length - 1 ? ' today' : '');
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
  line.style.bottom = `calc(20px + (100% - 20px) * ${st.base / max})`;
  chart.append(line);

  $('goal').textContent = st.base;
  $('goal-hint').hidden = bauch;
  $('goal-hint').textContent = `Was an einem Tag fehlt, kommt am nächsten dazu. Mehr als ${2 * st.base} werden es nie.`;
  $('goal-label').textContent = `Tagesziel ${bauch ? 'Bauch' : 'Liegestütze'}`;
  $('depth-label').textContent = bauch ? 'Wie weit' : 'Wie tief';
  const strict = bauch ? s.crunchTop : s.depth;
  for (const b of $('depth').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.depth === strict));
  $('depth-hint').textContent = (bauch ? ABS_HINT : DEPTH_HINT)[strict];
  $('debug').setAttribute('aria-pressed', String(s.debug));
  $('trace-row').hidden = !s.debug;
  renderPush();
  renderPlan();
  renderPhotos();
  renderDuo();
  dayChanged();
}

for (const b of $('ex').querySelectorAll('button')) {
  b.onclick = () => { store.setSetting('ex', b.dataset.ex); renderHome(); };
}

// ---------- Zu zweit ----------

const INVITED = (params.get('duo') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
let duoNote = '';

const showCode = c => `${c.slice(0, 4)}-${c.slice(4)}`;

// The other one and today's numbers, or null.
function partner() {
  const d = duo.get();
  return d?.members?.find(m => !m.me) ?? null;
}

function sums(m) {
  const today = store.dayKey(Date.now());
  const week = new Set(store.lastDays(7).map(x => x.d));
  const out = { p: 0, c: 0, pw: 0, cw: 0 };
  for (const x of m.days || []) {
    if (x.d === today) { out.p += x.p; out.c += x.c; }
    if (week.has(x.d)) { out.pw += x.p; out.cw += x.c; }
  }
  return out;
}

function renderDuo() {
  const d = duo.get();
  $('duo-off').hidden = !!d;
  $('duo-on').hidden = !d;
  if (!d) {
    $('duo-msg').textContent = duoNote || (INVITED
      ? (standalone() ? '' : `Eingeladen? Erst in Safari auf Teilen und "Zum Home-Bildschirm", dann in der App den Code ${showCode(INVITED)} eingeben.`)
      : '');
    return;
  }
  const other = partner();
  $('duo-table').hidden = !other;
  $('duo-share').hidden = !!other;
  if (!other) {
    $('duo-info').textContent = duoNote || `Dein Code: ${showCode(d.code)}. Noch ist niemand dabei.`;
    return;
  }
  const mine = sums({ days: store.lastDays(7) }), theirs = sums(other);
  $('duo-other').textContent = other.name;
  const rows = [['Liegestütze heute', 'p'], ['Liegestütze 7 Tage', 'pw']];
  if (mine.cw || theirs.cw) rows.push(['Bauch heute', 'c'], ['Bauch 7 Tage', 'cw']);
  const body = $('duo-rows');
  body.replaceChildren();
  for (const [label, key] of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.textContent = label;
    tr.append(th);
    for (const [v, rival] of [[mine[key], theirs[key]], [theirs[key], mine[key]]]) {
      const td = document.createElement('td');
      td.textContent = v;
      td.classList.toggle('lead', v > rival);
      tr.append(td);
    }
    body.append(tr);
  }
  const diff = mine.p - theirs.p;
  const lead = diff > 0 ? `Du liegst heute ${diff} vorne.` : diff < 0 ? `${other.name} liegt heute ${-diff} vorne.` : 'Heute steht es gleich.';
  const seen = other.updated ? new Date(other.updated) : null;
  const when = !seen ? '' : store.dayKey(seen) === store.dayKey(Date.now())
    ? ` Stand ${seen.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}.`
    : ` Zuletzt am ${seen.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}.`;
  $('duo-info').textContent = duoNote || lead + when;
}

// One line on the result screen: the push-ups, or after ab work the abs.
let duoKey = 'p';
function duoLine(key = duoKey) {
  duoKey = key;
  const other = partner();
  $('done-duo').hidden = !other;
  if (!other) return;
  const theirs = sums(other), mine = sums({ days: store.lastDays(1) });
  $('done-duo').textContent = `${key === 'c' ? 'Bauch heute' : 'Heute'}: du ${mine[key]}, ${other.name} ${theirs[key]}.`;
}

const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

async function duoDo(btn, action) {
  btn.disabled = true;
  duoNote = 'Einen Moment';
  renderDuo();
  try {
    await action();
    duoNote = '';
  } catch (err) {
    duoNote = err.message;
  }
  btn.disabled = false;
  renderDuo();
}

function duoName() {
  const name = $('duo-name').value.trim();
  if (!name) { duoNote = 'Erst deinen Namen eintragen.'; renderDuo(); $('duo-name').focus(); }
  return name;
}

$('duo-create').onclick = e => { const n = duoName(); if (n) duoDo(e.currentTarget, () => duo.create(n)); };
$('duo-have').onclick = () => { $('duo-join-row').hidden = false; $('duo-code').focus(); };
$('duo-join').onclick = e => { const n = duoName(); if (n) duoDo(e.currentTarget, () => duo.join(n, $('duo-code').value)); };
$('duo-leave').onclick = e => {
  if (confirm('Verbindung trennen? Deine Zahlen werden dort gelöscht.')) duoDo(e.currentTarget, () => duo.leave());
};
$('duo-share').onclick = async () => {
  const d = duo.get();
  if (!d) return;
  const link = `${location.origin}${location.pathname}?duo=${d.code}`;
  const text = `Liegestütze zu zweit: ${link} in Safari öffnen, auf Teilen und "Zum Home-Bildschirm" tippen, dann in der App unter "Zu zweit" den Code ${showCode(d.code)} eingeben.`;
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); duoNote = 'Einladung kopiert.'; }
  catch { duoNote = text; }
  renderDuo();
  setTimeout(() => { duoNote = ''; renderDuo(); }, 8000);
};
if (INVITED) { $('duo-code').value = showCode(INVITED); $('duo-join-row').hidden = false; }
duo.onChange(() => { if (!$('home').hidden) renderDuo(); duoLine(); });
// While the overview is open, look in on the partner now and then.
setInterval(() => { if (!document.hidden && !$('home').hidden) duo.sync(); }, 30000);

// ---------- Photos ----------

let photoList = [];
const photoUrls = new Map(); // at -> object URL
let compareAt = null;        // the older photo to compare with the newest
const fmtDate = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' });

function urlOf(p) {
  if (!photoUrls.has(p.at)) photoUrls.set(p.at, URL.createObjectURL(p.blob));
  return photoUrls.get(p.at);
}

function captionOf(p) {
  const best = store.bestSetUntil(p.at);
  return best ? `${fmtDate(p.at)} · ${best} Liegestütze am Stück` : fmtDate(p.at);
}

async function renderPhotos() {
  try { photoList = await photos.list(); } catch { photoList = []; }
  for (const [at, url] of photoUrls) {
    if (!photoList.some(p => p.at === at)) { URL.revokeObjectURL(url); photoUrls.delete(at); }
  }
  const newest = photoList.at(-1);
  if (!photoList.some(p => p.at === compareAt)) compareAt = photoList[0]?.at ?? null;
  $('compare').hidden = !newest;
  if (newest) {
    const older = photoList.find(p => p.at === compareAt);
    const one = photoList.length === 1 || older === newest;
    const a = one ? newest : older;
    $('cmp-a').src = urlOf(a);
    $('cmp-a').onclick = () => openViewer(a);
    $('cmp-a-cap').textContent = captionOf(a);
    $('cmp-b').closest('figure').hidden = one;
    if (!one) {
      $('cmp-b').src = urlOf(newest);
      $('cmp-b').onclick = () => openViewer(newest);
      $('cmp-b-cap').textContent = captionOf(newest);
    }
  }
  const thumbs = $('thumbs');
  thumbs.replaceChildren();
  if (photoList.length > 2) {
    for (const p of photoList.slice(0, -1).reverse()) {
      const b = document.createElement('button');
      b.setAttribute('aria-pressed', String(p.at === compareAt));
      b.setAttribute('aria-label', `Mit Foto vom ${fmtDate(p.at)} vergleichen`);
      const img = document.createElement('img');
      img.src = urlOf(p);
      img.alt = '';
      b.append(img);
      b.onclick = () => { compareAt = p.at; renderPhotos(); };
      thumbs.append(b);
    }
  }
  const days = newest ? Math.floor((Date.now() - newest.at) / 864e5) : null;
  $('photo-hint').textContent = !newest
    ? 'Alle zwei Wochen ein Foto zeigt, was sich tut. Gleiche Stelle, gleiches Licht. Die Fotos bleiben nur auf diesem Handy, auch nicht in der Sicherung.'
    : photoList.length === 1
      ? `Erstes Foto vom ${fmtDate(newest.at)}. In zwei Wochen das nächste, dann siehst du sie nebeneinander.`
      : days >= 14
        ? `Letztes Foto vor ${days} Tagen. Zeit für ein neues.`
        : `${photoList.length} Fotos. ${photoList.length > 2 ? 'Tipp auf ein kleines, um es neben das neueste zu stellen. ' : ''}Tipp auf ein Foto für groß, Teilen oder Löschen.`;
}

let shot = null; // { blob, url } waiting for "Behalten"
let countdown = null;

async function openPhoto() {
  show('photo');
  $('photo-review').hidden = true;
  $('photo-bar').hidden = false;
  $('photo-shot').hidden = true;
  $('photo-count').textContent = '';
  $('photo-tip').hidden = false;
  const last = photoList.at(-1);
  const ghostOn = !!last && $('photo-ghost-on').getAttribute('aria-pressed') !== 'false';
  $('photo-ghost-on').hidden = !last;
  $('photo-ghost').hidden = !ghostOn;
  if (last) $('photo-ghost').src = urlOf(last);
  $('photo-tip').textContent = last
    ? 'Handy anlehnen, zurücktreten. Das letzte Foto liegt blass darüber, damit du gleich stehst.'
    : 'Handy anlehnen, zurücktreten, bis du ganz zu sehen bist. Der Auslöser wartet 10 Sekunden.';
  unlockAudio();
  try {
    await camera.open($('photo-video'), 'high');
  } catch (err) {
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    $('photo-tip').textContent = denied ? 'Kein Kamerazugriff. In den Einstellungen erlauben.' : `Kamera geht nicht: ${err.message || err}`;
  }
}

function closePhoto() {
  clearInterval(countdown);
  countdown = null;
  camera.close($('photo-video'));
  if (shot) { URL.revokeObjectURL(shot.url); shot = null; }
  renderHome();
  show('home');
}

$('photo-take').onclick = openPhoto;
$('photo-cancel').onclick = closePhoto;
$('photo-ghost-on').onclick = e => {
  const on = e.currentTarget.getAttribute('aria-pressed') === 'false';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  $('photo-ghost').hidden = !on;
};
$('photo-shoot').onclick = () => {
  if (countdown) { // a second tap stops the timer
    clearInterval(countdown);
    countdown = null;
    $('photo-count').textContent = '';
    $('photo-shoot').textContent = 'Auslöser, 10 s';
    return;
  }
  unlockAudio();
  let left = 10;
  $('photo-count').textContent = left;
  $('photo-shoot').textContent = 'Stopp';
  $('photo-tip').hidden = true;
  countdown = setInterval(async () => {
    left--;
    if (left > 0) {
      $('photo-count').textContent = left;
      beep(left <= 3 ? 880 : 660, 80);
      return;
    }
    clearInterval(countdown);
    countdown = null;
    $('photo-count').textContent = '';
    $('photo-shoot').textContent = 'Auslöser, 10 s';
    beep(1200, 120);
    try {
      const blob = await photos.grab($('photo-video'));
      shot = { blob, url: URL.createObjectURL(blob) };
      $('photo-shot').src = shot.url;
      $('photo-shot').hidden = false;
      $('photo-ghost').hidden = true;
      $('photo-bar').hidden = true;
      $('photo-review').hidden = false;
    } catch (err) {
      $('photo-tip').hidden = false;
      $('photo-tip').textContent = `Foto ging nicht: ${err.message || err}`;
    }
  }, 1000);
};
$('photo-again').onclick = () => {
  if (shot) { URL.revokeObjectURL(shot.url); shot = null; }
  $('photo-shot').hidden = true;
  $('photo-review').hidden = true;
  $('photo-bar').hidden = false;
  $('photo-ghost').hidden = !(photoList.length && $('photo-ghost-on').getAttribute('aria-pressed') !== 'false');
};
$('photo-keep').onclick = async () => {
  if (!shot) return;
  try {
    const at = await photos.add(shot.blob);
    compareAt = photoList[0]?.at ?? at;
  } catch (err) {
    alert(`Nicht gespeichert: ${err.message || err}`);
  }
  closePhoto();
  $('photos').scrollIntoView();
};
$('photo-pick').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const blob = await photos.fromFile(f);
    // the photo's own date when the phone tells it (an older one), else now
    const at = f.lastModified && f.lastModified < Date.now() - 6e4 ? f.lastModified : Date.now();
    await photos.add(blob, at);
    await renderPhotos();
    $('photos').scrollIntoView();
  } catch (err) {
    alert(`Nicht gespeichert: ${err.message || err}`);
  }
};

let viewing = null;
function openViewer(p) {
  viewing = p;
  $('viewer-img').src = urlOf(p);
  $('viewer-cap').textContent = captionOf(p);
  show('viewer');
}
$('viewer-close').onclick = () => { show('home'); $('photos').scrollIntoView(); };
$('viewer-share').onclick = async () => {
  if (!viewing) return;
  const file = new File([viewing.blob], `fortschritt-${store.dayKey(viewing.at)}.jpg`, { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch {}
    return;
  }
  const a = document.createElement('a');
  a.href = urlOf(viewing);
  a.download = file.name;
  a.click();
};
$('viewer-del').onclick = async () => {
  if (!viewing || !confirm(`Foto vom ${fmtDate(viewing.at)} löschen? Es ist dann weg.`)) return;
  await photos.remove(viewing.at);
  viewing = null;
  await renderPhotos();
  show('home');
  $('photos').scrollIntoView();
};

// ---------- Plan zu 100 ----------

const LONG_DAY = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

function setsText(t) {
  return `${t.slice(0, 4).join(' · ')} · max (mind. ${t[4]})`;
}

function whenText(n) {
  if (n.waitDays <= 0) return 'heute dran';
  if (n.waitDays === 1) return 'morgen dran, heute Ruhetag';
  const [y, m, d] = n.dueDay.split('-').map(Number);
  return `dran am ${LONG_DAY[new Date(y, m - 1, d).getDay()]}`;
}

// "heute", "morgen", "am Mittwoch"
function whenShort(n) {
  return n.waitDays <= 0 ? 'heute' : n.waitDays === 1 ? 'morgen' : whenText(n).replace('dran ', '');
}

// "10 · 10 · max (mind. 12)" for the sets still open
function openSetsText(t, from) {
  const before = t.slice(from, 4).join(' · ');
  return (before ? `${before} · ` : '') + `max (mind. ${t[4]})`;
}

function renderPlan() {
  const n = plan.next(store.planSessions());
  const TEST_TITLE = { first: 'Erst ein Test', every: 'Zeit für einen Test', break: 'Nach der Pause: ein Test', goal: 'Versuch auf 100' };
  if (n.resume) {
    const k = n.resume.done.length;
    $('plan-title').textContent = `Training ${n.number}`;
    $('plan-when').textContent = `offen, Satz ${k + 1} von ${plan.SETS}`;
    $('plan-sets').textContent = openSetsText(n.targets, k);
    $('plan-info').textContent = `Gemacht: ${n.resume.done.join(' · ')}. Heute kannst du weitermachen.`;
    $('plan-start').textContent = 'Weitermachen';
  } else if (n.kind === 'test') {
    $('plan-title').textContent = TEST_TITLE[n.why];
    $('plan-when').textContent = n.why === 'first' ? '' : whenText(n);
    $('plan-sets').textContent = 'Ein Satz, so viele wie möglich am Stück.';
    $('plan-info').textContent = n.why === 'first'
      ? 'Daraus rechnet die App deine Sätze. Danach 3 Trainings pro Woche mit einem Ruhetag dazwischen, alle 6 Trainings ein neuer Test.'
      : 'Der Test zeigt, wo du stehst. Danach passt sich der Plan an.';
    $('plan-start').textContent = 'Test starten';
  } else {
    $('plan-title').textContent = `Training ${n.number}`;
    $('plan-when').textContent = whenText(n);
    $('plan-sets').textContent = setsText(n.targets);
    $('plan-info').textContent = `5 Sätze, ${n.rest} s Pause dazwischen, der App folgen.`
      + (n.repeat ? ' Dieselben Ziele wie beim letzten Mal.' : '')
      + (n.testIn === 1 ? ' Danach ein Test.' : ` Test in ${n.testIn} Trainings.`);
    $('plan-start').textContent = 'Training starten';
  }
  const est = n.est == null ? 0 : Math.round(n.est);
  $('plan-bar').style.width = `${Math.min(100, (n.best / plan.GOAL) * 100)}%`;
  $('plan-est').textContent = n.reached
    ? `Geschafft: ${n.best} am Stück.`
    : n.est == null ? 'Bisher kein Test.' : `Am Stück bisher ${n.best}, jetzt geschätzt ${est}. Ziel ${plan.GOAL}.`;
}

// ---------- A guided training ----------
// One tap, then the app leads: a set with a target ends by itself when it is
// reached, a rest counts down, the next set starts. The camera stays on
// throughout. The last set (and a test) is as many as possible: it ends when
// you stop (face gone for a few seconds) or on "Satz beenden".

let workout = null;
let audio = null;

function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
  } catch {}
}

function beep(freq = 880, ms = 160) {
  if (!audio) return;
  try {
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + ms / 1000 + 0.02);
  } catch {}
}

function workoutTarget() {
  if (!workout || workout.kind === 'test') return null;
  return workout.i < plan.SETS - 1 ? workout.targets[workout.i] : null;
}

function planLine(count = 0) {
  if (!workout) return '';
  if (workout.kind === 'test') return 'Test: so viele wie möglich am Stück';
  const i = workout.i, t = workout.targets[i];
  if (i >= plan.SETS - 1) return `Satz ${plan.SETS} von ${plan.SETS} · so viele wie möglich, mind. ${t}`;
  const goal = count < t ? `Ziel ${t}` : count === t ? `Ziel ${t} erreicht` : `Ziel ${t} erreicht, +${count - t}`;
  return `Satz ${i + 1} von ${plan.SETS} · ${goal}`;
}

// Past the target: each movement gives a few seconds more, then the set ends.
function armExtra() {
  const s = session;
  clearTimeout(s.extraTimer);
  s.extraTimer = setTimeout(() => {
    if (session !== s || s.over) return;
    beep(990, 200);
    finishSet();
  }, EXTRA_MS);
}

function startWorkout() {
  if (session || workout) return;
  const n = plan.next(store.planSessions());
  if (n.kind === 'train' && n.waitDays > 0 && !confirm('Heute ist Ruhetag. Die Muskeln werden in der Pause stärker. Trotzdem trainieren?')) return;
  unlockAudio();
  const done = n.resume ? [...n.resume.done] : []; // a training broken off earlier today
  workout = {
    kind: n.kind,
    targets: n.kind === 'train' ? n.targets : [null],
    rest: n.kind === 'train' ? REST_OVERRIDE ?? n.rest : 0,
    number: n.number,
    i: done.length,
    done,
    at: n.resume?.at ?? Date.now(),
    cam: null,
    timer: null,
  };
  startSet();
}

function startRest() {
  const w = workout;
  w.restMs = w.rest * 1000;
  w.restEnd = Date.now() + w.restMs;
  w.ticked = {};
  w.rang = false;
  showRest();
  tickRest(w);
}

const nextSetText = w => w.i < plan.SETS - 1
  ? `Gleich Satz ${w.i + 1}: ${w.targets[w.i]}`
  : `Gleich der letzte Satz: so viele wie möglich, mindestens ${w.targets[w.i]}`;

function showRest() {
  $('train').classList.add('resting');
  $('rejected').textContent = '';
  $('count').classList.remove('over');
  $('plan-line').hidden = false;
  $('plan-line').textContent = 'Pause';
  setStatus(nextSetText(workout));
  $('finish').textContent = 'Weiter';
  $('stop-workout').hidden = false;
  $('rest-abs').hidden = false;
}

// The countdown. While abs are being counted in the rest it only talks: the
// next set cannot start with the phone on your chest.
function tickRest(w) {
  if (workout !== w) return;
  clearTimeout(w.timer);
  const left = Math.max(0, w.restEnd - Date.now());
  const seconds = Math.ceil(left / 1000);
  if (abs) {
    $('plan-line').textContent = `${ABS_EX[abs.ex].many} · ${left > 0 ? `Pause noch ${seconds} s` : 'Pause vorbei'}`;
    if (!left && !w.rang) { w.rang = true; beep(520, 400); }
  } else {
    $('count').textContent = String(seconds);
    setRing(left / w.restMs);
    if (left <= 3000 && left > 0 && !w.ticked[seconds]) {
      w.ticked[seconds] = true;
      beep(660, 90);
    }
    if (left <= 0) { endRest(); return; }
  }
  w.timer = setTimeout(() => tickRest(w), 200);
}

function backToRest() {
  const w = workout;
  w.restEnd = Math.max(w.restEnd, Date.now() + SETTLE_MS);
  w.restMs = Math.max(w.restMs, w.restEnd - Date.now());
  w.ticked = {};
  showRest();
  setStatus(`Handy wieder unter dein Gesicht. ${nextSetText(w)}`);
  tickRest(w);
}

function endRest() {
  if (!workout || session || abs) return;
  clearTimeout(workout.timer);
  $('train').classList.remove('resting');
  beep(990, 220);
  startSet();
}

// Saved after every set: nothing is lost if iOS closes the app.
function saveWorkout(w) {
  if (!w.done.some(n => n > 0)) return;
  const rec = { at: w.at, kind: w.kind, done: [...w.done] };
  if (w.kind === 'train') rec.targets = w.targets;
  store.savePlanSession(rec);
}

// After each set of a training: on to the rest, or the end.
function workoutSetDone(count, stop) {
  const w = workout;
  if (!(stop && !count)) w.done.push(count); // broken off before the first one: that set is still to do
  saveWorkout(w);
  if (stop || w.done.length >= w.targets.length) { finishWorkout(); return; }
  w.i = w.done.length;
  startRest();
}

function stopWorkout() {
  if (!workout) return;
  if (session && !session.over) finishSet(true);
  else finishWorkout();
}

function finishWorkout() {
  const w = workout;
  if (!w) return;
  clearTimeout(w.timer);
  w.cam?.();
  workout = null;
  letSleep();
  $('train').classList.remove('resting');
  $('plan-line').hidden = true;
  $('stop-workout').hidden = true;
  $('rest-abs').hidden = true;
  $('finish').textContent = 'Fertig';
  if (!w.done.some(n => n > 0)) { renderHome(); show('home'); return; }
  saveWorkout(w);
  const rec = { kind: w.kind, done: w.done, targets: w.targets };
  const n = plan.next(store.planSessions());
  const total = w.done.reduce((a, b) => a + b, 0);
  duoLine('p');
  if (n.resume) { // broken off: offer to go on
    const left = plan.SETS - n.resume.done.length;
    $('done-n').textContent = total;
    $('done-sub').textContent = `Training ${w.number}: ${n.resume.done.join(' · ')}. Noch ${left === 1 ? '1 Satz' : `${left} Sätze`}.`;
    $('done-today').textContent = 'Nichts ist verloren, du kannst heute weitermachen.';
    doneButton('Weitermachen', startWorkout);
    show('done');
    return;
  }
  doneButton(null);
  if (w.kind === 'test') {
    $('done-n').textContent = w.done[0];
    $('done-sub').textContent = 'am Stück, Test';
    $('done-today').textContent = n.reached
      ? '100 am Stück. Ziel erreicht!'
      : `Nächstes Training ${whenShort(n)}: ${setsText(n.targets)}`;
  } else {
    $('done-n').textContent = total;
    $('done-sub').textContent = `Training ${w.number}: ${w.done.join(' · ')}`;
    const ok = plan.met(rec);
    const over = w.done.reduce((a, x, i) => a + (i < plan.SETS - 1 ? Math.max(0, x - w.targets[i]) : 0), 0);
    $('done-today').textContent = n.reached
      ? '100 am Stück. Ziel erreicht!'
      : (!ok ? 'Nicht ganz, nächstes Mal dasselbe noch einmal. '
        : over ? `Alles geschafft und ${over} mehr als geplant, die Sätze werden größer. ` : 'Alles geschafft, nächstes Mal etwas mehr. ')
        + (n.kind === 'test' ? 'Als Nächstes ein Test.' : `Nächstes Training ${whenShort(n)}.`);
  }
  show('done');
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
    else if (!sub) hint = 'Kommt nur, wenn ein Tagesziel zur Uhrzeit noch offen ist. Die Serie-Warnung nur, wenn es eine Serie gibt.';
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
    const key = exNow() === 'crunch' ? 'goalCrunch' : 'goal';
    const g = Math.max(10, Math.min(1000, store.settings()[key] + Number(b.dataset.goal)));
    store.setSetting(key, g);
    renderHome();
  };
}
for (const b of $('depth').querySelectorAll('button')) {
  b.onclick = () => { store.setSetting(exNow() === 'crunch' ? 'crunchTop' : 'depth', b.dataset.depth); renderHome(); };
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
  for (const s of ['home', 'train', 'done', 'photo', 'viewer']) $(s).hidden = s !== id;
  renderCamWarm();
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
  const T = EX[session.ex];
  switch (e.type) {
    case 'calibrated':
      session.start ??= Date.now();
      session.restingStatus = T.go;
      setStatus(session.restingStatus);
      break;
    case 'down':
      session.restingStatus = 'Hoch, bis der Ring voll ist';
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
      session.restingStatus = T.afterRep;
      const target = workoutTarget();
      if (target != null && e.count >= target) {
        // no end here: whoever can do more, does
        if (e.count === target) beep(990, 200);
        session.beyond = true;
        session.restingStatus = 'Ziel erreicht. Mach weiter, wenn du kannst.';
        el.classList.add('over');
        $('plan-line').textContent = planLine(e.count);
      }
      setStatus(session.restingStatus);
      break;
    }
    case 'shallow':
      flash(T.shallow);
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
  if (session.beyond) armExtra();
  // nothing counts at all: most likely the start was measured in the wrong spot
  if (session.ex === 'push' && c.count === 0 && c.rejected >= 2) {
    session.restingStatus = 'Zählt nicht? Oben ein paar Sekunden still halten.';
    setStatus(session.restingStatus);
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
  const expectLost = c.d != null && c.d <= 0.6;
  if (f.size != null || !expectLost) L.frames.push({ t, hit: f.size != null });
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
  tr.push([Math.round(t - session.t0), r(f.size, 1e4), r(f.score, 100), r(c.d ?? c.h, 1e3), c.phase[0], Math.round(f.luma || 0), session.light.on ? 1 : 0, f.clipped ? 1 : 0]);
}

function saveTrace(s) {
  try {
    const c = s.counter.state;
    localStorage.setItem(TRACE_KEY, JSON.stringify({
      app: 'pushups', kind: 'trace', ex: s.ex, start: s.start ?? Date.now(),
      depth: store.settings().depth,
      count: c.count, rejected: c.rejected, ref: c.ref, light: s.light.why || null,
      columns: ['ms', 'size', 'score', 'd', 'phase', 'luma', 'lit', 'clipped'],
      frames: s.trace,
    }));
  } catch {}
}

function onFrame(t, f) {
  if (!session || session.over) return;
  session.seenAt = performance.now();
  watchLight(t, f, session.counter.state);
  for (const e of session.counter.update(t, f.size, f.clipped, f.y)) {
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
      session.restingStatus = c.phase === 'search' ? EX[session.ex].search : 'Still halten';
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
      `Höhe ${(c.d ?? c.h) == null ? '-' : (c.d ?? c.h).toFixed(2)}`,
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
    ex: 'push',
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
    beyond: false,   // past the target of a training set
    extraTimer: null,
    seenAt: null,    // when the camera last delivered a picture
  };
  $('train').classList.remove('lit', 'resting', 'abs');
  $('count').classList.remove('over');
  $('rest-abs').hidden = true;
  if (Date.now() < litUntil) setLit(true, 'vorher dunkel');
  $('plan-line').hidden = !workout;
  $('plan-line').textContent = planLine();
  $('stop-workout').hidden = !workout;
  $('finish').textContent = workout ? 'Satz beenden' : 'Fertig';
  $('count').textContent = '0';
  $('rejected').textContent = '';
  $('readout').hidden = !s.debug;
  $('readout').textContent = '';
  setRing(0);
  setStatus(workout?.cam ? EX.push.again : 'Kamera startet');
  show('train');
  keepAwake();

  if (workout?.cam) { session.seenAt = performance.now(); return; } // still running from the last set
  await openCamera(session);
}

async function openCamera(mine) {
  try {
    if (SIM) {
      const { simulate } = await import('./sim.js');
      const stopSim = simulate(SIM, onFrame);
      if (workout) workout.cam = stopSim; else mine.stop = stopSim;
      return;
    }
    const t = await tracker();
    const video = $('video');
    const [detector] = await Promise.all([t.loadDetector(), camera.open(video, 'low')]);
    if (mine.over) { camera.close(video); return; }
    mine.seenAt = performance.now();
    const stopTrack = t.track(video, detector, onFrame);
    const stopCam = () => { stopTrack(); camera.close(video); };
    if (workout && !workout.cam) workout.cam = stopCam; else mine.stop = stopCam;
  } catch (err) {
    console.error(err);
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    setStatus(denied
      ? 'Kein Kamerazugriff. In den Einstellungen erlauben und neu starten.'
      : `Kamera geht nicht: ${err.message || err}`, true);
  }
}

// iOS can freeze the picture (a call, control centre, a long break): without
// new pictures nothing counts, so the camera is opened again.
setInterval(() => {
  const s = session;
  if (!s || s.over || SIM || document.hidden || !s.seenAt) return;
  if (performance.now() - s.seenAt < 4000) return;
  s.seenAt = null;
  if (workout) { workout.cam?.(); workout.cam = null; } else { s.stop?.(); s.stop = null; }
  camera.stop();
  openCamera(s);
}, 2000);

function finishSet(stop = false) {
  if (!session || session.over) return;
  const s = session;
  s.over = true;
  clearTimeout(s.flashTimer);
  clearTimeout(s.extraTimer);
  s.stop?.();
  if (!workout) letSleep();
  if (s.trace.length) saveTrace(s);
  const { count, rejected } = s.counter.state;
  if (workout) {
    if (count || rejected) {
      store.addSet({ start: s.start ?? Date.now(), end: Date.now(), n: count, rejected });
      dayChanged();
    }
    session = null;
    workoutSetDone(count, stop);
    return;
  }
  if (!count && !rejected) {
    session = null;
    renderHome();
    show('home');
    return;
  }
  store.addSet({ start: s.start ?? Date.now(), end: Date.now(), n: count, rejected });
  dayChanged();
  duoLine('p');
  const st = store.stats(Date.now(), s.ex);
  $('done-n').textContent = count;
  $('done-sub').textContent = (count === 1 ? EX[s.ex].one : EX[s.ex].many) + (rejected ? `, ${rejected} nicht gezählt` : '');
  const left = st.goal - st.today;
  $('done-today').textContent = left > 0
    ? `Heute ${st.today} von ${st.goal}, noch ${left}`
    : `Heute ${st.today} von ${st.goal}, Ziel erreicht`;
  session = null;
  doneButton('Noch ein Satz', startSet);
  show('done');
}

let againAction = startSet;
function doneButton(label, action) {
  $('again').hidden = !label;
  if (label) { $('again').textContent = label; againAction = action; }
}

// Today's numbers changed: the reminders and the partner get to know.
function dayChanged() {
  notify.changed();
  duo.sync();
}

$('start').onclick = startSet;
$('plan-start').onclick = startWorkout;
$('stop-workout').onclick = stopWorkout;
$('again').onclick = () => againAction();
// During ab work the hands hold the phone, so a stray finger must not end the
// set: "Fertig" wants two taps. (It also ends by itself after a few seconds.)
function tapFinishAbs() {
  const a = abs;
  if (performance.now() - a.armed < 2000) { finishAbs(); return; }
  a.armed = performance.now();
  $('finish').textContent = 'Nochmal tippen';
  setTimeout(() => { if (abs === a) $('finish').textContent = 'Fertig'; }, 2000);
}

$('finish').onclick = () => {
  if (abs) tapFinishAbs();
  else if (workout && !session) endRest();
  else finishSet();
};
for (const b of document.querySelectorAll('[data-abs]')) b.onclick = () => startAbs(b.dataset.abs);
$('close').onclick = () => { renderHome(); show('home'); };

// Locking the phone or leaving the app ends the set with what was counted.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    finishAbs();
    if (workout) stopWorkout(); else finishSet();
    if (!$('photo').hidden) closePhoto();
    camera.stop(); // in the background iOS stops it anyway; off means off
  }
  else if (!$('home').hidden) renderHome();
  else duo.sync();
});

// ---------- Abs ----------
// Phone on the chest (or in the hands), counted by the motion sensor. From the
// overview, or in the rest between two push-up sets of a training: then the
// camera waits and the rest countdown goes on.

let abs = null;

async function startAbs(ex) {
  if (session || abs) return;
  unlockAudio();
  const asked = SIM ? Promise.resolve() : askMotion(); // iOS only asks within the tap
  const mine = abs = {
    ex, counter: createAbsCounter({ kind: ex, level: store.settings().crunchTop }),
    start: null, stop: null, heard: false, flashTimer: null, text: ABS_EX[ex].place,
    armed: -Infinity, // when "Fertig" was tapped once
  };
  $('train').classList.remove('lit', 'resting');
  $('train').classList.add('abs');
  $('count').classList.remove('over');
  $('count').textContent = '0';
  $('rejected').textContent = '';
  $('readout').hidden = true;
  $('rest-abs').hidden = true;
  $('stop-workout').hidden = true;
  $('plan-line').hidden = false;
  $('plan-line').textContent = ABS_EX[ex].many;
  $('finish').textContent = 'Fertig';
  setStatus(mine.text);
  setRing(0);
  show('train');
  keepAwake();
  try {
    await asked;
    const sim = SIM ? await import('./sim.js') : null;
    if (abs !== mine) return;
    mine.stop = sim ? sim.simulateAbs(ex, onMotion) : watchMotion(onMotion);
    setTimeout(() => { if (abs === mine && !mine.heard) setStatus('Kein Signal vom Bewegungssensor.', true); }, 2500);
  } catch (err) {
    if (abs === mine) setStatus(err.message, true);
  }
}

function onMotion(t, x, y, z) {
  if (!abs) return;
  abs.heard = true;
  for (const e of abs.counter.update(t, x, y, z)) {
    if (e.type === 'calibrated') {
      abs.start ??= Date.now();
      beep(1200, 200);
      abs.text = ABS_EX[abs.ex].go;
      setStatus(abs.text);
    } else if (e.type === 'rep') {
      const el = $('count');
      el.textContent = e.count;
      el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
      beep(880, 90);
      setStatus(abs.text);
    } else if (e.type === 'shallow') {
      beep(300, 160);
      setStatus('Nicht weit genug, nicht gezählt', true);
      $('rejected').textContent = `${e.rejected} nicht gezählt`;
      clearTimeout(abs.flashTimer);
      const mine = abs;
      abs.flashTimer = setTimeout(() => { if (abs === mine) setStatus(mine.text); }, 1600);
    } else if (e.type === 'idle') {
      beep(660, 300);
      finishAbs();
      return;
    }
  }
  const { fill } = abs.counter.state;
  setRing(fill, fill >= 1);
}

function finishAbs() {
  const a = abs;
  if (!a) return;
  abs = null;
  a.stop?.();
  clearTimeout(a.flashTimer);
  $('train').classList.remove('abs');
  const { count, rejected } = a.counter.state;
  if (count) {
    store.addSet({ start: a.start ?? Date.now(), end: Date.now(), n: count, rejected, ex: a.ex });
    dayChanged();
  }
  if (workout) { backToRest(); return; }
  letSleep();
  if (!count) { renderHome(); show('home'); return; }
  duoLine('c');
  const st = store.stats(Date.now(), 'crunch');
  const left = st.goal - st.today;
  $('done-n').textContent = count;
  $('done-sub').textContent = count === 1 ? ABS_EX[a.ex].one : ABS_EX[a.ex].many;
  $('done-today').textContent = left > 0
    ? `Bauch heute ${st.today} von ${st.goal}, noch ${left}`
    : `Bauch heute ${st.today} von ${st.goal}, Ziel erreicht`;
  doneButton('Noch ein Satz', () => startAbs(a.ex));
  show('done');
}

// ---------- Camera on between sets ----------
// A line at the bottom while the camera waits for the next set (see camera.js).

function renderCamWarm() {
  const at = camera.offAt();
  const visible = !!at && (!$('home').hidden || !$('done').hidden);
  $('cam-warm').hidden = !visible;
  if (visible) $('cam-left').textContent = `${Math.max(1, Math.ceil((at - Date.now()) / 60000))} Min.`;
}
camera.onChange(renderCamWarm);
setInterval(renderCamWarm, 15000);
$('cam-off').onclick = () => camera.stop();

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
