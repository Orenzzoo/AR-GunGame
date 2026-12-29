/* All sounds are synthesized with WebAudio: no audio files to download, tiny and fast. */
(function () {
  let ctx = null, master = null, noise = null;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
    const len = ctx.sampleRate * 1.5;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }

  function noiseHit({ dur = 0.15, freq = 1800, q = 0.8, peak = 1, type = 'lowpass', delay = 0 }) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, 0.003, peak, dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  function tone({ freq = 440, to = null, dur = 0.12, type = 'square', peak = 0.25, delay = 0 }) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain(); env(g, t, 0.005, peak, dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  const SFX = {
    init,
    shot(weapon) {
      switch (weapon) {
        case 'pistol': noiseHit({ dur: 0.12, freq: 2500, peak: 0.9 }); tone({ freq: 180, to: 60, dur: 0.08, type: 'sine', peak: 0.5 }); break;
        case 'rifle': noiseHit({ dur: 0.09, freq: 3200, peak: 0.8 }); tone({ freq: 150, to: 50, dur: 0.06, type: 'sine', peak: 0.45 }); break;
        case 'shotgun': noiseHit({ dur: 0.35, freq: 1200, peak: 1 }); tone({ freq: 110, to: 35, dur: 0.2, type: 'sine', peak: 0.7 }); break;
        case 'sniper': noiseHit({ dur: 0.5, freq: 1600, peak: 1 }); tone({ freq: 90, to: 30, dur: 0.35, type: 'sine', peak: 0.8 }); noiseHit({ dur: 0.6, freq: 500, peak: 0.25, delay: 0.08 }); break;
      }
    },
    empty() { tone({ freq: 1800, dur: 0.03, type: 'square', peak: 0.12 }); },
    reload() { tone({ freq: 700, dur: 0.04, peak: 0.15 }); tone({ freq: 500, dur: 0.05, peak: 0.15, delay: 0.25 }); noiseHit({ dur: 0.05, freq: 4000, peak: 0.3, type: 'highpass', delay: 0.5 }); },
    hit() { tone({ freq: 1400, dur: 0.05, type: 'triangle', peak: 0.35 }); },
    kill() { tone({ freq: 880, dur: 0.08, type: 'triangle', peak: 0.35 }); tone({ freq: 1320, dur: 0.14, type: 'triangle', peak: 0.35, delay: 0.08 }); },
    hurt() { noiseHit({ dur: 0.2, freq: 400, peak: 0.8 }); tone({ freq: 120, to: 60, dur: 0.15, type: 'sawtooth', peak: 0.2 }); },
    deny() { tone({ freq: 220, dur: 0.12, type: 'square', peak: 0.15 }); },
    beep(high) { tone({ freq: high ? 2400 : 1900, dur: 0.07, type: 'sine', peak: 0.3 }); },
    planted() { [0, 0.12, 0.24].forEach((d, i) => tone({ freq: 900 + i * 300, dur: 0.1, type: 'square', peak: 0.2, delay: d })); },
    defused() { tone({ freq: 600, to: 1200, dur: 0.4, type: 'triangle', peak: 0.3 }); },
    explosion() { noiseHit({ dur: 1.4, freq: 600, peak: 1 }); tone({ freq: 70, to: 25, dur: 1.2, type: 'sine', peak: 0.9 }); },
    tick() { tone({ freq: 1200, dur: 0.03, type: 'square', peak: 0.1 }); },
    go() { tone({ freq: 660, dur: 0.12, peak: 0.25 }); tone({ freq: 990, dur: 0.25, peak: 0.25, delay: 0.13 }); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.18, type: 'triangle', peak: 0.3, delay: i * 0.12 })); },
    lose() { [392, 330, 262].forEach((f, i) => tone({ freq: f, dur: 0.25, type: 'triangle', peak: 0.3, delay: i * 0.18 })); }
  };

  window.SFX = SFX;
})();
