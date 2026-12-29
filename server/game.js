'use strict';
/*
 * Server-authoritative game logic. The phones only report "I shot marker #N" or
 * "I held the plant button on the C4 card for 4 s"; the server decides damage,
 * kills, rounds and wins, so every phone sees the same game.
 */
const crypto = require('crypto');
const CFG = require('../public/js/config.js');

const now = () => Date.now();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randomPick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const COLORS = ['none', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'white', 'gray', 'black'];

class Game {
  constructor(opts = {}) {
    this.players = new Map();      // id -> player
    this.sockets = new Map();      // id -> send function
    this.settings = { ...CFG.DEFAULT_SETTINGS, ...(opts.settings || {}) };
    this.hostId = null;
    this.phase = 'lobby';          // lobby | countdown | prep | live | roundEnd | gameover
    this.phaseEndsAt = 0;
    this.teamScore = { A: 0, B: 0 };   // TDM kills
    this.roundScore = { A: 0, B: 0 };  // bomb rounds won
    this.round = 0;
    this.attackers = 'A';
    this.bomb = null;
    this.lastRound = null;         // { winner, reason }
    this.winner = null;
    this.dirty = true;
    this.lastBroadcast = 0;
    this.log = opts.log || (() => {});
    this.tickTimer = setInterval(() => this.tick(), 100);
  }

  stop() { clearInterval(this.tickTimer); }

  /* ---------- connections ---------- */

  connect(send) {
    const tempId = crypto.randomBytes(6).toString('hex');
    return { tempId, send };
  }

  hello(conn, msg) {
    const name = String(msg.name || 'Player').replace(/[<>]/g, '').trim().slice(0, 16) || 'Player';
    let p = null;
    if (msg.token) for (const q of this.players.values()) if (q.token === msg.token) p = q;
    if (!p) {
      const slot = this.freeSlot();
      if (slot === null) { conn.send({ t: 'error', text: 'Game is full (20 players).' }); return null; }
      p = {
        id: crypto.randomBytes(4).toString('hex'),
        token: crypto.randomBytes(12).toString('hex'),
        name, slot, team: this.smallerTeam(),
        hp: CFG.HP, alive: this.phase === 'lobby', kills: 0, deaths: 0, plants: 0, defuses: 0,
        weapon: this.settings.allowedWeapons[0], connected: true, color: 'none',
        respawnAt: 0, protectedUntil: 0, lastShotAt: 0,
        plantStartAt: 0, defuseStartAt: 0, lastSeen: now()
      };
      // Joining mid-game: wait for the next respawn / round.
      if (this.phase !== 'lobby') { p.alive = false; p.respawnAt = this.settings.mode === 'bomb' ? 0 : now() + 3000; }
      this.players.set(p.id, p);
      this.log(`+ ${name} joined as marker #${slot}`);
    } else {
      p.name = name;
      p.connected = true;
      this.log(`~ ${name} reconnected (marker #${p.slot})`);
    }
    p.lastSeen = now();
    this.sockets.set(p.id, conn.send);
    p.bot = !!msg.bot;
    const host = this.players.get(this.hostId);
    // a real player always takes the host role from a bot
    if (!host || !host.connected || (host.bot && !p.bot)) this.hostId = p.id;
    conn.send({ t: 'welcome', you: p.id, token: p.token, slot: p.slot });
    this.dirty = true;
    return p.id;
  }

  disconnect(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false;
    p.lastSeen = now();
    this.sockets.delete(id);
    if (this.hostId === id) {
      const next = [...this.players.values()].find(q => q.connected && !q.bot) || [...this.players.values()].find(q => q.connected);
      this.hostId = next ? next.id : null;
    }
    this.dirty = true;
  }

  freeSlot() {
    const used = new Set([...this.players.values()].map(p => p.slot));
    for (let s = 1; s <= CFG.MAX_PLAYERS; s++) if (!used.has(s)) return s;
    return null;
  }

  smallerTeam() {
    let a = 0, b = 0;
    for (const p of this.players.values()) { if (p.team === 'A') a++; else if (p.team === 'B') b++; }
    return a <= b ? 'A' : 'B';
  }

  /* ---------- messages ---------- */

  handle(id, msg) {
    const p = this.players.get(id);
    if (!p || !msg || typeof msg.t !== 'string') return;
    p.lastSeen = now();
    const isHost = id === this.hostId;
    switch (msg.t) {
      case 'ping': this.sendTo(id, { t: 'pong', c: msg.c, s: now() }); return;
      case 'setName': p.name = String(msg.name || '').replace(/[<>]/g, '').trim().slice(0, 16) || p.name; break;
      case 'setTeam':
        if (this.phase === 'lobby' && (msg.team === 'A' || msg.team === 'B')) p.team = msg.team;
        break;
      case 'setSlot': {          // pick a different marker number in the lobby
        const s = msg.slot | 0;
        if (this.phase === 'lobby' && s >= 1 && s <= CFG.MAX_PLAYERS &&
            ![...this.players.values()].some(q => q.slot === s)) p.slot = s;
        break;
      }
      case 'setColor':
        if (COLORS.includes(msg.color)) p.color = msg.color;
        break;
      case 'settings': if (isHost && this.phase === 'lobby') this.applySettings(msg.settings || {}); break;
      case 'shuffle': if (isHost && this.phase === 'lobby') this.shuffleTeams(); break;
      case 'kick': if (isHost && msg.id && msg.id !== id) { this.players.delete(msg.id); this.sendTo(msg.id, { t: 'kicked' }); this.sockets.delete(msg.id); } break;
      case 'makeHost': if (isHost && this.players.has(msg.id)) this.hostId = msg.id; break;
      case 'start': if (isHost && (this.phase === 'lobby' || this.phase === 'gameover')) this.start(); break;
      case 'toLobby': if (isHost) this.toLobby(); break;
      case 'weapon':
        if (this.settings.allowedWeapons.includes(msg.weapon)) p.weapon = msg.weapon;
        break;
      case 'shot': this.onShot(p, msg); return;
      case 'plantStart': this.onPlantStart(p); return;
      case 'plantCancel': p.plantStartAt = 0; return;
      case 'plant': this.onPlant(p); return;
      case 'defuseStart': this.onDefuseStart(p); return;
      case 'defuseCancel': this.onDefuseCancel(p); return;
      case 'defuse': this.onDefuse(p); return;
      default: return;
    }
    this.dirty = true;
  }

  applySettings(s) {
    const d = CFG.DEFAULT_SETTINGS, out = this.settings;
    if (CFG.MODES[s.mode]) out.mode = s.mode;
    const num = (k, lo, hi) => { if (s[k] != null && !isNaN(+s[k])) out[k] = clamp(Math.round(+s[k]), lo, hi); };
    num('killLimitFfa', 1, 200); num('killLimitTdm', 1, 500); num('timeLimitMin', 1, 60);
    num('respawnSec', 0, 60); num('spawnProtectSec', 0, 15);
    num('roundsToWin', 1, 16); num('roundTimeSec', 30, 900); num('prepSec', 0, 120);
    num('bombTimerSec', 10, 180); num('plantSec', 1, 15); num('defuseSec', 1, 20);
    if (typeof s.friendlyFire === 'boolean') out.friendlyFire = s.friendlyFire;
    if (Array.isArray(s.allowedWeapons)) {
      const w = s.allowedWeapons.filter(x => CFG.WEAPONS[x]);
      out.allowedWeapons = w.length ? w : d.allowedWeapons.slice();
    }
    for (const p of this.players.values()) if (!out.allowedWeapons.includes(p.weapon)) p.weapon = out.allowedWeapons[0];
  }

  shuffleTeams() {
    const list = [...this.players.values()].filter(p => p.connected);
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    list.forEach((p, i) => { p.team = i % 2 === 0 ? 'A' : 'B'; });
  }

  /* ---------- flow ---------- */

  teamMode() { return CFG.MODES[this.settings.mode].teams; }
  active() { return [...this.players.values()].filter(p => p.connected || this.phase !== 'lobby'); }

  canStart() {
    const ps = [...this.players.values()].filter(p => p.connected);
    if (ps.length < 1) return 'No players.';
    if (this.teamMode()) {
      const a = ps.filter(p => p.team === 'A').length, b = ps.filter(p => p.team === 'B').length;
      if (!a || !b) return 'Both teams need at least one player.';
    }
    return null;
  }

  start() {
    const why = this.canStart();
    if (why) { this.broadcastEvent({ kind: 'msg', text: why }); return; }
    // drop players who left in the lobby
    for (const [id, p] of this.players) if (!p.connected) this.players.delete(id);
    for (const p of this.players.values()) Object.assign(p, { kills: 0, deaths: 0, plants: 0, defuses: 0 });
    this.teamScore = { A: 0, B: 0 };
    this.roundScore = { A: 0, B: 0 };
    this.round = 0;
    this.winner = null;
    this.lastRound = null;
    this.attackers = Math.random() < 0.5 ? 'A' : 'B';
    if (this.settings.mode === 'bomb') {
      this.startRound();
    } else {
      this.resetAllAlive();
      this.setPhase('countdown', 5);
    }
    this.log(`> game started: ${this.settings.mode}`);
  }

  toLobby() {
    this.phase = 'lobby';
    this.phaseEndsAt = 0;
    this.bomb = null;
    for (const p of this.players.values()) { p.alive = true; p.hp = CFG.HP; p.respawnAt = 0; }
    this.dirty = true;
  }

  resetAllAlive() {
    const t = now();
    for (const p of this.players.values()) {
      p.alive = true; p.hp = CFG.HP; p.respawnAt = 0; p.plantStartAt = 0; p.defuseStartAt = 0;
      p.protectedUntil = t + this.settings.spawnProtectSec * 1000;
    }
  }

  setPhase(phase, seconds) {
    this.phase = phase;
    this.phaseEndsAt = seconds ? now() + seconds * 1000 : 0;
    this.dirty = true;
    this.broadcastEvent({ kind: 'phase', phase });
  }

  halfRound() { return this.settings.roundsToWin - 1; } // swap sides after this many rounds

  startRound() {
    this.round += 1;
    if (this.round === this.halfRound() + 1 && this.round > 1) {
      this.attackers = this.attackers === 'A' ? 'B' : 'A';
      this.broadcastEvent({ kind: 'msg', text: 'Half time: sides switch!' });
    }
    this.resetAllAlive();
    for (const p of this.players.values()) p.protectedUntil = 0;
    const atk = [...this.players.values()].filter(p => p.team === this.attackers);
    const carrier = atk.length ? randomPick(atk) : null;
    this.bomb = { state: 'carried', carrierId: carrier ? carrier.id : null, plantedAt: 0, explodesAt: 0, planterId: null, defusingBy: null };
    this.setPhase('prep', this.settings.prepSec);
    if (carrier) this.sendTo(carrier.id, { t: 'event', kind: 'bombYou' });
  }

  endRound(winner, reason) {
    if (this.phase === 'roundEnd' || this.phase === 'gameover') return;
    this.roundScore[winner] += 1;
    this.lastRound = { winner, reason };
    this.broadcastEvent({ kind: 'roundEnd', winner, reason });
    this.log(`> round ${this.round}: ${winner} wins (${reason})`);
    if (this.roundScore[winner] >= this.settings.roundsToWin) {
      this.gameOver(winner);
    } else {
      this.setPhase('roundEnd', 7);
    }
  }

  gameOver(winner) {
    this.winner = winner;
    this.bomb = this.settings.mode === 'bomb' ? this.bomb : null;
    this.setPhase('gameover', 0);
    this.broadcastEvent({ kind: 'gameOver', winner });
    this.log(`> game over, winner: ${winner}`);
  }

  /* ---------- combat ---------- */

  onShot(p, msg) {
    if (this.phase !== 'live' || !p.alive) return;
    const w = CFG.WEAPONS[p.weapon];
    const t = now();
    if (t - p.lastShotAt < w.intervalMs * 0.7) return; // rate limit
    p.lastShotAt = t;
    p.protectedUntil = 0; // shooting ends your own spawn protection
    const slot = msg.target | 0;
    if (!slot) return;
    const v = [...this.players.values()].find(q => q.slot === slot);
    if (!v || v.id === p.id || !v.alive) return;
    if (this.teamMode() && v.team === p.team && !this.settings.friendlyFire) {
      this.sendTo(p.id, { t: 'event', kind: 'friendly', victim: v.id }); return;
    }
    if (v.protectedUntil > t) { this.sendTo(p.id, { t: 'event', kind: 'protected', victim: v.id }); return; }
    const close = clamp(+msg.range || 0, 0, 1);
    const dmg = Math.round(w.spread ? w.minDmg + (w.dmg - w.minDmg) * close : w.dmg);
    v.hp = Math.max(0, v.hp - dmg);
    this.sendTo(p.id, { t: 'event', kind: 'hit', victim: v.id, dmg, hp: v.hp });
    this.sendTo(v.id, { t: 'event', kind: 'hurt', shooter: p.id, dmg, hp: v.hp });
    if (v.hp <= 0) this.kill(p, v, p.weapon);
    this.dirty = true;
  }

  kill(killer, victim, weapon) {
    victim.alive = false;
    victim.hp = 0;
    victim.deaths += 1;
    victim.plantStartAt = 0;
    if (killer) killer.kills += 1;
    this.broadcastEvent({ kind: 'kill', killer: killer && killer.id, victim: victim.id, weapon });
    const mode = this.settings.mode;
    if (mode === 'bomb') {
      if (this.bomb && this.bomb.defusingBy === victim.id) this.bomb.defusingBy = null;
      if (this.bomb && this.bomb.state === 'carried' && this.bomb.carrierId === victim.id) {
        const atk = [...this.players.values()].filter(q => q.team === this.attackers && q.alive);
        if (atk.length) {
          const next = randomPick(atk);
          this.bomb.carrierId = next.id;
          this.sendTo(next.id, { t: 'event', kind: 'bombYou', from: victim.id });
          for (const q of atk) if (q.id !== next.id) this.sendTo(q.id, { t: 'event', kind: 'msg', text: `${next.name} now has the C4. Grab the card from ${victim.name}!` });
        } else this.bomb.carrierId = null;
      }
      this.checkRound();
    } else {
      victim.respawnAt = now() + this.settings.respawnSec * 1000;
      if (killer) {
        if (mode === 'tdm') {
          this.teamScore[killer.team] += 1;
          if (this.teamScore[killer.team] >= this.settings.killLimitTdm) this.gameOver(killer.team);
        } else if (killer.kills >= this.settings.killLimitFfa) this.gameOver(killer.id);
      }
    }
  }

  /* ---------- C4 ---------- */

  onPlantStart(p) {
    if (this.phase !== 'live' || !p.alive || !this.bomb || this.bomb.state !== 'carried' || this.bomb.carrierId !== p.id) return;
    p.plantStartAt = now();
  }

  onPlant(p) {
    const b = this.bomb;
    if (this.phase !== 'live' || !p.alive || !b || b.state !== 'carried' || b.carrierId !== p.id) return;
    if (!p.plantStartAt || now() - p.plantStartAt < this.settings.plantSec * 1000 - 400) return;
    b.state = 'planted';
    b.plantedAt = now();
    b.explodesAt = b.plantedAt + this.settings.bombTimerSec * 1000;
    b.planterId = p.id;
    p.plants += 1;
    p.plantStartAt = 0;
    this.broadcastEvent({ kind: 'planted', by: p.id });
    this.log(`> C4 planted by ${p.name}`);
    this.dirty = true;
  }

  onDefuseStart(p) {
    const b = this.bomb;
    if (this.phase !== 'live' || !p.alive || !b || b.state !== 'planted' || p.team === this.attackers) return;
    p.defuseStartAt = now();
    b.defusingBy = p.id;
    this.broadcastEvent({ kind: 'defusing', by: p.id });
    this.dirty = true;
  }

  onDefuseCancel(p) {
    p.defuseStartAt = 0;
    if (this.bomb && this.bomb.defusingBy === p.id) { this.bomb.defusingBy = null; this.dirty = true; }
  }

  onDefuse(p) {
    const b = this.bomb;
    if (this.phase !== 'live' || !p.alive || !b || b.state !== 'planted' || p.team === this.attackers) return;
    if (!p.defuseStartAt || now() - p.defuseStartAt < this.settings.defuseSec * 1000 - 400) return;
    if (now() >= b.explodesAt) return;
    b.state = 'defused';
    b.defusingBy = null;
    p.defuses += 1;
    this.broadcastEvent({ kind: 'defused', by: p.id });
    this.endRound(p.team, 'defused');
  }

  checkRound() {
    if (this.phase !== 'live' || this.settings.mode !== 'bomb') return;
    const def = this.attackers === 'A' ? 'B' : 'A';
    const alive = (team) => [...this.players.values()].some(q => q.team === team && q.alive);
    const b = this.bomb;
    if (b && b.state === 'planted') {
      if (now() >= b.explodesAt) { b.state = 'exploded'; this.broadcastEvent({ kind: 'exploded' }); return this.endRound(this.attackers, 'exploded'); }
      if (!alive(def)) return this.endRound(this.attackers, 'eliminated');
      return;
    }
    if (!alive(this.attackers)) return this.endRound(def, 'eliminated');
    if (!alive(def)) return this.endRound(this.attackers, 'eliminated');
    if (now() >= this.phaseEndsAt) return this.endRound(def, 'time');
  }

  /* ---------- tick ---------- */

  tick() {
    const t = now();
    // forget lobby players who left more than 30 s ago
    if (this.phase === 'lobby') {
      for (const [id, p] of this.players) if (!p.connected && t - p.lastSeen > 30000) { this.players.delete(id); this.dirty = true; }
    }
    switch (this.phase) {
      case 'countdown':
        if (t >= this.phaseEndsAt) { this.resetAllAlive(); this.setPhase('live', this.settings.timeLimitMin * 60); }
        break;
      case 'live':
        if (this.settings.mode === 'bomb') { this.checkRound(); break; }
        for (const p of this.players.values()) {
          if (!p.alive && p.respawnAt && t >= p.respawnAt) {
            p.alive = true; p.hp = CFG.HP; p.respawnAt = 0;
            p.protectedUntil = t + this.settings.spawnProtectSec * 1000;
            this.sendTo(p.id, { t: 'event', kind: 'respawn' });
            this.dirty = true;
          }
        }
        if (t >= this.phaseEndsAt) this.gameOver(this.leader());
        break;
      case 'prep':
        if (t >= this.phaseEndsAt) this.setPhase('live', this.settings.roundTimeSec);
        break;
      case 'roundEnd':
        if (t >= this.phaseEndsAt) this.startRound();
        break;
    }
    if (this.dirty && t - this.lastBroadcast > 80) this.broadcastState();
    else if (t - this.lastBroadcast > 1000) this.broadcastState();
  }

  leader() {
    if (this.settings.mode === 'tdm') {
      return this.teamScore.A === this.teamScore.B ? 'draw' : (this.teamScore.A > this.teamScore.B ? 'A' : 'B');
    }
    const ps = [...this.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    if (!ps.length) return 'draw';
    if (ps[1] && ps[1].kills === ps[0].kills && ps[1].deaths === ps[0].deaths) return 'draw';
    return ps[0].id;
  }

  /* ---------- output ---------- */

  snapshot() {
    return {
      t: 'state',
      now: now(),
      phase: this.phase,
      phaseEndsAt: this.phaseEndsAt,
      settings: this.settings,
      hostId: this.hostId,
      attackers: this.attackers,
      teamScore: this.teamScore,
      roundScore: this.roundScore,
      round: this.round,
      lastRound: this.lastRound,
      winner: this.winner,
      bomb: this.bomb && { state: this.bomb.state, carrierId: this.bomb.carrierId, plantedAt: this.bomb.plantedAt, explodesAt: this.bomb.explodesAt, planterId: this.bomb.planterId, defusingBy: this.bomb.defusingBy },
      players: [...this.players.values()].map(p => ({
        id: p.id, name: p.name, slot: p.slot, team: p.team, hp: p.hp, alive: p.alive,
        kills: p.kills, deaths: p.deaths, plants: p.plants, defuses: p.defuses,
        weapon: p.weapon, color: p.color, connected: p.connected, respawnAt: p.respawnAt, protectedUntil: p.protectedUntil
      }))
    };
  }

  broadcastState() {
    this.dirty = false;
    this.lastBroadcast = now();
    const snap = this.snapshot();
    for (const send of this.sockets.values()) send(snap);
  }

  broadcastEvent(ev) {
    const msg = { t: 'event', ...ev };
    for (const send of this.sockets.values()) send(msg);
  }

  sendTo(id, msg) {
    const send = this.sockets.get(id);
    if (send) send(msg);
  }
}

module.exports = { Game };
