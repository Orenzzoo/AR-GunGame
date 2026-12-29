'use strict';
/* Renders game markers into fake camera frames (scaled, rotated, tilted, noisy) and checks the detector reads them. */
const assert = require('assert');
const CFG = require('../public/js/config.js');
const CV = require('../public/vendor/cv.js').CV; global.CV = CV;
const AR = require('../public/vendor/aruco.js').AR; global.AR = AR;
require('../public/vendor/dict-4x4-32.js');

const dict = new AR.Dictionary(CFG.DICTIONARY);
const detector = new AR.Detector({ dictionaryName: CFG.DICTIONARY, maxHammingDistance: 2 });

// Render: background grey noise, marker (8x8 cells incl. quiet zone) with rotation + perspective-ish shear.
function render(W, H, id, cx, cy, size, angle, shear, noiseAmp, brightness = 1) {
  const data = new Uint8ClampedArray(W * H * 4);
  const b = dict.codeList[id];
  const cos = Math.cos(-angle), sin = Math.sin(-angle);
  const cell = size / 6; // size = black square side
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 110 + 40 * Math.sin(x * 0.05) * Math.cos(y * 0.07); // busy background
    // inverse transform into marker space
    let dx = x - cx, dy = y - cy;
    let u = dx * cos - dy * sin, w = dx * sin + dy * cos;
    u = u - shear * w;
    const gx = Math.floor(u / cell + 4), gy = Math.floor(w / cell + 4); // 0..7 grid incl quiet zone
    if (gx >= 0 && gx < 8 && gy >= 0 && gy < 8) {
      if (gx === 0 || gy === 0 || gx === 7 || gy === 7) v = 235;
      else if (gx === 1 || gy === 1 || gx === 6 || gy === 6) v = 25;
      else v = b[(gy - 2) * 4 + (gx - 2)] === '1' ? 235 : 25;
    }
    v = v * brightness + (Math.random() - 0.5) * noiseAmp;
    const i = (y * W + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}

let pass = 0, fail = 0;
const cases = [];
for (const id of [1, 2, 5, 7, 10, 13, 16, 20, CFG.C4_MARKER]) {
  for (const size of [16, 24, 40, 90]) {
    for (const angle of [0, 0.5, 2.4]) cases.push({ id, size, angle, shear: 0.15, noise: 30 });
  }
}
cases.push({ id: 3, size: 60, angle: 0.3, shear: 0.4, noise: 50, brightness: 0.5 }); // dim room, tilted
cases.push({ id: 4, size: 60, angle: 1.2, shear: 0.0, noise: 20, brightness: 1.2 });  // bright sun

for (const c of cases) {
  const img = render(320, 240, c.id, 160, 120, c.size, c.angle, c.shear, c.noise, c.brightness);
  const found = detector.detect(img);
  const ok = found.some(m => m.id === c.id);
  const wrong = found.filter(m => m.id !== c.id);
  if (ok && !wrong.length) pass++; else { fail++; console.log('  MISS', JSON.stringify(c), 'got', found.map(m => m.id)); }
}

// False positives on marker-free noise frames
let fp = 0;
for (let i = 0; i < 20; i++) {
  const img = render(320, 240, 1, -999, -999, 10, 0, 0, 80);
  fp += detector.detect(img).length;
}

// Speed on a 480x360 frame
const big = render(480, 360, 9, 240, 180, 50, 0.3, 0.1, 30);
const t0 = process.hrtime.bigint();
for (let i = 0; i < 20; i++) detector.detect(big);
const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 20;

console.log(`detect: ${pass}/${cases.length} frames read correctly, ${fp} false positives in 20 noise frames, ${ms.toFixed(1)} ms per 480x360 frame (desktop CPU)`);
assert.strictEqual(fp, 0, 'false positives');
assert.ok(pass / cases.length >= 0.9, 'detection rate below 90%');
console.log('detect.test OK');
