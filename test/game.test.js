'use strict';
/* Game rules test: drives the server game logic with fake phones (FFA, TDM 3v3, C4 bomb rounds, half-time swap). */
const assert = require('assert');
const { Game } = require('../server/game');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function makePhones(game, names) {
  return names.map(name => {
    const phone = { name, inbox: [], id: null };
    const conn = game.connect((m) => phone.inbox.push(m));
    phone.id = game.hello(conn, { name });
    phone.do = (msg) => game.handle(phone.id, msg);
    phone.events = (kind) => phone.inbox.filter(m => m.t === 'event' && m.kind === kind);
    return phone;
  });
}
const P = (game, ph) => game.players.get(ph.id);
const skip = (game) => { game.phaseEndsAt = Date.now() - 1; game.tick(); };
async function shootUntilDead(game, shooter, victim, max = 20) {
  for (let i = 0; i < max && P(game, victim).alive; i++) {
    P(game, shooter).lastShotAt = 0; // skip fire-rate wait
    shooter.do({ t: 'shot', target: P(game, victim).slot, range: 1 });
  }
}

(async () => {
  /* ---------- FFA ---------- */
  {
    const g = new Game();
    const [a, b, c] = makePhones(g, ['Ana', 'Ben', 'Cy']);
    assert.strictEqual(g.hostId, a.id, 'first player is host');
    assert.deepStrictEqual([P(g, a).slot, P(g, b).slot, P(g, c).slot], [1, 2, 3], 'marker numbers 1,2,3');
    a.do({ t: 'settings', settings: { mode: 'ffa', killLimitFfa: 2, spawnProtectSec: 0, respawnSec: 1 } });
    b.do({ t: 'start' }); assert.strictEqual(g.phase, 'lobby', 'only the host can start');
    a.do({ t: 'start' }); assert.strictEqual(g.phase, 'countdown');
    skip(g); assert.strictEqual(g.phase, 'live');
    a.do({ t: 'weapon', weapon: 'sniper' });
    await shootUntilDead(g, a, b);
    assert.strictEqual(P(g, b).alive, false); assert.strictEqual(P(g, a).kills, 1);
    assert.strictEqual(a.events('hit').length, 1, 'sniper one-shots');
    // dead players cannot shoot
    P(g, b).lastShotAt = 0; b.do({ t: 'shot', target: 1 }); assert.strictEqual(P(g, a).hp, 100);
    await sleep(1100); g.tick();
    assert.strictEqual(P(g, b).alive, true, 'respawned after 1 s');
    await shootUntilDead(g, a, c);
    assert.strictEqual(g.phase, 'gameover'); assert.strictEqual(g.winner, a.id, 'Ana wins at 2 kills');
    g.stop();
    console.log('  FFA: join, host, sniper one-shot, respawn, kill limit  ✓');
  }

  /* ---------- TDM 3v3 ---------- */
  {
    const g = new Game();
    const ph = makePhones(g, ['A1', 'B1', 'A2', 'B2', 'A3', 'B3']);
    const teams = ph.map(p => P(g, p).team).join('');
    assert.strictEqual(teams, 'ABABAB', 'auto-balanced 3v3');
    const [a1, b1, a2] = ph;
    a1.do({ t: 'settings', settings: { mode: 'tdm', killLimitTdm: 2, spawnProtectSec: 2 } });
    a1.do({ t: 'start' }); skip(g);
    // spawn shield
    P(g, a1).lastShotAt = 0; a1.do({ t: 'shot', target: P(g, b1).slot });
    assert.strictEqual(P(g, b1).hp, 100); assert.strictEqual(a1.events('protected').length, 1, 'spawn shield blocks');
    for (const p of g.players.values()) p.protectedUntil = 0;
    // friendly fire off
    P(g, a1).lastShotAt = 0; a1.do({ t: 'shot', target: P(g, a2).slot });
    assert.strictEqual(P(g, a2).hp, 100); assert.strictEqual(a1.events('friendly').length, 1);
    // rifle: 22 dmg -> 5 hits
    await shootUntilDead(g, a1, b1);
    assert.strictEqual(a1.events('hit').length, 5, 'rifle needs 5 hits');
    assert.strictEqual(g.teamScore.A, 1);
    // rate limit: rapid shots without waiting are ignored
    const hpBefore = P(g, ph[3]).hp;
    a2.do({ t: 'shot', target: P(g, ph[3]).slot }); a2.do({ t: 'shot', target: P(g, ph[3]).slot }); a2.do({ t: 'shot', target: P(g, ph[3]).slot });
    assert.strictEqual(P(g, ph[3]).hp, hpBefore - 22, 'fire-rate limit');
    await shootUntilDead(g, a2, ph[3]);
    assert.strictEqual(g.phase, 'gameover'); assert.strictEqual(g.winner, 'A');
    g.stop();
    console.log('  TDM 3v3: auto teams, spawn shield, no friendly fire, rifle 5 hits, rate limit, team win  ✓');
  }

  /* ---------- C4 bomb ---------- */
  {
    const g = new Game();
    const ph = makePhones(g, ['R1', 'B1', 'R2', 'B2']);
    const host = ph[0];
    host.do({ t: 'settings', settings: { mode: 'bomb', roundsToWin: 3, plantSec: 1, defuseSec: 1, bombTimerSec: 10, prepSec: 0 } });
    host.do({ t: 'start' });
    assert.strictEqual(g.phase, 'prep');
    skip(g); assert.strictEqual(g.phase, 'live');
    const atkTeam = g.attackers;
    const atk = ph.filter(p => P(g, p).team === atkTeam), def = ph.filter(p => P(g, p).team !== atkTeam);
    const carrier = ph.find(p => p.id === g.bomb.carrierId);
    assert.ok(carrier && atk.includes(carrier), 'an attacker carries the C4');
    assert.strictEqual(carrier.events('bombYou').length, 1);

    // Round 1: plant too fast is rejected, proper plant works, defender defuses
    carrier.do({ t: 'plantStart' }); carrier.do({ t: 'plant' });
    assert.strictEqual(g.bomb.state, 'carried', 'instant plant rejected');
    await sleep(700); carrier.do({ t: 'plant' });
    assert.strictEqual(g.bomb.state, 'planted');
    const other = atk.find(p => p !== carrier);
    other.do({ t: 'defuseStart' }); assert.strictEqual(g.bomb.defusingBy, null, 'attackers cannot defuse');
    def[0].do({ t: 'defuseStart' }); await sleep(700); def[0].do({ t: 'defuse' });
    assert.strictEqual(g.phase, 'roundEnd'); assert.strictEqual(g.roundScore[P(g, def[0]).team], 1, 'defenders win by defuse');

    // Round 2: attackers plant, the C4 explodes
    skip(g); skip(g); // roundEnd -> prep -> live
    assert.strictEqual(g.round, 2); assert.strictEqual(g.attackers, atkTeam, 'no swap before half');
    const c2 = ph.find(p => p.id === g.bomb.carrierId);
    c2.do({ t: 'plantStart' }); await sleep(700); c2.do({ t: 'plant' });
    g.bomb.explodesAt = Date.now() - 1; g.tick();
    assert.strictEqual(g.roundScore[atkTeam], 1, 'attackers win by explosion');
    assert.ok(ph[0].events('exploded').length >= 1);

    // Round 3: half time (roundsToWin 3 -> swap after 2), then carrier dies and the C4 passes on
    skip(g);
    assert.notStrictEqual(g.attackers, atkTeam, 'sides swapped at half time');
    skip(g);
    const atk3 = ph.filter(p => P(g, p).team === g.attackers), def3 = ph.filter(p => P(g, p).team !== g.attackers);
    const c3 = ph.find(p => p.id === g.bomb.carrierId);
    await shootUntilDead(g, def3[0], c3);
    const newCarrier = atk3.find(p => p !== c3);
    assert.strictEqual(g.bomb.carrierId, newCarrier.id, 'C4 passes to the surviving attacker');
    await shootUntilDead(g, def3[0], newCarrier);
    assert.strictEqual(g.phase, 'roundEnd'); assert.strictEqual(g.lastRound.reason, 'eliminated');

    // Round 4: time runs out without a plant -> defenders win; that is their 3rd? count and finish
    while (g.phase !== 'gameover') {
      skip(g); skip(g); skip(g); // roundEnd -> prep -> live -> time out
    }
    assert.ok(g.winner === 'A' || g.winner === 'B');
    assert.strictEqual(g.roundScore[g.winner], 3);
    g.stop();
    console.log(`  C4 bomb: carrier, plant timing, defuse, explosion, half-time swap, C4 hand-off, elimination, time-out, match win (${g.roundScore.A}-${g.roundScore.B})  ✓`);
  }

  console.log('game.test OK');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
