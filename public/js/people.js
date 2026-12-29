/*
 * Person detection with TensorFlow.js + COCO-SSD (lite MobileNet v2), all files served by the host:
 * works with no internet. Finds every person in the camera image so you can hit someone anywhere
 * on the body. Who it is gets decided in app.js (marker on that person, or shirt colour).
 */
(function () {
  const People = {
    ready: false, failed: false, loading: false, busy: false,
    boxes: [],        // [{x,y,w,h,score}] in VIDEO pixel coordinates
    t: 0,             // when boxes were measured (ms)
    ms: 0,            // last inference time
    model: null, backend: ''
  };
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.appendChild(s); });
  }

  People.load = async function () {
    if (People.ready || People.loading) return;
    People.loading = true;
    try {
      if (!window.tf) await loadScript('vendor/tf.min.js');
      if (!window.cocoSsd) await loadScript('vendor/coco-ssd.min.js');
      try { await tf.setBackend('webgl'); } catch (e) { await tf.setBackend('cpu'); }
      await tf.ready();
      People.backend = tf.getBackend();
      People.model = await cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: 'vendor/coco-ssd/model.json' });
      // warm-up so the first real shot is not slow
      canvas.width = 320; canvas.height = 180; ctx.fillRect(0, 0, 320, 180);
      await People.model.detect(canvas, 5, 0.5);
      People.ready = true;
    } catch (e) {
      console.warn('person detection unavailable', e);
      People.failed = true;
    }
    People.loading = false;
  };

  // Run on a small copy of the frame (the model works at 300x300 anyway: smaller upload = faster).
  People.detect = async function (video, width) {
    if (!People.ready || People.busy) return null;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return null;
    People.busy = true;
    const t0 = performance.now();
    try {
      const w = Math.min(width, vw), h = Math.round(vh * w / vw);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.drawImage(video, 0, 0, w, h);
      const k = vw / w;
      const preds = await People.model.detect(canvas, 12, 0.42);
      People.boxes = preds.filter(p => p.class === 'person').map(p => ({
        x: p.bbox[0] * k, y: p.bbox[1] * k, w: p.bbox[2] * k, h: p.bbox[3] * k, score: p.score
      }));
      People.t = Date.now();
      People.ms = performance.now() - t0;
      return People.boxes;
    } catch (e) {
      return null;
    } finally {
      People.busy = false;
    }
  };

  // Shirt colour of a person box: sample the chest area of the last frame and vote per colour.
  People.shirtColor = function (box, vw) {
    const k = canvas.width / vw;
    const x = Math.round((box.x + box.w * 0.3) * k), y = Math.round((box.y + box.h * 0.22) * k);
    const w = Math.max(2, Math.round(box.w * 0.4 * k)), h = Math.max(2, Math.round(box.h * 0.28 * k));
    if (x < 0 || y < 0 || x + w > canvas.width || y + h > canvas.height) return null;
    const d = ctx.getImageData(x, y, w, h).data;
    const votes = {};
    for (let i = 0; i < d.length; i += 8) {
      const c = classify(d[i], d[i + 1], d[i + 2]);
      votes[c] = (votes[c] || 0) + 1;
    }
    let best = null, n = 0, total = 0;
    for (const c in votes) { total += votes[c]; if (votes[c] > n) { n = votes[c]; best = c; } }
    return n / total >= 0.35 ? best : null;
  };

  function classify(r, g, b) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), v = max / 255, s = max ? (max - min) / max : 0;
    if (v < 0.22) return 'black';
    if (s < 0.22) return v > 0.72 ? 'white' : (v < 0.4 ? 'black' : 'gray');
    let hh;
    const dlt = max - min;
    if (max === r) hh = ((g - b) / dlt) % 6; else if (max === g) hh = (b - r) / dlt + 2; else hh = (r - g) / dlt + 4;
    hh = (hh * 60 + 360) % 360;
    if (hh < 15 || hh >= 340) return 'red';
    if (hh < 40) return 'orange';
    if (hh < 70) return 'yellow';
    if (hh < 165) return 'green';
    if (hh < 255) return 'blue';
    if (hh < 290) return 'purple';
    return 'pink';
  }
  People.classify = classify;

  People.COLORS = {
    none: { name: 'Not set', css: 'transparent' },
    red: { name: 'Red', css: '#e53935' }, orange: { name: 'Orange', css: '#fb8c00' }, yellow: { name: 'Yellow', css: '#fdd835' },
    green: { name: 'Green', css: '#43a047' }, blue: { name: 'Blue', css: '#1e88e5' }, purple: { name: 'Purple', css: '#8e24aa' },
    pink: { name: 'Pink', css: '#ec407a' }, white: { name: 'White', css: '#f5f5f5' }, gray: { name: 'Gray', css: '#9e9e9e' }, black: { name: 'Black', css: '#212121' }
  };

  window.People = People;
})();
