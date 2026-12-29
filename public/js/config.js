/* Shared game constants: loaded by the browser (window.CFG) and by the server (require). */
(function (root) {
  const CFG = {
    MAX_PLAYERS: 20,          // marker IDs 1..20 are players
    C4_MARKER: 30,            // marker ID 30 is the C4 card
    DICTIONARY: 'GUNGAME_4X4_32',
    HP: 100,

    WEAPONS: {
      pistol:  { name: 'Pistol',  dmg: 26,  minDmg: 26, intervalMs: 220,  mag: 12, reloadMs: 1500, tol: 1.7, auto: false, zoom: 1,   spread: 0 },
      rifle:   { name: 'Rifle',   dmg: 22,  minDmg: 22, intervalMs: 110,  mag: 30, reloadMs: 2200, tol: 1.6, auto: true,  zoom: 1.4, spread: 0 },
      shotgun: { name: 'Shotgun', dmg: 90,  minDmg: 30, intervalMs: 900,  mag: 6,  reloadMs: 2600, tol: 2.8, auto: false, zoom: 1,   spread: 1 },
      sniper:  { name: 'Sniper',  dmg: 100, minDmg: 100, intervalMs: 1500, mag: 5,  reloadMs: 3000, tol: 1.25, auto: false, zoom: 3,  spread: 0 }
    },
    WEAPON_ORDER: ['rifle', 'pistol', 'shotgun', 'sniper'],

    MODES: {
      ffa:  { name: 'Free For All',   teams: false },
      tdm:  { name: 'Team Deathmatch', teams: true },
      bomb: { name: 'C4 Bomb (Plant / Defuse)', teams: true }
    },

    DEFAULT_SETTINGS: {
      mode: 'tdm',
      killLimitFfa: 15,
      killLimitTdm: 30,
      timeLimitMin: 10,
      respawnSec: 6,
      spawnProtectSec: 3,
      roundsToWin: 4,       // bomb: first to N rounds
      roundTimeSec: 150,
      prepSec: 20,          // bomb: freeze time to get into position / hide
      bombTimerSec: 40,
      plantSec: 4,
      defuseSec: 7,
      friendlyFire: false,
      allowedWeapons: ['rifle', 'pistol', 'shotgun', 'sniper']
    },

    TEAM_NAMES: { A: 'Red', B: 'Blue' },
    TEAM_COLORS: { A: '#ff4d4d', B: '#4da6ff' }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = CFG;
  else root.CFG = CFG;
})(this);
