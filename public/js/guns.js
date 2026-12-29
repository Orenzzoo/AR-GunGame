/*
 * First-person guns: flat side-view SVG drawings (muzzle on the left) that CSS tilts into
 * perspective at the bottom-right of the screen. No image files, a few KB, scale to any phone.
 */
(function () {
  const DEFS = `
  <defs>
    <linearGradient id="gMetal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d646d"/><stop offset=".45" stop-color="#2c3137"/><stop offset="1" stop-color="#14171a"/></linearGradient>
    <linearGradient id="gMetalHi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8e969f"/><stop offset=".5" stop-color="#4a5058"/><stop offset="1" stop-color="#23272c"/></linearGradient>
    <linearGradient id="gPoly" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3e44"/><stop offset="1" stop-color="#111316"/></linearGradient>
    <linearGradient id="gTan" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b39b74"/><stop offset="1" stop-color="#6e5c3f"/></linearGradient>
    <linearGradient id="gWood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a6332"/><stop offset=".6" stop-color="#6b3f1c"/><stop offset="1" stop-color="#43260f"/></linearGradient>
    <linearGradient id="gOd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a6650"/><stop offset="1" stop-color="#262d22"/></linearGradient>
    <radialGradient id="gFlash"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#ffe28a"/><stop offset=".6" stop-color="#ff9a1f" stop-opacity=".85"/><stop offset="1" stop-color="#ff5a00" stop-opacity="0"/></radialGradient>
    <linearGradient id="gGlass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fe3ff"/><stop offset="1" stop-color="#1b4d73"/></linearGradient>
  </defs>`;

  const teeth = (x0, x1, y, step = 12) => { let s = ''; for (let x = x0; x < x1; x += step) s += `<rect x="${x}" y="${y}" width="${step - 5}" height="5" fill="#1a1d21"/>`; return s; };
  const vents = (x0, x1, y, h, step = 22) => { let s = ''; for (let x = x0; x < x1; x += step) s += `<rect x="${x}" y="${y}" width="10" height="${h}" rx="3" fill="#0b0c0e"/>`; return s; };
  const flash = (x, y, r) => `<g class="flash"><ellipse cx="${x - r * 0.6}" cy="${y}" rx="${r * 1.3}" ry="${r * 0.6}" fill="url(#gFlash)"/>
    <polygon points="${x},${y} ${x - r * 2},${y - r * 0.35} ${x - r * 0.9},${y} ${x - r * 2},${y + r * 0.35}" fill="#fff6c8" opacity=".9"/>
    <polygon points="${x},${y} ${x - r * 0.7},${y - r * 0.9} ${x - r * 0.4},${y} ${x - r * 0.7},${y + r * 0.9}" fill="#ffd25a" opacity=".85"/></g>`;

  const GUNS = {
    rifle: `
      ${flash(0, 71, 46)}
      <rect x="0" y="62" width="30" height="18" rx="3" fill="url(#gMetalHi)"/>
      <rect x="28" y="66" width="140" height="10" fill="url(#gMetal)"/>
      <polygon points="150,66 168,66 168,40 158,40 150,50" fill="url(#gMetal)"/>
      <rect x="160" y="48" width="165" height="44" rx="7" fill="url(#gTan)"/>${vents(172, 312, 58, 22)}
      <rect x="165" y="38" width="292" height="12" fill="url(#gMetalHi)"/>${teeth(167, 455, 34)}
      <rect x="320" y="46" width="140" height="44" rx="4" fill="url(#gMetal)"/>
      <rect x="352" y="56" width="44" height="14" rx="2" fill="#0c0d0f"/>
      <rect x="358" y="10" width="66" height="28" rx="8" fill="url(#gPoly)"/><rect x="356" y="14" width="8" height="20" rx="3" fill="url(#gGlass)"/>
      <rect x="380" y="6" width="14" height="6" rx="2" fill="#2a2d31"/>
      <rect x="452" y="52" width="16" height="8" rx="2" fill="#8e969f"/>
      <path d="M320,90 L460,90 L460,112 L420,118 L332,113 Z" fill="url(#gTan)"/>
      <path d="M338,108 L380,108 L396,192 L354,200 Z" fill="url(#gPoly)"/>
      <path d="M345,130 L384,128 M348,150 L388,148 M351,170 L391,168" stroke="#2c3036" stroke-width="3"/>
      <path d="M396,114 Q398,142 426,138" stroke="url(#gMetal)" stroke-width="6" fill="none"/>
      <path d="M408,114 L404,130" stroke="#8e969f" stroke-width="4" stroke-linecap="round"/>
      <path d="M426,112 L458,108 L474,194 L438,200 Z" fill="url(#gPoly)"/>
      <rect x="458" y="58" width="44" height="18" fill="url(#gMetal)"/>
      <path d="M492,46 L598,58 L598,146 L578,152 L558,124 L492,92 Z" fill="url(#gTan)"/>
      <path d="M520,64 L590,72" stroke="#5b4b33" stroke-width="3"/>`,

    pistol: `
      ${flash(128, 82, 34)}
      <rect x="126" y="70" width="18" height="22" rx="3" fill="url(#gMetal)"/>
      <rect x="140" y="58" width="300" height="48" rx="7" fill="url(#gMetalHi)"/>
      <path d="M380,62 L378,102 M392,62 L390,102 M404,62 L402,102 M416,62 L414,102 M428,62 L426,102" stroke="#2b2f34" stroke-width="4"/>
      <rect x="250" y="66" width="60" height="16" rx="2" fill="#15171a"/>
      <rect x="152" y="48" width="10" height="12" fill="#1a1c1f"/><rect x="152" y="49" width="4" height="4" fill="#3dff8a"/>
      <rect x="414" y="46" width="22" height="13" fill="#1a1c1f"/><rect x="417" y="48" width="4" height="4" fill="#3dff8a"/><rect x="429" y="48" width="4" height="4" fill="#3dff8a"/>
      <path d="M150,106 L438,106 L438,126 L268,126 L256,120 L150,120 Z" fill="url(#gPoly)"/>
      <path d="M264,126 Q262,166 314,160 L334,126" stroke="url(#gPoly)" stroke-width="9" fill="none"/>
      <path d="M296,128 L290,150" stroke="#8e969f" stroke-width="6" stroke-linecap="round"/>
      <path d="M330,120 L438,120 L478,214 L404,222 Z" fill="url(#gPoly)"/>
      <path d="M380,150 L440,146 M388,170 L448,166 M396,190 L456,186" stroke="#2c3036" stroke-width="3"/>`,

    shotgun: `
      ${flash(0, 61, 56)}
      <rect x="0" y="54" width="335" height="14" rx="3" fill="url(#gMetal)"/>
      <rect x="4" y="50" width="8" height="6" fill="#d9d9d9"/>
      <rect x="60" y="70" width="255" height="15" rx="4" fill="url(#gMetal)"/>
      <rect x="110" y="64" width="130" height="34" rx="10" fill="url(#gWood)"/>
      <path d="M126,70 L126,94 M146,70 L146,94 M166,70 L166,94 M186,70 L186,94 M206,70 L206,94 M226,70 L226,94" stroke="#3a210c" stroke-width="5"/>
      <rect x="318" y="46" width="118" height="54" rx="5" fill="url(#gMetalHi)"/>
      <rect x="350" y="56" width="50" height="16" rx="2" fill="#0c0d0f"/>
      <path d="M350,100 Q354,132 388,126" stroke="url(#gMetal)" stroke-width="7" fill="none"/>
      <path d="M364,102 L360,118" stroke="#9aa1a9" stroke-width="5" stroke-linecap="round"/>
      <path d="M434,50 L598,70 L598,152 L572,160 L478,110 L436,104 Z" fill="url(#gWood)"/>
      <path d="M470,70 L590,84" stroke="#b07a46" stroke-width="3" opacity=".6"/>`,

    sniper: `
      ${flash(0, 80, 52)}
      <rect x="0" y="70" width="28" height="21" rx="3" fill="url(#gMetalHi)"/>${vents(4, 26, 74, 12, 8)}
      <rect x="26" y="75" width="275" height="11" fill="url(#gMetal)"/>
      <rect x="292" y="68" width="168" height="38" rx="5" fill="url(#gOd)"/>
      <rect x="325" y="52" width="16" height="18" fill="#1c1f23"/><rect x="430" y="52" width="16" height="18" fill="#1c1f23"/>
      <polygon points="262,22 304,30 304,52 262,60" fill="url(#gPoly)"/>
      <rect x="300" y="30" width="200" height="22" rx="9" fill="url(#gPoly)"/>
      <polygon points="496,28 526,22 526,60 496,54" fill="url(#gPoly)"/>
      <ellipse cx="263" cy="41" rx="5" ry="18" fill="url(#gGlass)"/>
      <rect x="384" y="10" width="24" height="20" rx="3" fill="#24282d"/><rect x="390" y="4" width="12" height="8" rx="2" fill="#3b4047"/>
      <rect x="398" y="40" width="22" height="12" rx="3" fill="#24282d"/>
      <path d="M452,84 L478,104" stroke="url(#gMetalHi)" stroke-width="8" stroke-linecap="round"/><circle cx="481" cy="107" r="9" fill="url(#gMetalHi)"/>
      <path d="M380,106 Q384,134 412,128" stroke="url(#gMetal)" stroke-width="6" fill="none"/>
      <path d="M454,68 L598,80 L598,154 L572,162 L530,126 L486,124 L466,150 L430,150 L448,106 L454,106 Z" fill="url(#gOd)"/>
      <rect x="540" y="66" width="52" height="12" rx="4" fill="#2c3527"/>`
  };

  const el = document.getElementById('gunInner');
  let current = null;

  function show(weapon) {
    if (!el || weapon === current) return;
    current = weapon;
    el.innerHTML = `<svg viewBox="0 0 600 230" xmlns="http://www.w3.org/2000/svg">${DEFS}${GUNS[weapon] || GUNS.rifle}</svg>`;
    el.parentElement.dataset.weapon = weapon;
    restart('switching');
  }
  function restart(cls) {
    const wrap = el.parentElement;
    wrap.classList.remove(cls); void wrap.offsetWidth; wrap.classList.add(cls);
  }
  function fire() {
    restart('recoil');
    el.parentElement.classList.add('firing');
    clearTimeout(fire.t); fire.t = setTimeout(() => el.parentElement.classList.remove('firing'), 60);
  }
  function reload(ms) {
    const wrap = el.parentElement;
    wrap.style.setProperty('--reload', ms + 'ms');
    restart('reloading');
    clearTimeout(reload.t); reload.t = setTimeout(() => wrap.classList.remove('reloading'), ms);
  }
  function visible(on) { if (el) el.parentElement.classList.toggle('hidden', !on); }

  window.Guns = { show, fire, reload, visible };
})();
