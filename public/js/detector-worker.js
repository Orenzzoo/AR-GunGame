/* Marker detection runs in this Web Worker so the camera view and HUD never stutter. */
importScripts('../vendor/cv.js', '../vendor/aruco.js', '../vendor/dict-4x4-32.js', 'config.js');

const detector = new AR.Detector({ dictionaryName: CFG.DICTIONARY, maxHammingDistance: 2 });
const VALID = (id) => (id >= 1 && id <= CFG.MAX_PLAYERS) || id === CFG.C4_MARKER;

function quadArea(c) {
  let a = 0;
  for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}

self.onmessage = (e) => {
  const { id, images } = e.data;
  const t0 = performance.now();
  const found = new Map();
  for (const im of images) {
    let markers;
    try {
      markers = detector.detect({ width: im.w, height: im.h, data: new Uint8ClampedArray(im.buf) });
    } catch (err) { markers = []; }
    for (const m of markers) {
      if (!VALID(m.id)) continue;
      // map back to full video coordinates
      const corners = m.corners.map(p => ({ x: im.ox + p.x * im.scale, y: im.oy + p.y * im.scale }));
      const area = quadArea(corners);
      const prev = found.get(m.id);
      if (!prev || area > prev.area) found.set(m.id, { id: m.id, corners, area, err: m.hammingDistance });
    }
  }
  self.postMessage({ id, markers: [...found.values()], ms: performance.now() - t0 });
};
