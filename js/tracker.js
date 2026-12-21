// Front camera + face detection. Everything runs on the phone: the model and
// the WebAssembly runtime are served from this app's own folder, so no frame
// and no request leaves the device.
//
// Low light: the face detector loses real faces as soon as the picture gets
// dark or grainy (measured 2026-12-21, see README). So every frame is first
// halved in size, which averages the grain away; in a dark picture it is also
// blended with the frames before it, which averages more grain away; then its
// brightness is stretched to full range, measured on the face (or the middle
// of the picture while there is no face yet). And once a face is being
// followed, a weaker detection at the same place still counts as that face.

import { FaceDetector } from '../vendor/mediapipe/vision_bundle.mjs';

const base = new URL('../', import.meta.url);
let detectorPromise = null;

const SURE = 0.5;    // a new face must be at least this certain
const FOLLOW = 0.25; // a face we are already following may drop to this
const KEEP_MS = 700; // how long a followed face is remembered without a sighting

export function loadDetector() {
  if (!detectorPromise) {
    detectorPromise = FaceDetector.createFromOptions(
      {
        wasmLoaderPath: new URL('vendor/mediapipe/wasm/vision_wasm_internal.js', base).href,
        wasmBinaryPath: new URL('vendor/mediapipe/wasm/vision_wasm_internal.wasm', base).href,
      },
      {
        baseOptions: {
          modelAssetPath: new URL('models/blaze_face_short_range.tflite', base).href,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        minDetectionConfidence: FOLLOW,
      },
    ).catch(err => { detectorPromise = null; throw err; });
  }
  return detectorPromise;
}

export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Kamera nicht verfügbar. Die App braucht https und Safari.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: 'user',
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30 },
    },
  });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  return stream;
}

export function stopCamera(video) {
  const s = video.srcObject;
  if (s) s.getTracks().forEach(tr => tr.stop());
  video.srcObject = null;
}

// How much of each new frame goes into the blend, by how dark the picture is
// (0 to 255). 1 is no blending. 0.3 is roughly the last four frames, which
// took the size jitter of a face in a dark, grainy picture from 35% to 8%.
export function blendFor(luma) {
  return luma < 40 ? 0.4 : luma < 80 ? 0.6 : 1;
}

// Halves the frame, blends it with the frames before it when the picture is
// dark, and stretches its brightness. Levels are measured inside `region`
// (in the small frame's pixels) and eased from frame to frame, so the picture
// does not flicker and the face box keeps its size.
export function createBrightener() {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const lut = new Uint8ClampedArray(256);
  let lo = 0, hi = 255, gamma = 1;
  let acc = null, darkness = 255;

  function apply(source, sw, sh, region) {
    const w = Math.max(2, Math.round(sw / 2)), h = Math.max(2, Math.round(sh / 2));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; acc = null; }
    g.drawImage(source, 0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data;

    const a = blendFor(darkness);
    if (!acc) acc = Float32Array.from(d);
    else if (a >= 1) acc.set(d);
    else {
      for (let i = 0; i < d.length; i += 4) {
        acc[i] += a * (d[i] - acc[i]); d[i] = acc[i];
        acc[i + 1] += a * (d[i + 1] - acc[i + 1]); d[i + 1] = acc[i + 1];
        acc[i + 2] += a * (d[i + 2] - acc[i + 2]); d[i + 2] = acc[i + 2];
      }
    }

    const x0 = Math.max(0, Math.floor(region ? region.x : w / 4));
    const y0 = Math.max(0, Math.floor(region ? region.y : h / 4));
    const x1 = Math.min(w, Math.ceil(region ? region.x + region.w : w * 3 / 4));
    const y1 = Math.min(h, Math.ceil(region ? region.y + region.h : h * 3 / 4));
    const hist = new Uint32Array(256);
    let n = 0, sum = 0;
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const i = (y * w + x) * 4;
        const l = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
        hist[l]++; n++; sum += l;
      }
    }
    const luma = n ? sum / n : 0;
    darkness += 0.2 * (luma - darkness);
    if (n > 16) {
      let a = 0, nlo = 0, nhi = 255;
      for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * 0.02) { nlo = v; break; } }
      a = 0;
      for (let v = 255; v >= 0; v--) { a += hist[v]; if (a >= n * 0.02) { nhi = v; break; } }
      if (nhi - nlo < 24) nhi = Math.min(255, nlo + 24);
      const mean = Math.min(0.9, Math.max(0.05, (luma - nlo) / (nhi - nlo)));
      const ngamma = Math.min(2.5, Math.max(0.4, Math.log(0.45) / Math.log(mean)));
      lo += 0.3 * (nlo - lo); hi += 0.3 * (nhi - hi); gamma += 0.3 * (ngamma - gamma);
    }
    const span = Math.max(1, hi - lo);
    for (let v = 0; v < 256; v++) {
      const t = (v - lo) / span;
      lut[v] = t <= 0 ? 0 : t >= 1 ? 255 : 255 * Math.pow(t, gamma);
    }
    for (let i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]];
    }
    g.putImageData(img, 0, 0);
    return { canvas, w, h, luma };
  }

  return { apply };
}

// Picks this frame's face. While a face is being followed, a weaker
// detection close to where it was (similar place, similar size) still counts.
export function pickFace(detections, last) {
  let best = null;
  for (const det of detections) {
    const b = det.boundingBox;
    const score = det.categories?.[0]?.score ?? 0;
    const s = Math.sqrt(b.width * b.height);
    let ok = score >= SURE;
    if (!ok && last && score >= FOLLOW) {
      const ls = Math.sqrt(last.width * last.height);
      const dx = (b.originX + b.width / 2) - (last.originX + last.width / 2);
      const dy = (b.originY + b.height / 2) - (last.originY + last.height / 2);
      const ratio = s / ls;
      ok = Math.hypot(dx, dy) < 0.6 * ls && ratio > 0.6 && ratio < 1.7;
    }
    if (ok && (!best || s > best.s)) best = { s, box: b, score };
  }
  return best;
}

// Calls onFrame(t, frame) for every new camera frame, where frame is
//   size     the face's size as a share of the picture, or null
//   box      the face box in video pixels, or null
//   clipped  the face runs off the picture's edge
//   y        the face's middle, from the top of the picture (0) to the bottom (1), or null
//   score    how sure the detector is, 0 to 1
//   luma     brightness around the face (or mid-picture) before stretching, 0 to 255
export function track(video, detector, onFrame) {
  let running = true;
  let lastTime = -1;
  let last = null, lastAt = -Infinity; // the face we are following, in small-frame pixels
  const bright = createBrightener();
  const useRvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

  function tick() {
    if (!running) return;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (video.readyState >= 2 && vw && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      const t = performance.now();
      if (t - lastAt > KEEP_MS) last = null;
      const region = last && {
        x: last.originX - last.width * 0.2, y: last.originY - last.height * 0.2,
        w: last.width * 1.4, h: last.height * 1.4,
      };
      let frame = { size: null, box: null, clipped: false, score: 0, luma: 0, y: null };
      try {
        const small = bright.apply(video, vw, vh, region);
        frame.luma = small.luma;
        const res = detector.detectForVideo(small.canvas, t);
        const best = pickFace(res.detections, last);
        if (best) {
          const b = best.box, k = vw / small.w, m = 0.01 * Math.max(small.w, small.h);
          last = b; lastAt = t;
          frame.size = best.s / Math.sqrt(small.w * small.h);
          frame.score = best.score;
          frame.y = (b.originY + b.height / 2) / small.h;
          frame.clipped = b.originX <= m || b.originY <= m ||
            b.originX + b.width >= small.w - m || b.originY + b.height >= small.h - m;
          frame.box = { originX: b.originX * k, originY: b.originY * k, width: b.width * k, height: b.height * k };
        }
      } catch (err) {
        console.warn(err);
      }
      onFrame(t, frame);
    }
    schedule();
  }

  function schedule() {
    if (!running) return;
    if (useRvfc) video.requestVideoFrameCallback(tick);
    else requestAnimationFrame(tick);
  }

  schedule();
  return () => { running = false; };
}
