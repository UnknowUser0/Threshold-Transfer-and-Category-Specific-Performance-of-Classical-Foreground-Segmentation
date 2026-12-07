// Classical foreground segmentation demo — mirrors final_studies/core.py (FrozenMotion) for MOG2, frame_diff, farneback.
// KNN is not exposed by OpenCV.js, so it is omitted.
const WIDTH = 320;
const FROZEN = { mog2: { history: 500, varThreshold: 25, detectShadows: true }, frame_diff: { thr: 5 }, farneback: { flowThr: 1.0, magScale: 32 } };

const $ = (id) => document.getElementById(id);
const vid = $('vid'), runBtn = $('run'), stopBtn = $('stop'), statusEl = $('status'), bar = $('bar').firstElementChild;
const cIn = $('cIn'), cOv = $('cOv'), cMask = $('cMask');
const grab = document.createElement('canvas');

let cvReady = false, running = false, objectUrl = null, hasVideo = false, sampleMode = false;

// Procedural synthetic clip: static noisy gradient + two moving rectangles (not CDnet2014 data).
let seed = 12345;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function drawSample(ctx, i) {
  const w = WIDTH, h = 240, img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4, n = (rnd() + rnd() + rnd() - 1.5) * 6;
    d[p] = 60 + x * 0.2 + n; d[p + 1] = 90 + y * 0.15 + n; d[p + 2] = 110 + n; d[p + 3] = 255;
  }
  const box = (x0, y0, bw, bh, r, g, b) => {
    for (let y = y0; y < y0 + bh; y++) for (let x = Math.max(0, x0); x < Math.min(w, x0 + bw); x++) {
      const p = (y * w + x) * 4; d[p] = r; d[p + 1] = g; d[p + 2] = b;
    }
  };
  box(20 + i * 2, 100, 40, 50, 220, 60, 60);
  box(290 - i * 2, 40, 30, 40, 240, 240, 80);
  ctx.putImageData(img, 0, 0);
}

function setStatus(t) { statusEl.textContent = t; }

async function initCV() {
  try {
    let c = window.cv;
    if (c && typeof c.then === 'function') c = await c;
    else if (c && !c.Mat) await new Promise((r) => { c.onRuntimeInitialized = r; });
    window.cv = c;
    cvReady = true;
    runBtn.textContent = 'Run';
    runBtn.disabled = !hasVideo;
    setStatus(hasVideo ? 'Ready.' : 'OpenCV ready. Choose a video or use the synthetic sample.');
  } catch (e) { setStatus('Failed to load OpenCV.js: ' + e); }
}
const s = document.createElement('script');
s.src = 'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@5.0.0-release.1/dist/opencv.js';
s.integrity = 'sha384-16eddoZUbhJFP+dmyqNO/+vH8UdDOg8MJo+zi1NSy2clHxpKiQaoSQWtQnPHzYvc'; s.crossOrigin = 'anonymous';
s.async = true; s.onload = initCV; s.onerror = () => setStatus('Could not load OpenCV.js from the CDN (check your connection or ad-blocker).');
document.head.appendChild(s);

function loadVideo(url, label) {
  sampleMode = false;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = url.startsWith('blob:') ? url : null;
  vid.src = url;
  vid.onloadedmetadata = () => {
    hasVideo = true;
    const h = Math.max(2, Math.round(vid.videoHeight * WIDTH / vid.videoWidth / 2) * 2);
    for (const c of [grab, cIn, cOv, cMask]) { c.width = WIDTH; c.height = h; }
    runBtn.disabled = !cvReady;
    setStatus(`${label} loaded (${vid.videoWidth}×${vid.videoHeight}, ${vid.duration.toFixed(1)} s).` + (cvReady ? ' Press Run.' : ''));
  };
  vid.onerror = () => setStatus('This browser cannot decode that video. Try an MP4 (H.264) or WebM file.');
}
$('file').onchange = (e) => { const f = e.target.files[0]; if (f) loadVideo(URL.createObjectURL(f), f.name); };
$('sample').onclick = () => {
  sampleMode = true; hasVideo = true;
  for (const c of [grab, cIn, cOv, cMask]) { c.width = WIDTH; c.height = 240; }
  runBtn.disabled = !cvReady;
  setStatus('Synthetic sample ready (120 frames, 320×240).' + (cvReady ? ' Press Run.' : ''));
};
$('nf').oninput = (e) => { $('nfLabel').textContent = e.target.value; };
stopBtn.onclick = () => { running = false; };

function makeSegmenter(method) {
  const kOpen = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3));
  const kClose = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7));
  let bg = null, prev = null;
  if (method === 'mog2') bg = new cv.BackgroundSubtractorMOG2(FROZEN.mog2.history, FROZEN.mog2.varThreshold, FROZEN.mog2.detectShadows);

  function process(rgba) {
    const rgb = new cv.Mat(), blur = new cv.Mat(); let mask = new cv.Mat();
    cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
    cv.GaussianBlur(rgb, blur, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
    let ok = true;
    if (bg) {
      const fg = new cv.Mat();
      bg.apply(blur, fg);
      cv.threshold(fg, mask, 254, 255, cv.THRESH_BINARY);   // keep 255 only; shadows (127) dropped
      fg.delete();
    } else {
      const gray = new cv.Mat();
      cv.cvtColor(blur, gray, cv.COLOR_RGB2GRAY);
      if (!prev) { ok = false; }
      else if (method === 'frame_diff') {
        const d = new cv.Mat();
        cv.absdiff(gray, prev, d);
        cv.threshold(d, mask, FROZEN.frame_diff.thr, 255, cv.THRESH_BINARY);
        d.delete();
      } else {
        const flow = new cv.Mat(), ch = new cv.MatVector(), mag = new cv.Mat(), str = new cv.Mat();
        cv.calcOpticalFlowFarneback(prev, gray, flow, 0.5, 3, 15, 3, 5, 1.2, 0);
        cv.split(flow, ch);
        cv.magnitude(ch.get(0), ch.get(1), mag);
        mag.convertTo(str, cv.CV_8U, FROZEN.farneback.magScale);   // saturates at 255
        cv.threshold(str, mask, FROZEN.farneback.flowThr * FROZEN.farneback.magScale, 255, cv.THRESH_BINARY);
        flow.delete(); ch.delete(); mag.delete(); str.delete();
      }
      if (prev) prev.delete();
      prev = gray;
    }
    if (!ok) { mask.delete(); mask = cv.Mat.zeros(rgba.rows, rgba.cols, cv.CV_8UC1); }
    else {
      cv.morphologyEx(mask, mask, cv.MORPH_OPEN, kOpen);
      cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kClose);
    }
    rgb.delete(); blur.delete();
    return mask;
  }
  function dispose() { if (bg) bg.delete(); if (prev) prev.delete(); kOpen.delete(); kClose.delete(); }
  return { process, dispose };
}

function show(rgba, mask) {
  const w = WIDTH, h = grab.height;
  cIn.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.data), w, h), 0, 0);
  const ov = new Uint8ClampedArray(rgba.data), mk = new Uint8ClampedArray(w * h * 4);
  const m = mask.data; let n = 0;
  for (let i = 0, p = 0; i < m.length; i++, p += 4) {
    const on = m[i] === 255;
    if (on) { n++; ov[p] = ov[p] * 0.4 + 255 * 0.6; ov[p + 1] *= 0.4; ov[p + 2] *= 0.4; }
    mk[p] = mk[p + 1] = mk[p + 2] = on ? 255 : 0; mk[p + 3] = 255;
  }
  cOv.getContext('2d').putImageData(new ImageData(ov, w, h), 0, 0);
  cMask.getContext('2d').putImageData(new ImageData(mk, w, h), 0, 0);
  return n / m.length;
}

runBtn.onclick = async () => {
  if (!cvReady || !hasVideo || running) return;
  running = true; runBtn.disabled = true; stopBtn.disabled = false;
  const method = $('method').value, maxFrames = +$('nf').value;
  const seg = makeSegmenter(method);
  const ctx = grab.getContext('2d', { willReadFrequently: true });
  let done = 0, fgSum = 0;
  seed = 12345;
  if (!sampleMode) {
    vid.currentTime = 0; vid.playbackRate = 1;
    try { await vid.play(); } catch (e) { setStatus('Playback was blocked: ' + e); running = false; }
  }

  await new Promise((resolve) => {
    const finish = () => resolve();
    vid.onended = finish;
    const tick = () => {
      if (!running || done >= maxFrames || (sampleMode ? done >= 120 : vid.ended)) return finish();
      if (sampleMode) drawSample(ctx, done); else ctx.drawImage(vid, 0, 0, WIDTH, grab.height);
      const img = ctx.getImageData(0, 0, WIDTH, grab.height);
      const rgba = cv.matFromImageData(img);
      const mask = seg.process(rgba);
      fgSum += show(rgba, mask); done++;
      rgba.delete(); mask.delete();
      bar.style.width = (100 * done / maxFrames) + '%';
      setStatus(`Frame ${done}/${maxFrames} — mean foreground ${(100 * fgSum / done).toFixed(1)}%`);
      schedule();
    };
    const schedule = () => sampleMode ? setTimeout(tick, 40) : ('requestVideoFrameCallback' in vid) ? vid.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    schedule();
  });

  vid.pause(); seg.dispose();
  setStatus(`Done: ${done} frames, mean foreground ${(done ? 100 * fgSum / done : 0).toFixed(1)}%. The first frames are model warm-up.`);
  window.__demoResult = { done, meanFg: done ? fgSum / done : 0, method };
  running = false; runBtn.disabled = false; stopBtn.disabled = true;
};
