// Self-hosted server: serves the game and relays up to 4 players per party.  npm install && npm start
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { cleanMsg } from './src/net.js';

const root = dirname(fileURLToPath(import.meta.url)), PORT = process.env.PORT || 8080, MAX = 4;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const open = /^\/(index\.html|src\/[\w./-]+\.js|vendor\/[\w./-]+\.js|ads\/[\w-]+\.webp)$/;

const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    p = normalize(p).replace(/\\/g, '/'); if (!open.test(p) || p.includes('..')) throw 0;
    const body = await readFile(join(root, p)); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
});

const parties = new Map(); let next = 1;
const RATE = 25, BURST = 50; // messages a second from one player; what is over is dropped, a later one says it all again
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws, req) => {
  const code = (new URL(req.url, 'http://x').searchParams.get('party') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  if (!code) return ws.close();
  const party = parties.get(code) || new Map(); parties.set(code, party);
  if (party.size >= MAX) { ws.send('{"k":"full"}'); return ws.close(); }
  const id = String(next++), tell = (o) => { const s = JSON.stringify(o); for (const c of party.values()) if (c !== ws && c.readyState === 1) c.send(s); };
  party.set(id, ws); ws.send(JSON.stringify({ k: 'in', id, all: [...party.keys()] }));
  for (const c of party.values()) if (c !== ws && c.last) ws.send(c.last); // a late joiner sees at once who is here and which round it is
  ws.alive = true; ws.on('pong', () => { ws.alive = true; });
  let left = BURST, at = Date.now();
  ws.on('message', (raw, binary) => {
    const now = Date.now(); left = Math.min(BURST, left + (now - at) / 1000 * RATE); at = now; if (binary || left < 1) return; left--;
    let m; try { m = cleanMsg(JSON.parse(raw)); } catch { return; } if (!m) return;
    const o = { k: 'p', id, p: m.p, g: m.g }; ws.last = JSON.stringify(o); tell(o);
  });
  ws.on('close', () => { party.delete(id); tell({ k: 'out', id }); if (!party.size) parties.delete(code); });
  ws.on('error', () => ws.terminate());
});
// A line that died without a word gives its place in the party back.
setInterval(() => { for (const ws of wss.clients) { if (ws.alive === false) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 20000);
server.listen(PORT, () => console.log(`Times Square on http://localhost:${PORT}`));
