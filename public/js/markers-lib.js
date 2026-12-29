/* Draw game markers (needs vendor/cv.js, aruco.js, dict-4x4-32.js and config.js loaded first). */
(function () {
  let dict = null;
  function bits(id) {
    if (!dict) dict = new AR.Dictionary(CFG.DICTIONARY);
    return dict.codeList[id]; // 16 chars, row-major, '1' = white cell
  }

  // SVG: white quiet zone (1 cell) + black border (1 cell) + 4x4 data = 8x8 cells
  function svg(id, opts = {}) {
    const b = bits(id);
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"${opts.size ? ` width="${opts.size}" height="${opts.size}"` : ''}>`;
    s += '<rect width="8" height="8" fill="#fff"/><rect x="1" y="1" width="6" height="6" fill="#000"/>';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (b[y * 4 + x] === '1') s += `<rect x="${x + 2}" y="${y + 2}" width="1" height="1" fill="#fff"/>`;
    return s + '</svg>';
  }

  // Canvas: draws the 6x6 black square (with a white quiet zone around it) centred at 0,0 of the current transform.
  function draw(ctx, id, size) {
    const b = bits(id), c = size / 6;
    ctx.fillStyle = '#fff'; ctx.fillRect(-size / 2 - c, -size / 2 - c, size + 2 * c, size + 2 * c);
    ctx.fillStyle = '#000'; ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.fillStyle = '#fff';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (b[y * 4 + x] === '1') ctx.fillRect(-size / 2 + (x + 1) * c, -size / 2 + (y + 1) * c, c + 0.5, c + 0.5);
  }

  window.Markers = { svg, draw, bits };
})();
