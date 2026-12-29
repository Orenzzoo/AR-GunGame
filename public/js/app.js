/* AR Gun Game client: camera, marker tracking, shooting, C4, HUD, lobby. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const FAKE = params.has('fake');          // ?fake=1 : synthetic camera for testing on a laptop
  const store = window.localStorage;
  const W = CFG.WEAPONS;

  const GFX = {
    low:  { fullW: 320, crop: 240, hz: 4,  dpr: 1 },
    med:  { fullW: 420, crop: 360, hz: 7,  dpr: 1.5 },
    high: { fullW: 560, crop: 480, hz: 11, dpr: 2 }
  };

  const S = {
    ws: null, me: null, token: store.getItem('arg_token'), name: store.getItem('arg_name') || '',
    state: null, offset: 0, bestRtt: 1e9, connected: false,
    weapon: 'rifle', ammo: {}, reloadUntil: 0, switchUntil: 0, lastFire: 0, fireHeld: false,
    zoomOn: false, tracked: new Map(), testMode: false, camReady: false,
    gfx: store.getItem('arg_gfx') || 'med', vibrate: store.getItem('arg_vib') !== '0', bothFire: store.getItem('arg_both') !== '0',
    action: null, lastBeep: 0, lastPhase: null, lastTick: 0, killfeed: []
  };

  /* ===================== helpers ===================== */
  const now = () => Date.now() + S.offset;          // server time
  const meP = () => S.state && S.state.players.find(p => p.id === S.me);
  const byId = (id) => S.state && S.state.players.find(p => p.id === id);
  const bySlot = (slot) => S.state && S.state.players.find(p => p.slot === slot);
  const teamMode = () => S.state && CFG.MODES[S.state.settings.mode].teams;
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (ms) => { ms = Math.max(0, ms); const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const vib = (p) => { if (S.vibrate && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* */ } };
  const nameHtml = (p) => p ? `<span class="t${teamMode() ? p.team : 'N'}">${esc(p.name)}</span>` : '?';
  function show(id) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id)); document.body.classList.toggle('in-game', id === 'game'); }

  let toastTimer = 0;
  function toast(text, ms = 2200) { const t = $('toast'); t.innerHTML = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms); }
  let bigTimer = 0;
  function big(html, ms = 2200) { const b = $('bigMsg'); b.innerHTML = html; clearTimeout(bigTimer); if (ms) bigTimer = setTimeout(() => { b.innerHTML = ''; }, ms); }

  /* ===================== network ===================== */
  let retry = 0;
  function connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    S.ws = ws;
    ws.onopen = () => { retry = 0; S.connected = true; send({ t: 'hello', token: S.token, name: S.name }); netStatus(); };
    ws.onclose = () => { S.connected = false; netStatus(); setTimeout(connect, Math.min(4000, 500 + retry++ * 700)); };
    ws.onerror = () => {};
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } onMsg(m); };
  }
  function send(o) { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); }
  function netStatus() { const n = $('netStatus'); n.textContent = S.connected ? 'connected' : 'reconnecting…'; n.className = 'pill ' + (S.connected ? 'ok' : 'bad'); }
  setInterval(() => send({ t: 'ping', c: Date.now() }), 4000);

  function onMsg(m) {
    switch (m.t) {
      case 'welcome':
        S.me = m.you; S.token = m.token; store.setItem('arg_token', m.token);
        break;
      case 'pong': {
        const rtt = Date.now() - m.c;
        if (rtt < S.bestRtt + 20) { S.bestRtt = Math.min(rtt, S.bestRtt); S.offset = m.s - (m.c + rtt / 2); }
        break;
      }
      case 'state':
        if (S.bestRtt === 1e9) S.offset = m.now - Date.now();
        S.state = m; onState(); break;
      case 'event': onEvent(m); break;
      case 'error': $('joinMsg').textContent = m.text; show('join'); break;
      case 'kicked': store.removeItem('arg_token'); alert('You were removed by the host.'); location.reload(); break;
    }
  }

  /* ===================== join / lobby ===================== */
  $('nameInput').value = S.name;
  $('joinBtn').onclick = async () => {
    const n = $('nameInput').value.trim();
    if (!n) { $('nameInput').focus(); return; }
    S.name = n; store.setItem('arg_name', n);
    SFX.init();
    try { if (document.documentElement.requestFullscreen && !FAKE) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (e) { /* not allowed: fine */ }
    wakeLock();
    startCamera();
    if (!S.ws) connect(); else send({ t: 'setName', name: n });
    show('lobby');
  };
  $('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });

  $('renameBtn').onclick = () => { const n = prompt('Your name', S.name); if (n && n.trim()) { S.name = n.trim().slice(0, 16); store.setItem('arg_name', S.name); send({ t: 'setName', name: S.name }); } };
  $('slotBtn').onclick = () => { const n = parseInt(prompt(`Marker number (1-${CFG.MAX_PLAYERS}) printed on your shirt`, meP() ? meP().slot : ''), 10); if (n) send({ t: 'setSlot', slot: n }); };
  document.querySelectorAll('#teamButtons button').forEach(b => { b.onclick = () => send({ t: 'setTeam', team: b.dataset.team }); });
  $('shuffleBtn').onclick = () => send({ t: 'shuffle' });
  $('startBtn').onclick = () => { SFX.init(); send({ t: 'start' }); };
  $('againBtn').onclick = () => send({ t: 'start' });
  $('lobbyBtn').onclick = () => send({ t: 'toLobby' });
  $('qrImg').src = 'qr.svg';
  fetch('join-url').then(r => r.text()).then(t => { $('joinUrl').textContent = t; }).catch(() => { $('joinUrl').textContent = location.origin; });

  $('gfx').value = S.gfx;
  $('gfx').onchange = () => { S.gfx = $('gfx').value; store.setItem('arg_gfx', S.gfx); resize(); restartScanLoop(); };
  $('vibrateOpt').checked = S.vibrate;
  $('vibrateOpt').onchange = () => { S.vibrate = $('vibrateOpt').checked; store.setItem('arg_vib', S.vibrate ? '1' : '0'); };
  $('leftFireOpt').checked = S.bothFire;
  $('leftFireOpt').onchange = () => { S.bothFire = $('leftFireOpt').checked; store.setItem('arg_both', S.bothFire ? '1' : '0'); $('fireL').classList.toggle('hidden', !S.bothFire); };
  $('fireL').classList.toggle('hidden', !S.bothFire);
  $('testCamBtn').onclick = () => { S.testMode = true; resetAmmo(); show('game'); $('exitTest').classList.remove('hidden'); toast('Test mode: point at a printed marker and shoot'); };
  $('exitTestBtn').onclick = () => { S.testMode = false; $('exitTest').classList.add('hidden'); route(); };

  const FIELDS = {
    ffa: [['killLimitFfa', 'Kill limit'], ['timeLimitMin', 'Time (min)'], ['respawnSec', 'Respawn (s)'], ['spawnProtectSec', 'Spawn shield (s)']],
    tdm: [['killLimitTdm', 'Team kill limit'], ['timeLimitMin', 'Time (min)'], ['respawnSec', 'Respawn (s)'], ['spawnProtectSec', 'Spawn shield (s)']],
    bomb: [['roundsToWin', 'Rounds to win'], ['roundTimeSec', 'Round time (s)'], ['prepSec', 'Hide/setup time (s)'], ['bombTimerSec', 'C4 timer (s)'], ['plantSec', 'Plant time (s)'], ['defuseSec', 'Defuse time (s)']]
  };
  let fieldsMode = null;
  function buildFields(st) {
    const mode = st.mode;
    if (fieldsMode !== mode) {
      fieldsMode = mode;
      $('setFields').innerHTML = FIELDS[mode].map(([k, l]) => `<label>${l}<input type="number" inputmode="numeric" data-k="${k}"></label>`).join('');
      $('setFields').querySelectorAll('input').forEach(inp => { inp.onchange = () => send({ t: 'settings', settings: { [inp.dataset.k]: +inp.value } }); });
      $('setWeapons').innerHTML = CFG.WEAPON_ORDER.map(w => `<label class="check"><input type="checkbox" data-w="${w}"> ${W[w].name}</label>`).join('');
      $('setWeapons').querySelectorAll('input').forEach(inp => {
        inp.onchange = () => send({ t: 'settings', settings: { allowedWeapons: [...$('setWeapons').querySelectorAll('input:checked')].map(i => i.dataset.w) } });
      });
    }
    $('setFields').querySelectorAll('input').forEach(inp => { if (document.activeElement !== inp) inp.value = st[inp.dataset.k]; });
    $('setWeapons').querySelectorAll('input').forEach(inp => { inp.checked = st.allowedWeapons.includes(inp.dataset.w); });
    if (document.activeElement !== $('setMode')) $('setMode').value = mode;
    $('setFF').checked = st.friendlyFire;
  }
  $('setMode').onchange = () => send({ t: 'settings', settings: { mode: $('setMode').value } });
  $('setFF').onchange = () => send({ t: 'settings', settings: { friendlyFire: $('setFF').checked } });

  function renderLobby() {
    const st = S.state, me = meP();
    if (!me) return;
    const isHost = st.hostId === S.me;
    $('myName').textContent = me.name;
    $('mySlot').textContent = me.slot;
    document.querySelectorAll('.mySlot2').forEach(e => { e.textContent = me.slot; });
    if ($('myMarker').dataset.slot !== String(me.slot)) { $('myMarker').innerHTML = Markers.svg(me.slot); $('myMarker').dataset.slot = me.slot; }
    const mode = st.settings.mode, tm = CFG.MODES[mode].teams;
    $('modeTitle').textContent = CFG.MODES[mode].name;
    const A = st.players.filter(p => p.team === 'A'), B = st.players.filter(p => p.team === 'B');
    $('teamSizeLabel').textContent = tm ? `${A.length}v${B.length}` : `${st.players.length} players`;
    $('teamButtons').classList.toggle('hidden', !tm);
    const row = (p) => `<div class="pl ${p.connected ? '' : 'off'} ${p.id === S.me ? 'me' : ''}"><span class="num">#${p.slot}</span>${esc(p.name)}${p.id === st.hostId ? '<span class="crown">HOST</span>' : ''}${isHost && p.id !== S.me ? `<button class="btn kick" data-kick="${p.id}">✕</button>` : ''}</div>`;
    const pl = $('playerLists');
    pl.classList.toggle('single', !tm);
    pl.innerHTML = tm
      ? `<div class="plist A"><h3>RED (${A.length})</h3>${A.map(row).join('')}</div><div class="plist B"><h3>BLUE (${B.length})</h3>${B.map(row).join('')}</div>`
      : `<div class="plist"><h3>Everyone for themselves</h3>${st.players.map(row).join('')}</div>`;
    pl.querySelectorAll('[data-kick]').forEach(b => { b.onclick = () => { if (confirm('Remove this player?')) send({ t: 'kick', id: b.dataset.kick }); }; });
    const s = st.settings;
    const ws = s.allowedWeapons.map(w => W[w].name).join(', ');
    $('settingsSummary').textContent = mode === 'bomb'
      ? `First to ${s.roundsToWin} rounds · ${s.roundTimeSec}s rounds · C4 ${s.bombTimerSec}s · plant ${s.plantSec}s / defuse ${s.defuseSec}s · ${ws}`
      : `${mode === 'ffa' ? s.killLimitFfa + ' kills' : s.killLimitTdm + ' team kills'} or ${s.timeLimitMin} min · respawn ${s.respawnSec}s · ${ws}`;
    $('hostPanel').classList.toggle('hidden', !isHost);
    $('waitHost').classList.toggle('hidden', isHost);
    if (isHost) buildFields(s);
  }

  /* ===================== state routing ===================== */
  function route() {
    const st = S.state;
    if (!st) return;
    if (st.phase === 'lobby') { if (S.testMode) show('game'); else show('lobby'); }
    else if (st.phase === 'gameover') { renderOver(); show('over'); }
    else { if (S.testMode) { S.testMode = false; $('exitTest').classList.add('hidden'); } show('game'); }
  }

  function onState() {
    const st = S.state, me = meP();
    if (st.phase !== S.lastPhase) {
      const prev = S.lastPhase; S.lastPhase = st.phase;
      if (['countdown', 'prep'].includes(st.phase) || (st.phase === 'live' && prev === 'lobby')) resetAmmo();
      if (st.phase === 'lobby') { S.killfeed = []; $('killfeed').innerHTML = ''; }
    }
    if (me) {
      if (!st.settings.allowedWeapons.includes(S.weapon)) setWeapon(st.settings.allowedWeapons[0], true);
      else if (me.weapon !== S.weapon) send({ t: 'weapon', weapon: S.weapon });
    }
    if (st.phase === 'lobby') renderLobby();
    route();
    updateHud();
    if (!$('scoreboard').classList.contains('hidden')) renderScoreboard();
  }

  function onEvent(m) {
    const st = S.state; const me = meP();
    switch (m.kind) {
      case 'msg': toast(esc(m.text), 3000); break;
      case 'phase':
        if (m.phase === 'countdown') big('GET READY<small>spread out!</small>', 3000);
        if (m.phase === 'prep') big(`ROUND ${st ? st.round : ''}<small>${roleLine()}</small>`, 4000);
        if (m.phase === 'live') { big('GO!', 1200); SFX.go(); vib(120); }
        break;
      case 'hit':
        flashHit(m.hp <= 0); SFX.hit(); vib(20);
        break;
      case 'hurt': {
        const d = $('dmgFlash'); d.classList.add('on'); setTimeout(() => d.classList.remove('on'), 60);
        SFX.hurt(); vib([60, 30, 60]);
        break;
      }
      case 'kill': {
        const k = byId(m.killer), v = byId(m.victim);
        addFeed(`${nameHtml(k)} <span class="muted">[${W[m.weapon] ? W[m.weapon].name : ''}]</span> ${nameHtml(v)}`, m.killer === S.me || m.victim === S.me);
        if (m.killer === S.me) { SFX.kill(); toast(`You eliminated ${nameHtml(v)}`); }
        if (m.victim === S.me) { $('deadBy').innerHTML = k ? `by ${nameHtml(k)}` : ''; vib(400); S.action = null; hideProgress(); }
        break;
      }
      case 'friendly': toast('Teammate! Hold fire'); SFX.deny(); break;
      case 'protected': toast('Spawn shield: not yet'); SFX.deny(); break;
      case 'respawn': resetAmmo(); SFX.go(); big('BACK IN', 1200); break;
      case 'bombYou': toast('<b>YOU HAVE THE C4.</b> Carry the C4 card, place it somewhere, aim at it and hold PLANT.', 6000); vib([100, 50, 100]); break;
      case 'planted': SFX.planted(); big('C4 PLANTED', 2500); vib(200); break;
      case 'defusing': if (me && st && me.team === st.attackers) { toast('⚠ Someone is DEFUSING the C4!', 2500); SFX.deny(); } break;
      case 'defused': SFX.defused(); big('C4 DEFUSED', 2500); break;
      case 'exploded': SFX.explosion(); vib([500, 100, 500]); $('game').classList.remove('flash-white'); void $('game').offsetWidth; $('game').classList.add('flash-white'); break;
      case 'roundEnd': {
        const why = { defused: 'C4 defused', exploded: 'C4 exploded', eliminated: 'team eliminated', time: 'time ran out' }[m.reason] || '';
        big(`<span class="t${m.winner}">${CFG.TEAM_NAMES[m.winner].toUpperCase()} WINS THE ROUND</span><small>${why}</small>`, 5000);
        if (me && me.team === m.winner) SFX.win(); else SFX.lose();
        break;
      }
      case 'gameOver':
        if (me && (m.winner === me.id || m.winner === me.team)) SFX.win(); else SFX.lose();
        break;
    }
  }

  function addFeed(html, mine) {
    const d = document.createElement('div'); d.innerHTML = html; if (mine) d.className = 'me';
    const kf = $('killfeed'); kf.prepend(d);
    while (kf.children.length > 5) kf.lastChild.remove();
    setTimeout(() => d.remove(), 8000);
  }

  let hitTimer = 0;
  function flashHit(kill) {
    const h = $('hitmark'); h.classList.add('on'); h.classList.toggle('kill', !!kill);
    clearTimeout(hitTimer); hitTimer = setTimeout(() => h.classList.remove('on', 'kill'), kill ? 450 : 160);
  }

  function roleLine() {
    const st = S.state, me = meP();
    if (!st || !me) return '';
    if (st.settings.mode === 'bomb') {
      const atk = me.team === st.attackers;
      const carrier = st.bomb && st.bomb.carrierId === S.me;
      return atk ? (carrier ? 'ATTACK · you carry the C4!' : 'ATTACK · plant the C4') : 'DEFEND · stop the plant, defuse the C4';
    }
    return '';
  }

  /* ===================== HUD ===================== */
  function updateHud() {
    const st = S.state; const me = meP();
    if (S.testMode || !st || !me) {
      $('topbar').style.visibility = S.testMode ? 'hidden' : '';
      $('subbar').textContent = S.testMode ? 'TEST MODE · nothing counts' : '';
      $('dead').classList.add('hidden');
      updateAmmo(); return;
    }
    $('topbar').style.visibility = '';
    const s = st.settings, t = now();
    let endsAt = st.phaseEndsAt, urgent = false;
    if (st.phase === 'live' && st.bomb && st.bomb.state === 'planted') { endsAt = st.bomb.explodesAt; urgent = true; }
    const tl = $('timer');
    tl.textContent = endsAt ? fmt(endsAt - t) : '--:--';
    tl.classList.toggle('urgent', urgent || (endsAt && endsAt - t < 10000 && st.phase === 'live'));

    const L = $('scoreL'), R = $('scoreR');
    if (s.mode === 'ffa') {
      const sorted = st.players.slice().sort((a, b) => b.kills - a.kills);
      L.className = 'score'; R.className = 'score';
      L.textContent = `You ${me.kills}`;
      R.textContent = sorted[0] ? `1st ${sorted[0].kills}` : '';
      $('subbar').textContent = `First to ${s.killLimitFfa} kills`;
    } else if (s.mode === 'tdm') {
      L.className = 'score A'; R.className = 'score B';
      L.textContent = st.teamScore.A; R.textContent = st.teamScore.B;
      $('subbar').textContent = `First team to ${s.killLimitTdm} kills`;
    } else {
      L.className = 'score A'; R.className = 'score B';
      L.textContent = st.roundScore.A; R.textContent = st.roundScore.B;
      const aliveA = st.players.filter(p => p.team === 'A' && p.alive).length, aliveB = st.players.filter(p => p.team === 'B' && p.alive).length;
      let line = `Round ${st.round} · first to ${s.roundsToWin} · alive ${aliveA}v${aliveB}`;
      if (st.bomb && st.bomb.state === 'planted') line = '💣 C4 PLANTED · ' + (me.team === st.attackers ? 'protect it!' : 'find the card and DEFUSE!');
      $('subbar').textContent = line;
    }
    if (st.phase === 'countdown' || st.phase === 'prep') {
      const left = Math.ceil((st.phaseEndsAt - t) / 1000);
      $('bigMsg').innerHTML = `${st.phase === 'prep' ? 'GET IN POSITION' : 'STARTING'}<small>${roleLine() ? roleLine() + ' · ' : ''}${left}s</small>`;
      if (left !== S.lastTick && left <= 5 && left > 0) { S.lastTick = left; SFX.tick(); }
    } else if (st.phase === 'live' && /GET IN POSITION|STARTING/.test($('bigMsg').textContent)) $('bigMsg').innerHTML = '';

    // health
    const hp = me.alive ? me.hp : 0;
    $('hpFill').style.width = hp + '%';
    $('hpFill').classList.toggle('low', hp <= 30);
    $('hpText').textContent = me.alive ? `${hp} HP` : 'DEAD';
    let role = '';
    if (teamMode()) role = `<span class="t${me.team}">${CFG.TEAM_NAMES[me.team].toUpperCase()}</span>`;
    if (s.mode === 'bomb') role += me.team === st.attackers ? ' · ATTACK' : ' · DEFEND';
    if (st.bomb && st.bomb.state === 'carried' && st.bomb.carrierId === S.me) role += ' · <span style="color:var(--accent)">💣 C4</span>';
    if (me.protectedUntil > t) role += ' · 🛡';
    role += ` · #${me.slot}`;
    $('roleTag').innerHTML = role;

    // dead overlay
    const showDead = !me.alive && ['live', 'roundEnd'].includes(st.phase);
    $('dead').classList.toggle('hidden', !showDead);
    if (showDead) $('deadTimer').textContent = s.mode === 'bomb' ? 'Wait for the next round' : (me.respawnAt ? `Respawn in ${Math.max(0, Math.ceil((me.respawnAt - t) / 1000))}s` : '');
    updateAmmo();
    updateBombBtn();
  }
  setInterval(() => { if (document.body.classList.contains('in-game')) updateHud(); }, 250);

  function renderScoreboard() {
    const st = S.state; if (!st) return;
    $('scoreboard').innerHTML = boardHtml() + '<p class="muted small center">tap to close</p>';
  }
  function boardHtml() {
    const st = S.state, bomb = st.settings.mode === 'bomb';
    const rows = (ps) => ps.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).map(p =>
      `<tr class="${p.id === S.me ? 'me' : ''} ${p.alive ? '' : 'dead'}"><td>#${p.slot}</td><td>${esc(p.name)}${p.connected ? '' : ' (off)'}</td><td>${p.kills}</td><td>${p.deaths}</td>${bomb ? `<td>${p.plants}/${p.defuses}</td>` : ''}</tr>`).join('');
    const head = `<tr><th></th><th>Player</th><th>K</th><th>D</th>${bomb ? '<th>Plant/Def</th>' : ''}</tr>`;
    if (!teamMode()) return `<table class="sb">${head}${rows(st.players.slice())}</table>`;
    const sc = (t) => st.settings.mode === 'tdm' ? st.teamScore[t] : st.roundScore[t];
    return ['A', 'B'].map(t => `<h2 class="t${t}">${CFG.TEAM_NAMES[t]} · ${sc(t)}</h2><table class="sb">${head}${rows(st.players.filter(p => p.team === t))}</table>`).join('');
  }
  $('scoreBtn').onclick = () => { $('scoreboard').classList.toggle('hidden'); renderScoreboard(); };
  $('scoreboard').onclick = () => $('scoreboard').classList.add('hidden');

  function renderOver() {
    const st = S.state, w = st.winner;
    let title = 'GAME OVER', cls = '';
    if (w === 'A' || w === 'B') { title = `${CFG.TEAM_NAMES[w].toUpperCase()} WINS`; cls = w; }
    else if (w === 'draw') title = 'DRAW';
    else if (byId(w)) title = `${esc(byId(w).name).toUpperCase()} WINS`;
    $('overTitle').innerHTML = title; $('overTitle').className = cls;
    $('overBoard').innerHTML = boardHtml();
    const isHost = st.hostId === S.me;
    $('overHost').classList.toggle('hidden', !isHost);
    $('overWait').classList.toggle('hidden', isHost);
  }

  /* ===================== weapons ===================== */
  const zoomBtn = document.createElement('button');
  zoomBtn.className = 'ctl'; zoomBtn.textContent = '🔍'; zoomBtn.id = 'zoomBtn';
  $('rightCol').insertBefore(zoomBtn, $('reloadBtn'));
  function resetAmmo() { for (const k in W) S.ammo[k] = W[k].mag; S.reloadUntil = 0; updateAmmo(); }
  resetAmmo();
  function updateAmmo() {
    const w = W[S.weapon];
    $('weaponName').textContent = w.name;
    const reloading = S.reloadUntil > Date.now();
    $('ammoNow').textContent = reloading ? '…' : S.ammo[S.weapon];
    $('ammoMax').textContent = w.mag;
    $('ammo').classList.toggle('low', !reloading && S.ammo[S.weapon] <= Math.ceil(w.mag * 0.2));
    zoomBtn.classList.toggle('hidden', w.zoom <= 1);
  }
  function setWeapon(name, silent) {
    if (!W[name]) return;
    S.weapon = name; S.switchUntil = Date.now() + (silent ? 0 : 350); S.reloadUntil = 0;
    if (W[name].zoom <= 1) setZoom(false);
    send({ t: 'weapon', weapon: name });
    updateAmmo();
    if (!silent) { SFX.reload(); toast(W[name].name, 800); }
  }
  $('weaponBtn').onclick = () => {
    const allowed = S.state ? S.state.settings.allowedWeapons : CFG.WEAPON_ORDER;
    const i = allowed.indexOf(S.weapon);
    setWeapon(allowed[(i + 1) % allowed.length]);
  };
  function reload() {
    const w = W[S.weapon];
    if (S.reloadUntil > Date.now() || S.ammo[S.weapon] === w.mag) return;
    S.reloadUntil = Date.now() + w.reloadMs; SFX.reload();
    const weapon = S.weapon;
    setTimeout(() => { if (S.weapon === weapon && S.reloadUntil && Date.now() >= S.reloadUntil - 20) { S.ammo[weapon] = w.mag; S.reloadUntil = 0; updateAmmo(); } }, w.reloadMs);
    updateAmmo();
  }
  $('reloadBtn').onclick = reload;

  zoomBtn.onclick = () => setZoom(!S.zoomOn);
  function zoomLevel() { return S.zoomOn ? W[S.weapon].zoom : 1; }
  function setZoom(on) {
    S.zoomOn = on;
    $('cam').style.transform = `scale(${zoomLevel()})`;
    $('scope').classList.toggle('hidden', !(on && S.weapon === 'sniper'));
  }

  function canFire() {
    if (S.testMode) return true;
    const st = S.state, me = meP();
    return st && me && st.phase === 'live' && me.alive;
  }

  async function fireOnce() {
    const w = W[S.weapon], t = Date.now();
    if (!canFire() || t < S.switchUntil || S.reloadUntil > t) return;
    if (t - S.lastFire < w.intervalMs) return;
    if (S.ammo[S.weapon] <= 0) { SFX.empty(); reload(); return; }
    S.lastFire = t;
    S.ammo[S.weapon]--;
    updateAmmo();
    SFX.shot(S.weapon);
    vib(w.dmg >= 90 ? 40 : 12);
    const mz = $('muzzle'); mz.classList.add('on'); setTimeout(() => mz.classList.remove('on'), 50);
    if (S.ammo[S.weapon] === 0) setTimeout(reload, 250);
    const weapon = S.weapon;
    const res = await scan(true);
    const hit = res && hitTest(res.markers, W[weapon].tol);
    if (!hit || hit.id === CFG.C4_MARKER) return;
    if (S.testMode) { flashHit(false); SFX.hit(); const p = bySlot(hit.id); toast(`Hit marker #${hit.id}${p ? ' (' + esc(p.name) + ')' : ''}`, 900); return; }
    send({ t: 'shot', target: hit.id, range: +hit.range.toFixed(2) });
  }

  let autoTimer = 0;
  function fireDown(e) {
    e.preventDefault(); SFX.init();
    e.currentTarget.classList.add('down');
    S.fireHeld = true;
    fireOnce();
    clearInterval(autoTimer);
    if (W[S.weapon].auto) autoTimer = setInterval(() => { if (S.fireHeld && W[S.weapon].auto) fireOnce(); else clearInterval(autoTimer); }, W[S.weapon].intervalMs);
  }
  function fireUp(e) { e.currentTarget.classList.remove('down'); S.fireHeld = false; clearInterval(autoTimer); }
  for (const id of ['fireL', 'fireR']) {
    const b = $(id);
    b.addEventListener('pointerdown', fireDown);
    b.addEventListener('pointerup', fireUp);
    b.addEventListener('pointercancel', fireUp);
    b.addEventListener('pointerleave', fireUp);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  // Keyboard for laptop testing: space = fire, R = reload, Q = switch weapon
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space' && !e.repeat) { S.fireHeld = true; fireOnce(); if (W[S.weapon].auto) { clearInterval(autoTimer); autoTimer = setInterval(() => S.fireHeld ? fireOnce() : clearInterval(autoTimer), W[S.weapon].intervalMs); } }
    if (e.code === 'KeyR') reload();
    if (e.code === 'KeyQ') $('weaponBtn').click();
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') { S.fireHeld = false; clearInterval(autoTimer); } });

  /* ===================== C4 plant / defuse ===================== */
  function c4Visible() { const c = S.tracked.get(CFG.C4_MARKER); return c && Date.now() - c.t < 700; }
  function bombRole() {
    const st = S.state, me = meP();
    if (!st || !me || S.testMode || st.settings.mode !== 'bomb' || st.phase !== 'live' || !me.alive || !st.bomb) return null;
    if (st.bomb.state === 'carried' && st.bomb.carrierId === S.me) return 'plant';
    if (st.bomb.state === 'planted' && me.team !== st.attackers) return 'defuse';
    return null;
  }
  function updateBombBtn() {
    const role = bombRole(), b = $('bombBtn');
    b.classList.toggle('hidden', !role);
    if (!role) { if (S.action) cancelAction(); return; }
    b.textContent = role === 'plant' ? 'PLANT' : 'DEFUSE';
    b.classList.toggle('disabled', !c4Visible());
  }
  function startAction(e) {
    e.preventDefault();
    const role = bombRole();
    if (!role) return;
    if (!c4Visible()) { toast('Aim the camera at the C4 card first'); SFX.deny(); return; }
    const dur = (role === 'plant' ? S.state.settings.plantSec : S.state.settings.defuseSec) * 1000;
    S.action = { role, start: Date.now(), dur, lastTick: 0 };
    send({ t: role === 'plant' ? 'plantStart' : 'defuseStart' });
    $('progress').classList.remove('hidden');
  }
  function cancelAction(reason) {
    if (!S.action) return;
    send({ t: S.action.role === 'plant' ? 'plantCancel' : 'defuseCancel' });
    S.action = null; hideProgress();
    if (reason) toast(reason);
  }
  function hideProgress() { $('progress').classList.add('hidden'); $('progressFill').style.width = '0'; }
  function actionFrame() {
    const a = S.action; if (!a) return;
    if (!bombRole()) { cancelAction(); return; }
    if (!c4Visible()) { cancelAction('Lost the C4 card: keep it in view'); return; }
    const p = Math.min(1, (Date.now() - a.start) / a.dur);
    $('progressFill').style.width = (p * 100) + '%';
    $('progressText').textContent = `${a.role === 'plant' ? 'PLANTING' : 'DEFUSING'} ${Math.ceil((a.dur - (Date.now() - a.start)) / 1000)}s`;
    const tickN = Math.floor(p * 8); if (tickN !== a.lastTick) { a.lastTick = tickN; SFX.tick(); }
    if (p >= 1) { send({ t: a.role }); S.action = null; hideProgress(); }
  }
  const bb = $('bombBtn');
  bb.addEventListener('pointerdown', startAction);
  bb.addEventListener('pointerup', () => cancelAction(S.action ? 'Keep holding!' : null));
  bb.addEventListener('pointercancel', () => cancelAction());
  bb.addEventListener('contextmenu', (e) => e.preventDefault());

  function bombBeep() {
    const st = S.state;
    if (!st || st.phase !== 'live' || !st.bomb || st.bomb.state !== 'planted') return;
    const left = st.bomb.explodesAt - now(), total = st.settings.bombTimerSec * 1000;
    const interval = Math.max(110, 1000 * Math.max(0, left) / total);
    if (Date.now() - S.lastBeep > interval) { S.lastBeep = Date.now(); SFX.beep(left < 10000); }
  }

  /* ===================== camera ===================== */
  const video = $('cam');
  async function startCamera() {
    if (S.camReady) return;
    try {
      let stream;
      if (FAKE) stream = fakeStream();
      else {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('insecure');
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }
        });
      }
      video.srcObject = stream;
      await video.play().catch(() => {});
      S.camReady = true;
      restartScanLoop();
    } catch (e) {
      const msg = (e && e.message === 'insecure') || !window.isSecureContext
        ? 'Camera blocked: open the game with https:// (accept the certificate warning).'
        : 'Camera permission denied. Allow camera access for this site in the browser settings, then reload.';
      alert(msg);
    }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { wakeLock(); if (video.paused) video.play().catch(() => {}); } });
  async function wakeLock() { try { if (navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch (e) { /* */ } }

  /* ===================== marker detection ===================== */
  const worker = new Worker('js/detector-worker.js');
  let reqId = 0, scanBusy = false;
  const pending = new Map();
  worker.onmessage = (e) => {
    const r = e.data, cb = pending.get(r.id);
    pending.delete(r.id);
    const t = Date.now();
    for (const m of r.markers) S.tracked.set(m.id, { corners: m.corners, t });
    S.lastScanMs = r.ms;
    if (cb) cb(r);
  };
  const cFull = document.createElement('canvas'), xFull = cFull.getContext('2d', { willReadFrequently: true });
  const cCrop = document.createElement('canvas'), xCrop = cCrop.getContext('2d', { willReadFrequently: true });

  function grab() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    const g = GFX[S.gfx];
    const images = [], transfer = [];
    // 1) whole frame, downscaled: finds big / close markers anywhere
    const fw = Math.min(g.fullW, vw), fh = Math.round(vh * fw / vw);
    if (cFull.width !== fw || cFull.height !== fh) { cFull.width = fw; cFull.height = fh; }
    xFull.drawImage(video, 0, 0, fw, fh);
    const a = xFull.getImageData(0, 0, fw, fh);
    images.push({ w: fw, h: fh, buf: a.data.buffer, ox: 0, oy: 0, scale: vw / fw }); transfer.push(a.data.buffer);
    // 2) centre crop at native resolution: finds small / far markers right under the crosshair
    const side = Math.max(120, Math.round(Math.min(vw, vh) * 0.5 / zoomLevel()));
    const out = Math.min(side, g.crop);
    if (cCrop.width !== out) { cCrop.width = out; cCrop.height = out; }
    const sx = (vw - side) / 2, sy = (vh - side) / 2;
    xCrop.drawImage(video, sx, sy, side, side, 0, 0, out, out);
    const b = xCrop.getImageData(0, 0, out, out);
    images.push({ w: out, h: out, buf: b.data.buffer, ox: sx, oy: sy, scale: side / out }); transfer.push(b.data.buffer);
    return { images, transfer, vw, vh };
  }

  function scan(priority) {
    return new Promise((resolve) => {
      if (!S.camReady || (!priority && scanBusy)) return resolve(null);
      const g = grab();
      if (!g) return resolve(null);
      const id = ++reqId;
      if (!priority) scanBusy = true;
      pending.set(id, (r) => { if (!priority) scanBusy = false; r.vw = g.vw; r.vh = g.vh; resolve(r); });
      worker.postMessage({ id, images: g.images }, g.transfer);
    });
  }

  let scanTimer = 0;
  function restartScanLoop() {
    clearInterval(scanTimer);
    scanTimer = setInterval(() => { if (document.body.classList.contains('in-game') && !document.hidden) scan(false); }, 1000 / GFX[S.gfx].hz);
  }

  function centroid(c) { return { x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 }; }
  function inPoly(pt, poly) {
    let sign = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const cr = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
      if (cr !== 0) { const s = cr > 0 ? 1 : -1; if (!sign) sign = s; else if (s !== sign) return false; }
    }
    return true;
  }
  // Is the crosshair (centre of the camera image) on a marker, or close enough to it (body around the marker)?
  function hitTest(markers, tol) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!markers || !vw) return null;
    const c = { x: vw / 2, y: vh / 2 };
    let best = null;
    for (const m of markers) {
      const corners = m.corners;
      const ce = centroid(corners);
      const poly = corners.map(p => ({ x: ce.x + (p.x - ce.x) * tol, y: ce.y + (p.y - ce.y) * tol }));
      if (!inPoly(c, poly)) continue;
      const side = Math.sqrt(Math.abs((corners[2].x - corners[0].x) * (corners[3].y - corners[1].y) - (corners[3].x - corners[1].x) * (corners[2].y - corners[0].y)) / 2);
      const d = Math.hypot(ce.x - c.x, ce.y - c.y) / side;
      if (!best || d < best.d) best = { id: m.id, d, range: Math.max(0, Math.min(1, (side / Math.min(vw, vh) - 0.04) / 0.26)) };
    }
    return best;
  }

  /* ===================== AR overlay drawing ===================== */
  const cv = $('overlay'), ctx = cv.getContext('2d');
  let SW = 0, SH = 0, DPR = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, GFX[S.gfx].dpr);
    SW = window.innerWidth; SH = window.innerHeight;
    cv.width = Math.round(SW * DPR); cv.height = Math.round(SH * DPR);
  }
  window.addEventListener('resize', resize); resize();

  function v2s(p, vw, vh, k) {
    return { x: SW / 2 + (p.x - vw / 2) * k, y: SH / 2 + (p.y - vh / 2) * k };
  }

  function draw() {
    requestAnimationFrame(draw);
    if (!document.body.classList.contains('in-game')) return;
    actionFrame();
    bombBeep();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, SW, SH);
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    const k = Math.max(SW / vw, SH / vh) * zoomLevel();
    const t = Date.now();
    const st = S.state, me = meP();
    const live = [];
    for (const [id, m] of S.tracked) {
      if (t - m.t > 450) { if (t - m.t > 2000) S.tracked.delete(id); continue; }
      live.push({ id, corners: m.corners });
      const pts = m.corners.map(p => v2s(p, vw, vh, k));
      const ce = centroid(pts);
      const p = bySlot(id);
      let color = '#ffffff', label = `#${id}`;
      if (id === CFG.C4_MARKER) { color = '#ffb020'; label = 'C4'; }
      else if (p) {
        label = p.name;
        if (S.testMode) color = '#ffffff';
        else if (p.id === S.me) color = '#888';
        else if (teamMode() && me && p.team === me.team) color = CFG.TEAM_COLORS[p.team];
        else color = '#ff3b3b';
        if (!p.alive) color = '#666';
      }
      // corner brackets
      const size = Math.max(14, Math.hypot(pts[0].x - pts[2].x, pts[0].y - pts[2].y) * 0.75);
      const half = size * 0.9, br = size * 0.35;
      ctx.strokeStyle = color; ctx.lineWidth = 3;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = ce.x + sx * half, y = ce.y + sy * half;
        ctx.moveTo(x, y - sy * br); ctx.lineTo(x, y); ctx.lineTo(x - sx * br, y);
      }
      ctx.stroke();
      // label + health bar
      ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'center';
      const ly = ce.y - half - 18;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(label, ce.x, ly); ctx.fillStyle = color; ctx.fillText(label, ce.x, ly);
      if (p && !S.testMode) {
        const bw = 46; ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(ce.x - bw / 2, ly + 5, bw, 5);
        ctx.fillStyle = color; ctx.fillRect(ce.x - bw / 2, ly + 5, bw * (p.alive ? p.hp : 0) / 100, 5);
      }
    }
    // crosshair colour = what you are aiming at right now
    const hit = hitTest(live, W[S.weapon].tol);
    const ch = $('crosshair'), tn = $('targetName');
    ch.className = ''; tn.textContent = '';
    if (hit) {
      if (hit.id === CFG.C4_MARKER) { ch.className = 'bomb'; tn.textContent = 'C4'; tn.style.color = '#ffb020'; }
      else {
        const p = bySlot(hit.id);
        const friend = p && teamMode() && me && p.team === me.team && !S.testMode;
        ch.className = friend ? 'friend' : 'enemy';
        tn.textContent = p ? p.name : `#${hit.id}`;
        tn.style.color = friend ? CFG.TEAM_COLORS[p.team] : '#ff4d4d';
      }
    }
  }
  requestAnimationFrame(draw);

  /* ===================== fake camera (?fake=1) for laptop testing ===================== */
  function fakeStream() {
    const c = document.createElement('canvas'); c.width = 960; c.height = 540;
    const x = c.getContext('2d');
    const t0 = performance.now();
    function frame() {
      const t = (performance.now() - t0) / 1000;
      const g = x.createLinearGradient(0, 0, 0, 540); g.addColorStop(0, '#6b7b8c'); g.addColorStop(0.62, '#8a8f86'); g.addColorStop(0.63, '#5b5346'); g.addColorStop(1, '#3d372e');
      x.fillStyle = g; x.fillRect(0, 0, 960, 540);
      x.fillStyle = '#4c5a66'; for (let i = 0; i < 6; i++) x.fillRect(i * 170 + 20, 120, 90, 215);   // "doors / furniture"
      const others = S.state ? S.state.players.filter(p => p.id !== S.me).map(p => p.slot) : [];
      const slots = (others.length ? others : [2, 3, 4]).slice(0, 4);
      slots.forEach((slot, i) => {
        const px = 480 + Math.sin(t * (0.35 + i * 0.13) + i * 2) * (230 + i * 40);
        const depth = 0.55 + 0.45 * Math.sin(t * 0.21 + i);       // distance changes = marker size changes
        const py = 275 + (depth - 0.5) * 30;
        const s = 46 * depth + 22;
        x.save(); x.translate(px, py);
        x.fillStyle = ['#2b4d6e', '#6e2b2b', '#2b6e44', '#6e5c2b'][i % 4];
        x.fillRect(-s * 0.9, -s * 1.4, s * 1.8, s * 3.2);                       // torso
        x.beginPath(); x.arc(0, -s * 1.9, s * 0.5, 0, Math.PI * 2); x.fillStyle = '#d2a17c'; x.fill();  // head
        x.rotate(Math.sin(t + i) * 0.15);
        Markers.draw(x, slot, s);
        x.restore();
      });
      // a C4 card taped to the wall
      x.save(); x.translate(650, 175); x.rotate(-0.1); Markers.draw(x, CFG.C4_MARKER, 40); x.restore();
      requestAnimationFrame(frame);
    }
    frame();
    return c.captureStream(30);
  }

  /* ===================== boot ===================== */
  if (S.name && params.has('auto')) $('joinBtn').click();
  if ('serviceWorker' in navigator) { /* no offline cache on purpose: always fresh from the host */ }
})();
