// Co-op for up to 4. The city runs off a shared clock, so only the players themselves are sent.
// Two carriers, same behaviour: the live room when opened as a claude.ai link, or server.mjs when self-hosted.
//
// One message says everything about one player, so a lost or late one does no harm:  { p, g }
//   p = [x, y, z, yaw, speed]
//   g = { r: [seed, round], s: state letter, d: gun in hand 0|1, k: a beat every 3 s, so a sleeping page can be told from a quiet player, e: the last few events [n, type, ...], w: street characters he is dealing with,
//         c: the car he drives [id, x, z, heading, steering, speed] or null }
// Nothing that comes in is trusted: cleanMsg() rebuilds every message field by field. server.mjs uses the same function.
export const MAX = 4;
const STATES = 'bhcdowl'; // briefing, hunting, captive, down, out, round won, round lost
const TYPES = new Set(['th', 'neu', 'tgt', 'won', 'bang', 'fell', 'held', 'free', 'hp']);
const num = (v, top = 1e4) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < top ? v : 0);
const whole = (v, a, b) => (Number.isInteger(v) && v >= a && v <= b ? v : null);
const word = (v) => typeof v === 'string' && v.length <= 96 && /^[\x20-\x7e]*$/.test(v) && !(v in {});
const fine = (v) => (typeof v === 'number' ? Number.isFinite(v) && Math.abs(v) < 1e10 : word(v));

function cleanGame(g) {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
  const c = Array.isArray(g.c) && g.c.length === 6 && (whole(g.c[0], 0, 1e6) !== null || word(g.c[0])) && g.c.slice(1).every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e4) ? [g.c[0], g.c[1], g.c[2], g.c[3], Math.max(-1, Math.min(1, g.c[4])), Math.max(-12, Math.min(40, g.c[5]))] : null;
  const seed = Array.isArray(g.r) ? whole(g.r[0], 1, 2 ** 31) : null, round = Array.isArray(g.r) ? whole(g.r[1], 0, 99999) : null, e = [], w = [];
  if (Array.isArray(g.e)) for (const q of g.e.slice(-8)) if (Array.isArray(q) && q.length >= 2 && q.length <= 12 && whole(q[0], 0, 1e9) !== null && TYPES.has(q[1]) && q.every(fine)) e.push(q.slice());
  if (Array.isArray(g.w)) for (const q of g.w.slice(0, 2)) if (Array.isArray(q) && q.length <= 12 && q.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6)) w.push(q.slice());
  return { r: seed !== null && round !== null ? [seed, round] : null, s: typeof g.s === 'string' && g.s.length === 1 && STATES.includes(g.s) ? g.s : 'b', d: g.d === 1 ? 1 : 0, k: whole(g.k, 0, 999) ?? 0, e, w, c };
}
/** { p, g } rebuilt from anything, or null when there is no position in it. */
export function cleanMsg(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.p) || m.p.length > 8) return null;
  return { p: [num(m.p[0]), num(m.p[1]), num(m.p[2]), num(m.p[3]), Math.min(12, Math.max(0, num(m.p[4])))], g: cleanGame(m.g) };
}

export const cleanCode = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);

/**
 * Resolves { id, send({p, g}), leave() } or throws Error with a readable message.
 * onPlayers(Map id -> {p, g} of the others, [ids of everybody, own included, longest here first])
 */
export async function join(code, onPlayers, onLost) {
  const hosted = !!window.claude?.use;
  return hosted ? viaRoom(code, onPlayers, onLost) : viaSocket(code, onPlayers, onLost);
}

async function viaRoom(code, onPlayers, onLost) {
  const room = await Promise.race([window.claude.use('room'), new Promise((r) => setTimeout(r, 15000, null))]);
  if (!room) throw new Error('Playing together is not available in this view.');
  let R; try { R = await room.join('ts-' + code); } catch { throw new Error('Could not reach that party. Try again.'); }
  const t0 = Date.now(); await R.presence({ t0 });
  const order = (ps) => ps.filter((q) => q.kind === 'viewer' && Number.isFinite(q.presence.t0)).sort((a, b) => a.presence.t0 - b.presence.t0 || (a.peer < b.peer ? -1 : 1));
  await new Promise((r) => setTimeout(r, 1800)); // let everyone already here answer
  const now = order(R.peers()), me = now.findIndex((q) => q.sameTab);
  if (me >= MAX) { await R.leave(); throw new Error('That party already has 4 players.'); }
  let own = me >= 0 ? now[me].peer : null;
  // This is called whenever anybody changes, yourself included. Whoever said nothing new keeps the very same message, so nobody takes it for news.
  let known = new Map(); const show = (peers) => {
    const m = new Map(), ids = [], seen = new Map();
    for (const q of order(peers).slice(0, MAX)) {
      const id = String(q.peer); ids.push(id); if (q.sameTab) { own = q.peer; continue; }
      const k = known.get(id), v = k && k.src === q.presence ? k : { src: q.presence, msg: cleanMsg(q.presence) }; seen.set(id, v); if (v.msg) m.set(id, v.msg);
    }
    known = seen; onPlayers(m, ids);
  };
  R.onPeers(({ peers }) => show(peers), () => onLost()); show(R.peers());
  return { get id() { return own === null ? 'me' : String(own); }, send: (m) => { R.presence({ p: m.p, g: m.g }).catch(() => {}); }, leave: () => R.leave() };
}

function viaSocket(code, onPlayers, onLost) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?party=${encodeURIComponent(code)}`), m = new Map(), here = new Set(); let live = false, id = null;
    const tell = () => onPlayers(m, [...here].sort((a, b) => a - b)); // the server hands out rising numbers
    ws.onmessage = (e) => {
      let d; try { d = JSON.parse(e.data); } catch { return; } if (!d || typeof d !== 'object') return; const from = typeof d.id === 'string' && /^\d{1,12}$/.test(d.id) ? d.id : null;
      if (d.k === 'full') { rej(new Error('That party already has 4 players.')); ws.close(); }
      else if (d.k === 'in' && from) { live = true; id = from; here.add(id); if (Array.isArray(d.all)) for (const q of d.all.slice(0, MAX)) if (/^\d{1,12}$/.test(q)) here.add(String(q)); res({ get id() { return id; }, send: (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, leave: () => { live = false; ws.close(); } }); tell(); }
      else if (d.k === 'p' && from) { const c = cleanMsg(d); if (c && (m.has(from) || m.size < MAX - 1)) { here.add(from); m.set(from, c); tell(); } }
      else if (d.k === 'out' && from) { here.delete(from); m.delete(from); tell(); }
    };
    ws.onclose = () => { if (live) { live = false; m.clear(); here.clear(); onLost(); } else rej(new Error('Could not reach the game server.')); };
  });
}
