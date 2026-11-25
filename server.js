/* ============================================================
   AÇIK DENİZ — ÇOK OYUNCULU (MULTIPLAYER) RELAY SUNUCUSU
   Dünya tabanlı: bir oyuncu dünyasını paylaşır (host), diğerleri
   listeden seçip şifreyle katılır. Yalnız gemi durumları aktarılır.
   Kurulum: npm install → npm start   (PORT ortam değişkeni)
   ============================================================ */
'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;

/** rooms: worldId -> { id, name, seed, password, hostId, hostName, players: Map } */
const rooms = new Map();
let nextId = 1;

function send(ws, obj) {
  if (!ws || ws.readyState !== 1) return;
  try { ws.send(JSON.stringify(obj)); } catch (_) {}
}
function broadcast(room, obj, exceptId) {
  const data = JSON.stringify(obj);
  for (const [pid, p] of room.players) {
    if (exceptId != null && pid === exceptId) continue;
    if (p.ws.readyState === 1) { try { p.ws.send(data); } catch (_) {} }
  }
}
function summary(r) {
  return { id: r.id, name: r.name, seed: r.seed, players: r.players.size, locked: !!r.password, host: r.hostName };
}
function snapshotPlayers(r) {
  const out = [];
  for (const [pid, p] of r.players) {
    out.push({ id: pid, name: p.name, ship: p.ship, x: p.state ? p.state.x : 0, z: p.state ? p.state.z : 0 });
  }
  return out;
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Açık Deniz multiplayer relay çalışıyor. WebSocket: wss://<bu-adres>\n');
});
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  let id = null;
  let room = null;
  let name = 'Kaptan';
  let ship = 0;
  let isHost = false;

  function closeRoom(r) {
    broadcast(r, { t: 'hostgone' });
    for (const [, p] of r.players) p.room = null;
    rooms.delete(r.id);
    console.log('[' + r.id + '] Oda kapandı (host ayrıldı)');
  }
  function detach() {
    if (!room) return;
    const r = room;
    r.players.delete(id);
    if (isHost) closeRoom(r);
    else broadcast(r, { t: 'leave', id });
    room = null; isHost = false;
  }

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch (_) { return; }
    if (!m || typeof m.t !== 'string') return;

    switch (m.t) {
      case 'list': {
        const worlds = [];
        for (const r of rooms.values()) worlds.push(summary(r));
        send(ws, { t: 'worlds', worlds });
        break;
      }

      case 'hostworld': {
        if (room) { send(ws, { t: 'error', code: 'inroom', msg: 'Zaten bir dünyadasın.' }); return; }
        if (!id) id = String(nextId++);
        name = (String(m.name || 'Kaptan').trim().slice(0, 18)) || 'Kaptan';
        ship = m.ship | 0;
        const wid = String(m.worldId || '').slice(0, 48) || ('w' + id);
        let r = rooms.get(wid);
        if (r && r.hostId !== id) { send(ws, { t: 'error', code: 'hosted', msg: 'Bu dünya zaten paylaşılıyor.' }); return; }
        if (!r) {
          r = {
            id: wid, name: String(m.worldName || 'Dünya').slice(0, 24),
            seed: (m.seed >>> 0) || 0, password: String(m.password || ''),
            hostId: id, hostName: name, players: new Map(),
          };
          rooms.set(wid, r);
        } else {
          r.password = String(m.password || '');
          r.name = String(m.worldName || r.name).slice(0, 24);
          if (m.seed) r.seed = (m.seed >>> 0);
        }
        isHost = true; room = r;
        const players = snapshotPlayers(r);
        r.players.set(id, { ws, name, ship, state: null, hull: 100 });
        send(ws, { t: 'welcome', id, worldId: r.id, worldName: r.name, seed: r.seed, youAreHost: true, players });
        console.log('[' + r.id + '] HOST ' + name + '#' + id + ' — ' + r.players.size + ' oyuncu');
        break;
      }

      case 'joinworld': {
        if (room) { send(ws, { t: 'error', code: 'inroom', msg: 'Zaten bir dünyadasın.' }); return; }
        if (!id) id = String(nextId++);
        name = (String(m.name || 'Kaptan').trim().slice(0, 18)) || 'Kaptan';
        ship = m.ship | 0;
        const r = rooms.get(String(m.worldId || ''));
        if (!r) { send(ws, { t: 'error', code: 'nohost', msg: 'Bu dünya artık paylaşılmıyor.' }); return; }
        if (r.password && String(m.password || '') !== r.password) { send(ws, { t: 'error', code: 'badpass', msg: 'Şifre yanlış.' }); return; }
        isHost = false; room = r;
        const players = snapshotPlayers(r);
        r.players.set(id, { ws, name, ship, state: null, hull: 100 });
        send(ws, { t: 'welcome', id, worldId: r.id, worldName: r.name, seed: r.seed, youAreHost: false, players });
        broadcast(r, { t: 'join', id, name, ship }, id);
        console.log('[' + r.id + '] ' + name + '#' + id + ' katıldı — ' + r.players.size + ' oyuncu');
        break;
      }

      case 'state': {
        if (!room) return;
        const p = room.players.get(id); if (!p) return;
        p.state = { x: +m.x || 0, z: +m.z || 0, th: +m.th || 0, v: +m.v || 0 };
        if (typeof m.hull === 'number') p.hull = m.hull;
        if (typeof m.ship === 'number') p.ship = m.ship | 0;
        broadcast(room, { t: 'state', id, name: p.name, x: p.state.x, z: p.state.z, th: p.state.th, v: p.state.v, hull: p.hull, ship: p.ship }, id);
        break;
      }

      case 'ship': {
        if (!room) return;
        const p = room.players.get(id); if (!p) return;
        p.ship = m.ship | 0;
        broadcast(room, { t: 'ship', id, ship: p.ship }, id);
        break;
      }

      case 'chat': {
        if (!room) return;
        const msg = String(m.msg || '').slice(0, 200);
        if (!msg) return;
        broadcast(room, { t: 'chat', id, name, msg });
        break;
      }

      case 'horn': {
        if (!room) return;
        broadcast(room, { t: 'horn', id }, id);
        break;
      }

      /* ---- HOST: dünya durumu (hava/saat/alınan hazineler/variller) ---- */
      case 'world': {
        if (!room || !isHost) return;
        broadcast(room, { t: 'world', tod: m.tod, day: m.day, wx: m.wx, taken: m.taken, barrels: m.barrels }, id);
        break;
      }
      case 'treasureTaken': {
        if (!room) return;
        broadcast(room, { t: 'treasureTaken', idx: m.idx | 0 }, id);
        break;
      }
      case 'barrelTaken': {
        if (!room) return;
        broadcast(room, { t: 'barrelTaken', bid: String(m.bid) }, id);
        break;
      }
      case 'sendmoney': {
        if (!room) return;
        const to = String(m.to || '');
        const amt = Math.floor(+m.amount || 0);
        if (to === id || amt <= 0 || amt > 100000000) return;
        const tp = room.players.get(to);
        if (!tp) { send(ws, { t: 'error', code: 'notarget', msg: 'Kaptan bulunamadı.' }); return; }
        send(tp.ws, { t: 'money', from: id, fromName: name, amount: amt });
        send(ws, { t: 'moneySent', toName: tp.name, amount: amt });
        break;
      }

      case 'leave': { detach(); break; }
    }
  });

  ws.on('close', () => { try { detach(); } catch (_) {} });
  ws.on('error', () => { try { detach(); } catch (_) {} });
});

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) { try { ws.terminate(); } catch (_) {} return; }
    ws.isAlive = false;
    try { ws.ping(); } catch (_) {}
  });
}, 30000);

server.listen(PORT, () => {
  console.log('🌐 Açık Deniz multiplayer relay hazır — port ' + PORT);
});