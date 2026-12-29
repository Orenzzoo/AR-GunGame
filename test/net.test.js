'use strict';
/* Network smoke test: starts the real HTTPS server, two phones join over secure WebSocket and play a 1v1. */
const assert = require('assert');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const PORT = 9443;
const get = (p) => new Promise((res, rej) => https.get({ host: '127.0.0.1', port: PORT, path: p, rejectUnauthorized: false }, (r) => {
  let d = ''; r.on('data', c => { d += c; }); r.on('end', () => res({ status: r.statusCode, body: d }));
}).on('error', rej));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function phone(name) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`wss://127.0.0.1:${PORT}/ws`, { rejectUnauthorized: false });
    const ph = { ws, name, state: null, events: [], send: (o) => ws.send(JSON.stringify(o)) };
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'welcome') { ph.id = m.you; ph.slot = m.slot; resolve(ph); }
      if (m.t === 'state') ph.state = m;
      if (m.t === 'event') ph.events.push(m);
    });
    ws.on('open', () => ph.send({ t: 'hello', name }));
  });
}

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, PORT, HTTP_PORT: 9080 }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  srv.stdout.on('data', (d) => { out += d; });
  try {
    for (let i = 0; i < 100 && !out.includes('server is running'); i++) await sleep(100);
    assert.ok(out.includes('server is running'), 'server started');

    const idx = await get('/'); assert.strictEqual(idx.status, 200); assert.ok(idx.body.includes('AR Gun Game'));
    const mk = await get('/markers.html'); assert.strictEqual(mk.status, 200);
    const qr = await get('/qr.svg'); assert.ok(qr.body.startsWith('<svg'), 'join QR code');
    const bad = await get('/../server/game.js'); assert.notStrictEqual(bad.status, 200, 'no path traversal');

    const a = await phone('Alice'), b = await phone('Bob');
    a.send({ t: 'settings', settings: { mode: 'tdm', killLimitTdm: 1, spawnProtectSec: 0 } });
    await sleep(200);
    assert.notStrictEqual(a.state.players.find(p => p.id === a.id).team, b.state.players.find(p => p.id === b.id).team, '1v1 on opposite teams');
    a.send({ t: 'start' });
    await sleep(300);
    assert.strictEqual(b.state.phase, 'countdown', 'both phones see the countdown');
    await sleep(5000);
    assert.strictEqual(b.state.phase, 'live');
    a.send({ t: 'weapon', weapon: 'sniper' });
    await sleep(100);
    a.send({ t: 'shot', target: b.slot, range: 0.5 });
    await sleep(300);
    assert.ok(b.events.some(e => e.kind === 'hurt'), 'Bob felt the hit');
    assert.ok(a.events.some(e => e.kind === 'kill' && e.victim === b.id), 'kill in Alice feed');
    assert.strictEqual(b.state.phase, 'gameover');
    assert.strictEqual(b.state.winner, a.state.players.find(p => p.id === a.id).team);
    a.ws.close(); b.ws.close();
    console.log('  HTTPS pages, QR, WSS join, countdown sync, sniper kill over the network, game over  ✓');
    console.log('net.test OK');
  } finally {
    srv.kill();
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
