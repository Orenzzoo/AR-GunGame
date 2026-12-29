'use strict';
/*
 * Bots: fake players that join your server over the network. Good for trying the game alone.
 *   node test/bots.js 5                 -> 5 bots on https://localhost:8443
 *   node test/bots.js 5 https://192.168.43.1:8443
 * Bots shoot back now and then, the C4 carrier plants, defenders try to defuse.
 */
const WebSocket = require('ws');

const N = +process.argv[2] || 3;
const base = (process.argv[3] || 'https://localhost:8443').replace(/^http/, 'ws') + '/ws';
const NAMES = ['Viper', 'Ghost', 'Nova', 'Blaze', 'Echo', 'Rook', 'Kilo', 'Sable', 'Jinx', 'Onyx', 'Raven', 'Tango'];
const COLORS = ['blue', 'gray', 'black', 'red', 'green', 'white', 'yellow', 'purple', 'orange', 'pink'];
const rnd = (a, b) => a + Math.random() * (b - a);

function bot(i) {
  const name = 'BOT ' + NAMES[i % NAMES.length];
  const ws = new WebSocket(base, { rejectUnauthorized: false });
  let me = null, st = null, nextShot = 0, plantAt = 0, defuseAt = 0;
  const send = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
  ws.on('open', () => send({ t: 'hello', name, bot: true }));
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'welcome') { me = m.you; send({ t: 'setColor', color: COLORS[i % COLORS.length] }); console.log(`${name} joined as marker #${m.slot}, shirt ${COLORS[i % COLORS.length]}`); }
    if (m.t === 'state') st = m;
  });
  ws.on('close', () => { console.log(`${name} disconnected`); setTimeout(() => bot(i), 2000); });
  ws.on('error', (e) => console.log(`${name}: ${e.message}`));
  setInterval(() => {
    if (!st || !me || st.phase !== 'live') { plantAt = 0; defuseAt = 0; return; }
    const self = st.players.find(p => p.id === me);
    if (!self || !self.alive) return;
    const teams = st.settings.mode !== 'ffa';
    const t = Date.now();
    // shoot a random enemy now and then (bots are bad shots on purpose)
    if (t > nextShot) {
      nextShot = t + rnd(2500, 6000);
      const enemies = st.players.filter(p => p.id !== me && p.alive && (!teams || p.team !== self.team));
      if (enemies.length && Math.random() < 0.45) {
        const v = enemies[Math.floor(Math.random() * enemies.length)];
        send({ t: 'shot', target: v.slot, range: Math.random() });
      }
    }
    // bomb behaviour
    const b = st.bomb;
    if (st.settings.mode === 'bomb' && b) {
      if (b.state === 'carried' && b.carrierId === me) {
        if (!plantAt) { plantAt = t + rnd(15000, 40000); }
        else if (t > plantAt && plantAt > 0) { send({ t: 'plantStart' }); plantAt = -1; setTimeout(() => send({ t: 'plant' }), st.settings.plantSec * 1000 + 100); }
      }
      if (b.state === 'planted' && self.team !== st.attackers) {
        if (!defuseAt) defuseAt = t + rnd(5000, st.settings.bombTimerSec * 1500);
        else if (t > defuseAt && defuseAt > 0) { send({ t: 'defuseStart' }); defuseAt = -1; setTimeout(() => send({ t: 'defuse' }), st.settings.defuseSec * 1000 + 100); }
      }
    }
  }, 200);
}

for (let i = 0; i < N; i++) setTimeout(() => bot(i), i * 150);
