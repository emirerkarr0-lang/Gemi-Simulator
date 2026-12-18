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
    r.alive = false;
    broadcast(r, { t: 'hostgone' });
    rooms.delete(r.id);
    console.log('[' + r.id + '] Oda kapandı (host ayrıldı)');
  }
  function detach() {
    if (!room) return;
    const r = room;
    if (r.alive) {
      r.players.delete(id);
      if (isHost) closeRoom(r);
      else broadcast(r, { t: 'leave', id });
    }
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
        if (room) { if (room.alive) { send(ws, { t: 'error', code: 'inroom', msg: 'Zaten bir dünyadasın.' }); return; } room = null; isHost = false; }
        if (!id) id = String(nextId++);
        name = (String(m.name || 'Kaptan').trim().slice(0, 18)) || 'Kaptan';
        ship = m.ship | 0;
        const wid = String(m.worldId || '').slice(0, 48) || ('w' + id);
        let r = rooms.get(wid);
        if (r && r.hostId !== id) { send(ws, { t: 'error', code: 'hosted', msg: 'Bu dünya zaten paylaşılıyor.' }); return; }
        const maxP = Math.max(2, Math.min(12, m.maxPlayers | 0 || 8));
        const fresh = !!m.fresh;
        if (!r) {
          r = {
            id: wid, name: String(m.worldName || 'Dünya').slice(0, 24),
            seed: (m.seed >>> 0) || 0, password: String(m.password || ''),
            hostId: id, hostName: name, players: new Map(),
            banned: new Set(), maxPlayers: maxP, fresh, alive: true,
          };
          rooms.set(wid, r);
        } else {
          r.password = String(m.password || '');
          r.name = String(m.worldName || r.name).slice(0, 24);
          if (m.seed) r.seed = (m.seed >>> 0);
          r.maxPlayers = maxP; r.fresh = fresh;
        }
        isHost = true; room = r;
        const players = snapshotPlayers(r);
        r.players.set(id, { ws, name, ship, state: null, hull: 100 });
        send(ws, { t: 'welcome', id, worldId: r.id, worldName: r.name, seed: r.seed, youAreHost: true, fresh: r.fresh, maxPlayers: r.maxPlayers, players });
        console.log('[' + r.id + '] HOST ' + name + '#' + id + ' — ' + r.players.size + ' oyuncu');
        break;
      }

      case 'joinworld': {
        if (room) { if (room.alive) { send(ws, { t: 'error', code: 'inroom', msg: 'Zaten bir dünyadasın.' }); return; } room = null; isHost = false; }
        if (!id) id = String(nextId++);
        name = (String(m.name || 'Kaptan').trim().slice(0, 18)) || 'Kaptan';
        ship = m.ship | 0;
        const r = rooms.get(String(m.worldId || ''));
        if (!r) { send(ws, { t: 'error', code: 'nohost', msg: 'Bu dünya artık paylaşılmıyor.' }); return; }
        if (r.banned && r.banned.has(name)) { send(ws, { t: 'error', code: 'banned', msg: 'Bu dünyadan banlandın.' }); return; }
        if (r.players.size >= (r.maxPlayers || 8)) { send(ws, { t: 'error', code: 'full', msg: 'Oda dolu.' }); return; }
        if (r.password && String(m.password || '') !== r.password) { send(ws, { t: 'error', code: 'badpass', msg: 'Şifre yanlış.' }); return; }
        isHost = false; room = r;
        const players = snapshotPlayers(r);
        const spawnIdx = r.players.size;
        const sa = spawnIdx * (Math.PI * 2 / 8), sR = 70;
        const spawn = { x: Math.cos(sa) * sR, z: Math.sin(sa) * sR };
        r.players.set(id, { ws, name, ship, state: null, hull: 100 });
        send(ws, { t: 'welcome', id, worldId: r.id, worldName: r.name, seed: r.seed, youAreHost: false, fresh: r.fresh, maxPlayers: r.maxPlayers, spawn, players });
        broadcast(r, { t: 'join', id, name, ship }, id);
        console.log('[' + r.id + '] ' + name + '#' + id + ' katıldı — ' + r.players.size + ' oyuncu');
        break;
      }

      case 'state': {
        if (!room || !room.alive) return;
        const p = room.players.get(id); if (!p) return;
        p.state = { x: +m.x || 0, z: +m.z || 0, th: +m.th || 0, v: +m.v || 0 };
        if (typeof m.hull === 'number') p.hull = Math.max(0, Math.min(1e6, m.hull));
        if (typeof m.ship === 'number') p.ship = m.ship | 0;
        // Liderlik tablosu için: para / toplanan hazine / tutulan balık (güvenli aralıkta)
        if (typeof m.money === 'number') p.money = Math.max(0, Math.min(1e12, Math.floor(m.money)));
        if (typeof m.tr === 'number') p.tr = Math.max(0, Math.min(1e6, m.tr | 0));
        if (typeof m.ft === 'number') p.ft = Math.max(0, Math.min(1e6, m.ft | 0));
        broadcast(room, { t: 'state', id, name: p.name, x: p.state.x, z: p.state.z, th: p.state.th, v: p.state.v, hull: p.hull, ship: p.ship, money: p.money | 0, tr: p.tr | 0, ft: p.ft | 0 }, id);
        break;
      }

      case 'ship': {
        if (!room || !room.alive) return;
        const p = room.players.get(id); if (!p) return;
        p.ship = m.ship | 0;
        broadcast(room, { t: 'ship', id, ship: p.ship }, id);
        break;
      }

      case 'chat': {
        if (!room || !room.alive) return;
        const msg = String(m.msg || '').slice(0, 200);
        if (!msg) return;
        broadcast(room, { t: 'chat', id, name, msg });
        break;
      }

      /* Uyarı mesajı: tüm kaptanlara VEYA seçilen kaptana (GamePass istemcide kontrol edilir).
         Sunucu doğrulaması: boş/uzun mesaj, kendine gönderme, geçersiz hedef ve spam limiti.
         Ücret istemcide doğrulanmış gönderimden (alertSent) sonra düşülür. */
      case 'alert': {
        if (!room || !room.alive) return;
        const p = room.players.get(id); if (!p) return;
        const now = Date.now();
        if (p.lastAlertAt && now - p.lastAlertAt < 4000) {
          send(ws, { t: 'error', code: 'alertrate', msg: 'Çok hızlı uyarı gönderiyorsun — biraz bekle.' });
          return;
        }
        p.alertTimes = (Array.isArray(p.alertTimes) ? p.alertTimes : []).filter(t => now - t < 30000);
        if (p.alertTimes.length >= 4) {
          send(ws, { t: 'error', code: 'alertrate', msg: 'Uyarı limiti aşıldı — biraz bekle.' });
          return;
        }
        const msg = String(m.msg == null ? '' : m.msg).replace(/\s+/g, ' ').trim();
        if (!msg) { send(ws, { t: 'error', code: 'badmsg', msg: 'Uyarı mesajı boş olamaz.' }); return; }
        if (msg.length > 160) { send(ws, { t: 'error', code: 'badmsg', msg: 'Uyarı mesajı çok uzun (en fazla 160 karakter).' }); return; }
        const to = (m.to != null && String(m.to) !== '') ? String(m.to) : '';
        if (to) {
          if (to === id) { send(ws, { t: 'error', code: 'badto', msg: 'Kendine uyarı gönderemezsin.' }); return; }
          const tp = room.players.get(to);
          if (!tp) { send(ws, { t: 'error', code: 'notarget', msg: 'Hedef kaptan odada değil.' }); return; }
          p.lastAlertAt = now; p.alertTimes.push(now);
          send(tp.ws, { t: 'alert', id, name: p.name, msg, to, toName: tp.name });   // YALNIZ hedefe
          send(ws, { t: 'alertSent', toName: tp.name, to });
        } else {
          p.lastAlertAt = now; p.alertTimes.push(now);
          broadcast(room, { t: 'alert', id, name: p.name, msg }, id);                 // mevcut davranış
          send(ws, { t: 'alertSent', toName: '' });
        }
        break;
      }

      case 'horn': {
        if (!room || !room.alive) return;
        broadcast(room, { t: 'horn', id }, id);
        break;
      }

      /* ---- HOST: dünya durumu (hava/saat/alınan hazineler/variller) ---- */
      case 'world': {
        if (!room || !isHost) return;
        broadcast(room, { t: 'world', tod: m.tod, day: m.day, wx: m.wx, tgen: (m.tgen >>> 0) || 0, taken: m.taken, barrels: m.barrels }, id);
        break;
      }
      case 'treasureTaken': {
        if (!room || !room.alive) return;
        broadcast(room, { t: 'treasureTaken', idx: m.idx | 0 }, id);
        break;
      }
      /* ---- HAZİNE SIFIRLAMA: odaya yayılır (gönderen de uygular; gen monoton artar) ---- */
      case 'treasureReset': {
        if (!room || !room.alive) return;
        const gen = (m.gen >>> 0) || 0;
        if (!gen) return;
        broadcast(room, { t: 'treasureReset', gen });
        break;
      }
      case 'barrelTaken': {
        if (!room || !room.alive) return;
        broadcast(room, { t: 'barrelTaken', bid: String(m.bid) }, id);
        break;
      }
      case 'sendmoney': {
        if (!room || !room.alive) return;
        const to = String(m.to || '');
        const amt = Math.floor(+m.amount || 0);
        if (to === id || amt <= 0 || amt > 100000000) return;
        const tp = room.players.get(to);
        if (!tp) { send(ws, { t: 'error', code: 'notarget', msg: 'Kaptan bulunamadı.' }); return; }
        send(tp.ws, { t: 'money', from: id, fromName: name, amount: amt });
        send(ws, { t: 'moneySent', toName: tp.name, amount: amt });
        break;
      }

      /* ---- kurucu araçları ---- */
      case 'roomconfig': {
        if (!room || !isHost) return;
        if (typeof m.fresh === 'boolean') room.fresh = m.fresh;
        if (m.maxPlayers) room.maxPlayers = Math.max(2, Math.min(12, m.maxPlayers | 0));
        if (typeof m.password === 'string') room.password = m.password;
        send(ws, { t: 'roomconfig', fresh: room.fresh, maxPlayers: room.maxPlayers });
        break;
      }
      case 'kick': {
        if (!room || !isHost) return;
        const to = String(m.to || ''); const tp = room.players.get(to);
        if (!tp) return;
        send(tp.ws, { t: 'kicked', reason: 'Kurucu seni odadan attı.' });
        room.players.delete(to);
        broadcast(room, { t: 'leave', id: to });
        setTimeout(() => { try { tp.ws.close(); } catch (_) {} }, 40);
        break;
      }
      case 'ban': {
        if (!room || !isHost) return;
        const to = String(m.to || ''); const tp = room.players.get(to);
        if (!tp) return;
        room.banned.add(tp.name);
        send(tp.ws, { t: 'kicked', reason: 'Kurucu seni banladı.' });
        room.players.delete(to);
        broadcast(room, { t: 'leave', id: to });
        setTimeout(() => { try { tp.ws.close(); } catch (_) {} }, 40);
        break;
      }
      case 'clearbans': {
        if (!room || !isHost) return;
        room.banned.clear();
        send(ws, { t: 'bansCleared' });
        break;
      }
      case 'closeroom': {
        if (!room || !isHost) return;
        closeRoom(room);
        room = null; isHost = false;
        send(ws, { t: 'roomclosed' });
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