// Progress photos. Taken with the front camera and a self-timer, or picked
// from the phone's photos. Kept only on this phone (IndexedDB), never sent
// anywhere and not part of the backup file (too big): "Teilen" saves one to
// the phone's photos.

const DB = 'pushups-photos';
const STORE = 'photos';
const MAX = 1600; // longest side in pixels

let dbp = null;
function db() {
  return (dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'at' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Speichern abgebrochen'));
  });
}

// All photos, oldest first: [{ at, blob, w, h }]
export async function list() {
  const all = (await run('readonly', s => s.getAll())) || [];
  return all.sort((a, b) => a.at - b.at);
}

export async function add(blob, at = Date.now()) {
  const { w, h } = await sizeOf(blob);
  await run('readwrite', s => s.put({ at, blob, w, h }));
  // ask the browser to keep this data even when space runs low
  navigator.storage?.persist?.().catch(() => {});
  return at;
}

export function remove(at) {
  return run('readwrite', s => s.delete(at));
}

async function sizeOf(blob) {
  try {
    const img = await load(blob);
    return { w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return { w: 0, h: 0 };
  }
}

function load(blob) {
  const img = new Image();
  const url = URL.createObjectURL(blob);
  img.src = url;
  return img.decode().then(() => { URL.revokeObjectURL(url); return img; }, err => { URL.revokeObjectURL(url); throw err; });
}

function toJpeg(src, w, h, mirror) {
  const k = Math.min(1, MAX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const g = c.getContext('2d');
  if (mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
  g.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('Bild ging nicht'))), 'image/jpeg', 0.85));
}

// A picture from the phone's photos, made smaller. (Safari turns it upright.)
export async function fromFile(file) {
  const img = await load(file);
  return toJpeg(img, img.naturalWidth, img.naturalHeight, false);
}

export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera nicht verfügbar.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1920 } },
  });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  return stream;
}

export function closeCamera(video) {
  video.srcObject?.getTracks?.().forEach(t => t.stop());
  video.srcObject = null;
}

// The picture as seen on the screen: mirrored, like a mirror.
export function grab(video) {
  return toJpeg(video, video.videoWidth, video.videoHeight, true);
}
