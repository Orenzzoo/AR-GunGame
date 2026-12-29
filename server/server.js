'use strict';
/*
 * AR Gun Game LAN server.
 * One device (laptop or Android phone with Termux) on the hotspot runs this.
 * Every phone opens https://<host-ip>:8443 in its browser.
 *
 * Why HTTPS: phone browsers only give a web page the camera on a secure origin.
 * We create a self-signed certificate for the local IP addresses; each phone
 * taps "Advanced -> Proceed" once.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { Game } = require('./game');

const HTTPS_PORT = +process.env.PORT || 8443;
const HTTP_PORT = +process.env.HTTP_PORT || 8080;
const ROOT = path.join(__dirname, '..', 'public');
const CERT_DIR = path.join(__dirname, '..', 'certs');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.bin': 'application/octet-stream'
};

function localIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
  }
  // Put typical hotspot / home ranges first.
  return out.sort((a, b) => score(b) - score(a));
  function score(ip) { return ip.startsWith('192.168.') ? 3 : ip.startsWith('10.') ? 2 : ip.startsWith('172.') ? 1 : 0; }
}

async function getCert(ips) {
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const keyF = path.join(CERT_DIR, 'key.pem'), certF = path.join(CERT_DIR, 'cert.pem'), metaF = path.join(CERT_DIR, 'ips.json');
  const want = JSON.stringify(['127.0.0.1', ...ips].sort());
  if (fs.existsSync(keyF) && fs.existsSync(certF) && fs.existsSync(metaF) && fs.readFileSync(metaF, 'utf8') === want) {
    return { key: fs.readFileSync(keyF), cert: fs.readFileSync(certF) };
  }
  const selfsigned = require('selfsigned');
  const notAfter = new Date(); notAfter.setFullYear(notAfter.getFullYear() + 2);
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'AR Gun Game' }], {
    keySize: 2048, algorithm: 'sha256', notAfterDate: notAfter,
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...ips.map(ip => ({ type: 7, ip }))] }
    ]
  });
  fs.writeFileSync(keyF, pems.private);
  fs.writeFileSync(certF, pems.cert);
  fs.writeFileSync(metaF, want);
  return { key: pems.private, cert: pems.cert };
}

function serveStatic(req, res, joinUrl) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/qr.svg') {
    QRCode.toString(joinUrl, { type: 'svg', margin: 1, color: { dark: '#000', light: '#fff' } })
      .then(svg => { res.writeHead(200, { 'Content-Type': MIME['.svg'], 'Cache-Control': 'no-store' }); res.end(svg); });
    return;
  }
  if (urlPath === '/join-url') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(joinUrl); return; }
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    // ETag so phones re-use what they already downloaded (the AI model is 18 MB).
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', ETag: etag,
      'Cache-Control': urlPath.startsWith('/vendor/') ? 'public, max-age=604800' : 'no-cache' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
}

async function main() {
  const ips = localIPs();
  const host = ips[0] || 'localhost';
  const joinUrl = `https://${host}:${HTTPS_PORT}`;
  const game = new Game({ log: (s) => console.log(new Date().toLocaleTimeString(), s) });

  // PLAIN_HTTP=1 is for testing on this computer only (http://localhost counts as secure for the camera).
  const plain = process.env.PLAIN_HTTP === '1';
  const server = plain
    ? http.createServer((req, res) => serveStatic(req, res, joinUrl))
    : https.createServer(await getCert(ips), (req, res) => serveStatic(req, res, joinUrl));

  // Plain HTTP just sends people to the HTTPS address.
  if (!plain) http.createServer((req, res) => {
    const h = (req.headers.host || host).split(':')[0];
    res.writeHead(302, { Location: `https://${h}:${HTTPS_PORT}${req.url}` });
    res.end();
  }).listen(HTTP_PORT).on('error', () => {});

  const wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });
  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const send = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
    const conn = game.connect(send);
    let id = null;
    ws.on('message', (data) => {
      let msg; try { msg = JSON.parse(data); } catch { return; }
      if (msg.t === 'hello') { id = game.hello(conn, msg); return; }
      if (id) game.handle(id, msg);
    });
    ws.on('close', () => { if (id) game.disconnect(id); });
  });
  // Drop dead phones (screen locked, left the hotspot).
  setInterval(() => {
    for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
  }, 5000);

  server.listen(HTTPS_PORT, '0.0.0.0', async () => {
    console.log('\n  AR GUN GAME server is running\n');
    console.log('  Everyone on the same hotspot / Wi-Fi opens:\n');
    for (const ip of ips) console.log(`     https://${ip}:${HTTPS_PORT}`);
    if (!ips.length) console.log(`     https://localhost:${HTTPS_PORT}   (no network found: turn on the hotspot / Wi-Fi)`);
    console.log('\n  The browser warns about the certificate once: tap "Advanced" -> "Proceed".');
    console.log(`  Print markers: ${joinUrl}/markers.html\n`);
    try { console.log(await QRCode.toString(joinUrl, { type: 'terminal', small: true })); } catch { /* ignore */ }
  });
}

main().catch((e) => { console.error(e); process.exit(1); });
