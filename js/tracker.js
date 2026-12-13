// Front camera + face detection. Everything runs on the phone: the model and
// the WebAssembly runtime are served from this app's own folder, so no frame
// and no request leaves the device.

import { FaceDetector } from '../vendor/mediapipe/vision_bundle.mjs';

const base = new URL('../', import.meta.url);
let detectorPromise = null;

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
        minDetectionConfidence: 0.5,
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

// Calls onFrame(t, size, box, clipped) for every new camera frame. size is the
// face's size as a share of the frame (rotation does not change it), or null;
// clipped says the face runs off the frame's edge.
export function track(video, detector, onFrame) {
  let running = true;
  let lastTime = -1;
  const useRvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

  function tick() {
    if (!running) return;
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      const t = performance.now();
      let best = null;
      try {
        const res = detector.detectForVideo(video, t);
        for (const det of res.detections) {
          const b = det.boundingBox;
          const s = Math.sqrt(b.width * b.height);
          if (!best || s > best.s) best = { s, box: b };
        }
      } catch (err) {
        console.warn(err);
      }
      const vw = video.videoWidth, vh = video.videoHeight;
      const frame = Math.sqrt(vw * vh) || 1;
      let clipped = false;
      if (best) {
        const b = best.box, m = 0.01 * Math.max(vw, vh);
        clipped = b.originX <= m || b.originY <= m || b.originX + b.width >= vw - m || b.originY + b.height >= vh - m;
      }
      onFrame(t, best ? best.s / frame : null, best ? best.box : null, clipped);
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
