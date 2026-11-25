/* ============================================================
   AÇIK DENİZ — ÇOK OYUNCULU (MULTIPLAYER) RELAY SUNUCUSU
   ------------------------------------------------------------
   Oyunun kendisi tamamen tarayıcıda çalışır. Bu sunucu YALNIZ
   oyuncuların gemi durumlarını (konum / yön / gemi tipi) odalar
   arasında aktarır (relay). Oyun fiziği istemcidedir.

   Kurulum:
     npm install
     npm start
   Varsayılan port 8080'dir (PORT ortam değişkeniyle değiştirilebilir).

   Aynı odadaki her oyuncu aynı "oda tohumunda" (world seed) olmalıdır;
   oda tohumunu odada ilk bağlanan oyuncu belirler ve sunucu bunu
   yeni gelenlere bildirir.
   ============================================================ */
'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;

/** rooms: oda adı -> (oyuncuId -> oyuncu) */
const rooms = new Map();
let nextId = 1;

function getRoom(name) {
  let r = rooms.get(name);
  if (!r) { r = new Map(); rooms.set(name, r); }
  return r;
}

function send(ws, obj) {
  if (!ws || ws.readyState !== 1) return;
  try { ws.send(JSON.stringify(obj)); } catch (_) {}
}

function broadcast(room, obj, exceptId) {
  const data = JSON.stringify(obj);
  for (const [id, p] of room) {
    if (exceptId != null && id === exceptId) continue;
    if (p.ws.readyState === 1) { try { p.ws.send(data); } catch (_) {} }
  }
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Açık Deniz multiplayer sunucusu çalışıyor.\nWebSocket adresi: ws://localhost:' + PORT + '\n');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  let id = null;         // oyuncu kimliği
  let roomName = null;   // bulunduğu oda
  let name = 'Kaptan';

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch (_) { return; }
    if (!m || typeof m.t !== 'string') return;

    switch (m.t) {
      /* ---- ODAYA KATIL ---- */
      case 'join': {
        if (id) return;                                   // zaten katıldı
        id = String(nextId++);
        name = (String(m.name || 'Kaptan').trim().slice(0, 18)) || 'Kaptan';
        roomName = (String(m.room || 'genel').trim().slice(0, 24)) || 'genel';
        const R = getRoom(roomName);

        // Oda tohumu: odada zaten biri varsa onun tohumu geçerli, yoksa yeni gelenin tohumu.
        let roomSeed = 0;
        for (const [, p] of R) { if (p.seed) { roomSeed = p.seed; break; } }
        if (!roomSeed) roomSeed = (m.seed >>> 0) || 0;

        const players = [];
        for (const [pid, p] of R) {
          players.push({
            id: pid, name: p.name, ship: p.ship,
            x: p.state ? p.state.x : 0, z: p.state ? p.state.z : 0,
          });
        }

        R.set(id, { ws, name, ship: (m.ship | 0), seed: roomSeed, state: null, hull: 100 });
        send(ws, { t: 'welcome', id, room: roomName, seed: roomSeed, players });
        broadcast(R, { t: 'join', id, name, ship: (m.ship | 0) }, id);
        console.log('[' + roomName + '] ' + name + '#' + id + ' katıldı (' + R.size + ' oyuncu)');
        break;
      }

      /* ---- GEMİ DURUMU (aktarılır) ---- */
      case 'state': {
        if (!id || !roomName) return;
        const R = rooms.get(roomName); if (!R) return;
        const p = R.get(id); if (!p) return;
        p.state = { x: +m.x || 0, z: +m.z || 0, th: +m.th || 0, v: +m.v || 0 };
        if (typeof m.hull === 'number') p.hull = m.hull;
        if (typeof m.ship === 'number') p.ship = m.ship | 0;
        broadcast(R, {
          t: 'state', id, name: p.name,
          x: p.state.x, z: p.state.z, th: p.state.th, v: p.state.v,
          hull: p.hull, ship: p.ship,
        }, id);
        break;
      }

      /* ---- GEMİ DEĞİŞİKLİĞİ ---- */
      case 'ship': {
        if (!id || !roomName) return;
        const R = rooms.get(roomName); if (!R) return;
        const p = R.get(id); if (!p) return;
        p.ship = m.ship | 0;
        broadcast(R, { t: 'ship', id, ship: p.ship }, id);
        break;
      }

      /* ---- SOHBET ---- */
      case 'chat': {
        if (!id || !roomName) return;
        const msg = String(m.msg || '').slice(0, 200);
        if (!msg) return;
        const R = rooms.get(roomName); if (!R) return;
        broadcast(R, { t: 'chat', id, name, msg });
        break;
      }

      /* ---- KORNA ---- */
      case 'horn': {
        if (!id || !roomName) return;
        const R = rooms.get(roomName); if (!R) return;
        broadcast(R, { t: 'horn', id }, id);
        break;
      }
    }
  });

  function cleanup() {
    if (!id || !roomName) return;
    const R = rooms.get(roomName);
    if (R) {
      R.delete(id);
      broadcast(R, { t: 'leave', id });
      console.log('[' + roomName + '] ' + name + '#' + id + ' ayrıldı (' + R.size + ' oyuncu)');
      if (R.size === 0) rooms.delete(roomName);
    }
    id = null; roomName = null;
  }
  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

/* Ölü bağlantıları temizle (30 sn'de bir ping). */
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) { try { ws.terminate(); } catch (_) {} return; }
    ws.isAlive = false;
    try { ws.ping(); } catch (_) {}
  });
}, 30000);

server.listen(PORT, () => {
  console.log('🌐 Açık Deniz multiplayer sunucusu hazır:  ws://localhost:' + PORT);
});
