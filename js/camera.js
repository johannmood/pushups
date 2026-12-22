// One front-camera stream for the whole app: counting and photos share it.
//
// iOS never keeps camera permission for a home-screen web app: it asks once
// each time the app starts. It also asks again when no camera has been
// running for about a minute. So after a set or a photo the stream stays on
// for KEEP_MS, with nothing looking at it (iOS shows the green dot), and the
// next set within that time starts without a question. Leaving the app, or
// "Kamera aus", stops it at once.

export const KEEP_MS = 5 * 60 * 1000;
const LOW = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } };
const HIGH = { width: { ideal: 1920 }, height: { ideal: 1920 } };

let stream = null;
let quality = null;
let stopTimer = null;
let stopAt = 0;
const listeners = new Set();

function changed() { for (const fn of listeners) fn(); }

function live() {
  return !!stream && stream.getVideoTracks().some(t => t.readyState === 'live');
}

// Starts the camera into `video`, or hands over the one already running.
// quality: 'low' for counting, 'high' for photos.
export async function open(video, want = 'low') {
  clearTimeout(stopTimer);
  stopTimer = null;
  stopAt = 0;
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Kamera nicht verfügbar. Die App braucht https und Safari.');
  }
  if (live()) {
    if (quality !== want) {
      try { await stream.getVideoTracks()[0].applyConstraints(want === 'high' ? HIGH : LOW); } catch {}
      quality = want;
    }
  } else {
    stream = null;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', ...(want === 'high' ? HIGH : LOW) },
    });
    quality = want;
  }
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  changed();
  return stream;
}

// Done with the camera for now: the picture goes, the stream stays on a while.
export function close(video) {
  if (video) {
    video.pause?.();
    video.srcObject = null;
  }
  if (!live()) { stop(); return; }
  clearTimeout(stopTimer);
  stopAt = Date.now() + KEEP_MS;
  stopTimer = setTimeout(stop, KEEP_MS);
  changed();
}

export function stop() {
  clearTimeout(stopTimer);
  stopTimer = null;
  stopAt = 0;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  quality = null;
  changed();
}

// While the stream waits for the next set: when it goes off, else 0.
export function offAt() {
  return live() && stopAt ? stopAt : 0;
}

export function onChange(fn) {
  listeners.add(fn);
}
