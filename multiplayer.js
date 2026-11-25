import * as THREE from 'three';

/* ============================================================
   ÇOK OYUNCULU (MULTIPLAYER) — İSTEMCİ TARAFI
   ------------------------------------------------------------
   Diğer kaptanların gemilerini WebSocket üzerinden alıp sahnede
   "hayalet gemi" olarak gösterir. Sunucu yalnız aktarım (relay)
   yapar; oyun fiziği her istemcide kendi içinde çalışır.
   ============================================================ */

const CFG_KEY = 'acikdeniz_mp_v1';
const SEND_HZ = 12;                 // saniyede gönderim
const SEND_DT = 1 / SEND_HZ;
const PEER_TIMEOUT = 8;             // sn: haber alınamazsa oyuncu düşürülür
const MAX_CHAT = 60;

const S = {
  deps: null,
  ws: null,
  connected: false,
  joined: false,
  myId: null,
  room: '',
  name: 'Kaptan',
  serverSeed: 0,
  peers: new Map(),                 // id -> peer
  ui: {},                           // DOM referansları
  sendAcc: 0,
  lastShip: -1,
  chat: [],
  cfg: { name: 'Kaptan', room: 'genel', url: '' },
};

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lerp = (a, b, t) => a + (b - a) * t;
function angLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
const $id = id => document.getElementById(id);
const nowSec = () => performance.now() / 1000;

/* ---- localStorage ayarları ---- */
function loadCfg() {
  try {
    const raw = localStorage.getItem(CFG_KEY);
    if (raw) { const o = JSON.parse(raw); if (o && typeof o === 'object') S.cfg = Object.assign(S.cfg, o); }
  } catch (_) {}
}
function saveCfg() {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(S.cfg)); } catch (_) {}
}

/* ---- Durum satırı ---- */
function setStatus(text, kind) {
  const el = S.ui.status;
  if (!el) return;
  el.textContent = text;
  el.className = 'mp-status' + (kind ? ' mp-' + kind : '');
}

/* ---- Panel aç/kapa ---- */
function openPanel() {
  if (!S.ui.panel) return;
  prefillInputs();
  refreshSeedUI();
  renderPlayers();
  renderChat();
  S.ui.panel.classList.add('open');
  syncButtons();
}
function closePanel() {
  if (S.ui.panel) S.ui.panel.classList.remove('open');
}

/* ---- Form alanlarını doldur ---- */
function defaultUrl() {
  const host = (location.hostname && location.hostname !== '') ? location.hostname : 'localhost';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return proto + '://' + host + ':8080';
}
function prefillInputs() {
  if (S.ui.name) S.ui.name.value = S.cfg.name || '';
  if (S.ui.room) S.ui.room.value = S.cfg.room || 'genel';
  if (S.ui.url) S.ui.url.value = S.cfg.url || defaultUrl();
}

/* ---- Tohum kutusu ---- */
function refreshSeedUI() {
  const mySeed = S.deps ? (S.deps.getSeed() >>> 0) : 0;
  if (S.ui.mySeed) S.ui.mySeed.textContent = mySeed ? mySeed : '—';
  if (S.ui.roomSeed) S.ui.roomSeed.textContent = S.serverSeed ? S.serverSeed : '—';
  const mismatch = S.connected && S.serverSeed && mySeed && (S.serverSeed >>> 0) !== (mySeed >>> 0);
  if (S.ui.align) S.ui.align.style.display = mismatch ? '' : 'none';
  if (S.ui.seedNote) {
    S.ui.seedNote.style.display = mismatch ? '' : 'none';
    if (mismatch) S.ui.seedNote.textContent = '⚠️ Odadaki diğer oyuncularla aynı denizde olmak için oda tohumunu yükle.';
  }
}

/* ---- Bağlantı düğmelerini duruma göre göster ---- */
function syncButtons() {
  const on = S.connected || S.joined;
  if (S.ui.connect) S.ui.connect.style.display = on ? 'none' : '';
  if (S.ui.disconnect) S.ui.disconnect.style.display = on ? '' : 'none';
  if (S.ui.hud) S.ui.hud.style.display = S.connected ? '' : 'none';
}

/* ============================================================
   BAĞLANTI
   ============================================================ */
function send(obj) {
  if (!S.ws || S.ws.readyState !== 1) return;
  try { S.ws.send(JSON.stringify(obj)); } catch (_) {}
}

function connect() {
  if (S.ws && (S.ws.readyState === 0 || S.ws.readyState === 1)) return;   // zaten bağlı/bağlanıyor

  const name = (S.ui.name && S.ui.name.value || '').trim().slice(0, 18) || 'Kaptan';
  const room = (S.ui.room && S.ui.room.value || '').trim().slice(0, 24) || 'genel';
  const url = (S.ui.url && S.ui.url.value || '').trim() || defaultUrl();

  if (!/^wss?:\/\//i.test(url)) { setStatus('Sunucu adresi ws:// ile başlamalı', 'err'); return; }

  S.cfg = { name, room, url };
  saveCfg();
  S.name = name; S.room = room;

  const local = S.deps ? S.deps.getLocal() : { idx: 0 };
  setStatus('Bağlanıyor: ' + url, 'wait');

  let ws;
  try { ws = new WebSocket(url); }
  catch (e) { setStatus('Bağlanılamadı: ' + e.message, 'err'); return; }
  S.ws = ws;

  ws.onopen = () => {
    if (S.ws !== ws) return;
    setStatus('Katılınıyor...', 'wait');
    send({ t: 'join', name, room, seed: S.deps ? (S.deps.getSeed() >>> 0) : 0, ship: local.idx | 0 });
  };
  ws.onmessage = ev => {
    if (S.ws !== ws) return;
    let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
    handleMessage(m);
  };
  ws.onerror = () => { if (S.ws === ws) setStatus('Bağlantı hatası — sunucu çalışıyor mu?', 'err'); };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    onDisconnected('Bağlantı kapandı');
  };
}

function disconnect() {
  const ws = S.ws;
  S.ws = null;
  if (ws) { try { ws.onclose = null; ws.close(); } catch (_) {} }
  onDisconnected('Ayrıldın');
}

function onDisconnected(reason) {
  S.connected = false; S.joined = false; S.myId = null; S.serverSeed = 0;
  for (const id of [...S.peers.keys()]) removePeer(id);
  setStatus(reason || 'Bağlı değil', '');
  syncButtons();
  refreshSeedUI();
  renderPlayers();
  if (S.ui.hudCount) S.ui.hudCount.textContent = '0';
}

/* ============================================================
   SUNUCU MESAJLARI
   ============================================================ */
function handleMessage(m) {
  if (!m || typeof m.t !== 'string') return;
  switch (m.t) {
    case 'welcome': {
      S.myId = m.id;
      S.connected = true; S.joined = true;
      S.room = m.room || S.room;
      S.serverSeed = (m.seed >>> 0) || 0;
      for (const p of (m.players || [])) {
        const peer = makePeer(p.id, p.name, p.ship);
        if (peer && typeof p.x === 'number') { peer.tx = p.x; peer.tz = p.z; }
      }
      syncButtons();
      refreshSeedUI();
      renderPlayers();
      const mySeed = S.deps ? (S.deps.getSeed() >>> 0) : 0;
      if (S.serverSeed && mySeed && S.serverSeed !== mySeed) {
        setStatus('Bağlı ✓ · ⚠️ Dünya tohumu farklı', 'warn');
        if (S.deps && S.deps.toast) S.deps.toast('⚠️ Oda tohumu (' + S.serverSeed + ') seninkinden farklı. "Oda Dünyasını Yükle" ile eşitle.', 'warn');
      } else {
        setStatus('Bağlı ✓ · oda: ' + S.room, 'ok');
      }
      if (S.deps && S.deps.toast) S.deps.toast('🌐 Çok oyunculu: "' + S.room + '" odasına katıldın');
      break;
    }
    case 'join': {
      makePeer(m.id, m.name, m.ship);
      renderPlayers();
      if (S.deps && S.deps.toast) S.deps.toast('⛵ ' + (m.name || 'Kaptan') + ' odaya katıldı');
      break;
    }
    case 'leave': {
      const p = S.peers.get(m.id);
      if (p && S.deps && S.deps.toast) S.deps.toast('👋 ' + p.name + ' ayrıldı');
      removePeer(m.id);
      renderPlayers();
      break;
    }
    case 'state': {
      let p = S.peers.get(m.id);
      if (!p) { p = makePeer(m.id, m.name, m.ship); if (!p) return; renderPlayers(); }   // ıskalanan/geri dönen eş
      p.tx = +m.x || 0; p.tz = +m.z || 0; p.tth = +m.th || 0; p.tv = +m.v || 0;
      if (!p.hasState) { p.x = p.tx; p.z = p.tz; p.th = p.tth; p.hasState = true; }
      if (typeof m.name === 'string' && m.name) p.name = m.name;
      if (typeof m.hull === 'number') p.hull = m.hull;
      if (typeof m.ship === 'number' && m.ship !== p.ship) setPeerShip(p, m.ship);
      p.group.visible = true; p.tag.visible = true;
      p.lastT = nowSec();
      break;
    }
    case 'ship': {
      const p = S.peers.get(m.id);
      if (p) setPeerShip(p, m.ship);
      break;
    }
    case 'chat': {
      pushChat(m.name || 'Kaptan', m.msg, m.id === S.myId);
      break;
    }
    case 'horn': {
      if (m.id !== S.myId && S.deps && S.deps.playHorn) {
        try { S.deps.playHorn(); } catch (_) {}
      }
      break;
    }
  }
}

/* ============================================================
   EŞ GEMİLER (diğer oyuncuların gemileri)
   ============================================================ */
function buildTag(name) {
  const text = String(name || 'Kaptan').slice(0, 18);
  const fs = 44, pad = 20;
  const cv = document.createElement('canvas');
  let ctx = cv.getContext('2d');
  ctx.font = '800 ' + fs + 'px system-ui,Segoe UI,sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  cv.width = Math.max(64, w);
  cv.height = fs + pad * 2;
  ctx = cv.getContext('2d');
  ctx.font = '800 ' + fs + 'px system-ui,Segoe UI,sans-serif';
  ctx.fillStyle = 'rgba(6,20,36,0.72)';
  const r = 16;
  ctx.beginPath();
  ctx.moveTo(r, 0); ctx.lineTo(cv.width - r, 0); ctx.quadraticCurveTo(cv.width, 0, cv.width, r);
  ctx.lineTo(cv.width, cv.height - r); ctx.quadraticCurveTo(cv.width, cv.height, cv.width - r, cv.height);
  ctx.lineTo(r, cv.height); ctx.quadraticCurveTo(0, cv.height, 0, cv.height - r);
  ctx.lineTo(0, r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(143,216,255,0.65)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#eaf6ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, cv.width / 2, cv.height / 2 + 1);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  const sp = new THREE.Sprite(mat);
  const k = 0.016;
  sp.scale.set(cv.width * k, cv.height * k, 1);
  sp.renderOrder = 999;
  sp.visible = false;
  return sp;
}

function makePeer(id, name, shipIdx) {
  if (S.peers.has(id)) {
    const ex = S.peers.get(id);
    if (name) ex.name = name;
    return ex;
  }
  if (!S.deps) return null;
  const idx = Math.max(0, Math.min((S.deps.shipCount() - 1) | 0, shipIdx | 0));
  let group;
  try { group = S.deps.cloneShip(idx); }
  catch (e) { group = null; }
  if (!group) return null;

  group.visible = false;
  group.position.set(0, 0, 0);
  group.rotation.set(0, 0, 0, 'YXZ');

  // Gemi yüksekliğine göre isim etiketi yüksekliği
  let tagH = 8;
  try {
    const bb = new THREE.Box3().setFromObject(group);
    tagH = Math.max(5, (bb.max.y - bb.min.y) + 3);
  } catch (_) {}

  const tag = buildTag(name);
  S.deps.scene.add(group);
  S.deps.scene.add(tag);

  const peer = {
    id, name: name || 'Kaptan', ship: idx,
    group, tag, tagH,
    tx: 0, tz: 0, tth: 0, tv: 0,
    x: 0, z: 0, th: 0, v: 0, hull: 100,
    hasState: false,
    phase: Math.random() * Math.PI * 2,
    lastT: nowSec(),
  };
  S.peers.set(id, peer);
  updateHudCount();
  return peer;
}

function setPeerShip(peer, shipIdx) {
  if (!S.deps) return;
  const idx = Math.max(0, Math.min((S.deps.shipCount() - 1) | 0, shipIdx | 0));
  if (idx === peer.ship) return;
  peer.ship = idx;
  try {
    S.deps.scene.remove(peer.group);
    const g = S.deps.cloneShip(idx);
    g.visible = peer.hasState;
    g.position.copy(peer.group.position);
    g.rotation.copy(peer.group.rotation);
    S.deps.scene.add(g);
    peer.group = g;
  } catch (_) {}
}

function removePeer(id) {
  const p = S.peers.get(id);
  if (!p) return;
  if (S.deps) {
    try { S.deps.scene.remove(p.group); } catch (_) {}
    try { S.deps.scene.remove(p.tag); } catch (_) {}
  }
  // Tag kendi dokusunu kullanır → belleği serbest bırak. Gemi klonu geometri/malzemeyi
  // orijinalle paylaştığı için dispose EDİLMEZ.
  try {
    if (p.tag.material) { if (p.tag.material.map) p.tag.material.map.dispose(); p.tag.material.dispose(); }
  } catch (_) {}
  S.peers.delete(id);
  updateHudCount();
}

function updateHudCount() {
  if (S.ui.hudCount) S.ui.hudCount.textContent = String(S.peers.size);
}

/* ---- Kare güncellemesi: kendi durumunu gönder + eşleri yumuşak çiz ---- */
function update(dt) {
  if (!S.deps) return;

  // Kendi durumumuzu düzenli gönder
  if (S.connected && S.ws && S.ws.readyState === 1) {
    S.sendAcc += dt;
    if (S.sendAcc >= SEND_DT) {
      S.sendAcc = 0;
      const l = S.deps.getLocal();
      send({ t: 'state', x: l.x, z: l.z, th: l.th, v: l.v, hull: l.hull, ship: l.idx });
      if (l.idx !== S.lastShip) {
        S.lastShip = l.idx;
        send({ t: 'ship', ship: l.idx });
      }
    }
  }

  if (!S.peers.size) return;
  const time = S.deps.getTime();
  const now = nowSec();
  const k = 1 - Math.exp(-dt * 8);
  const kth = 1 - Math.exp(-dt * 11);

  for (const p of [...S.peers.values()]) {
    const stale = (now - p.lastT) > PEER_TIMEOUT;
    if (!p.hasState || stale) {
      // Uzun süre haber yoksa gemiyi gizle ama kaydı SİLME: state tekrar gelince geri görünür.
      // Gerçek ayrılmalar sunucudan gelen 'leave' ile temizlenir.
      if (stale && p.group.visible) { p.group.visible = false; p.tag.visible = false; }
      continue;
    }

    p.x = lerp(p.x, p.tx, k);
    p.z = lerp(p.z, p.tz, k);
    p.th = angLerp(p.th, p.tth, kth);
    p.v = lerp(p.v, p.tv, k);

    const y = S.deps.waveH(p.x, p.z, time) - 0.1;
    p.group.position.set(p.x, y, p.z);
    const roll = Math.sin(time * 1.4 + p.phase) * 0.02 * (1 + Math.min(1, Math.abs(p.v) * 0.08));
    p.group.rotation.set(0, p.th, roll, 'YXZ');
    p.tag.position.set(p.x, y + p.tagH, p.z);
    p.group.visible = true; p.tag.visible = true;
  }
}

/* ============================================================
   ARAYÜZ (oyuncu listesi + sohbet)
   ============================================================ */
function shipLabel(idx) {
  try { return S.deps && S.deps.shipName ? S.deps.shipName(idx) : ''; } catch (_) { return ''; }
}

function renderPlayers() {
  const box = S.ui.players;
  if (!box) return;
  if (!S.connected && S.peers.size === 0) {
    box.innerHTML = '<div class="mp-empty">Bağlı değil</div>';
    if (S.ui.count) S.ui.count.textContent = '0';
    return;
  }
  const rows = [];
  const myIdx = S.deps ? (S.deps.getLocal().idx | 0) : 0;
  rows.push('<div class="mp-player me"><span class="mp-pico">🧭</span><div class="mp-pmain"><div class="mp-pname">'
    + esc(S.name || S.cfg.name || 'Kaptan') + ' <i>(sen)</i></div><div class="mp-pship">'
    + esc(shipLabel(myIdx)) + '</div></div></div>');
  for (const p of S.peers.values()) {
    rows.push('<div class="mp-player"><span class="mp-pico">⛵</span><div class="mp-pmain"><div class="mp-pname">'
      + esc(p.name) + '</div><div class="mp-pship">' + esc(shipLabel(p.ship)) + '</div></div></div>');
  }
  box.innerHTML = rows.join('');
  if (S.ui.count) S.ui.count.textContent = String(1 + S.peers.size);
}

function renderChat() {
  const box = S.ui.chat;
  if (!box) return;
  if (!S.chat.length) { box.innerHTML = '<div class="mp-empty">Henüz mesaj yok</div>'; return; }
  box.innerHTML = S.chat.map(c =>
    '<div class="mp-line' + (c.self ? ' me' : '') + '"><b>' + esc(c.name) + '</b> ' + esc(c.msg) + '</div>'
  ).join('');
  box.scrollTop = box.scrollHeight;
}

function pushChat(name, msg, self) {
  S.chat.push({ name: String(name || 'Kaptan'), msg: String(msg || ''), self: !!self });
  if (S.chat.length > MAX_CHAT) S.chat.shift();
  renderChat();
}

function sendChat() {
  const input = S.ui.chatInput;
  if (!input) return;
  const msg = input.value.trim();
  if (!msg) return;
  if (!S.connected) { setStatus('Sohbet için önce bağlan', 'err'); return; }
  send({ t: 'chat', msg });
  input.value = '';
}

/* ---- Korna iletimi (script.js horn() içinden çağrılır) ---- */
function hornRelay() {
  if (S.connected) send({ t: 'horn' });
}

/* ============================================================
   BAŞLATMA (script.js tarafından bir kez çağrılır)
   ============================================================ */
export function init(deps) {
  S.deps = deps;
  loadCfg();

  const ui = S.ui;
  ui.panel = $id('mpPanel');
  ui.name = $id('mpName');
  ui.room = $id('mpRoom');
  ui.url = $id('mpUrl');
  ui.connect = $id('mpConnect');
  ui.disconnect = $id('mpDisconnect');
  ui.align = $id('mpAlign');
  ui.mySeed = $id('mpMySeed');
  ui.roomSeed = $id('mpRoomSeed');
  ui.seedNote = $id('mpSeedNote');
  ui.players = $id('mpPlayers');
  ui.count = $id('mpCount');
  ui.chat = $id('mpChat');
  ui.chatInput = $id('mpChatInput');
  ui.chatSend = $id('mpChatSend');
  ui.status = $id('mpStatus');
  ui.close = $id('mpClose');
  ui.hud = $id('mpHud');
  ui.hudCount = $id('mpHudCount');

  const menuBtn = $id('menuMulti');
  if (menuBtn) menuBtn.addEventListener('click', openPanel);
  if (ui.close) ui.close.addEventListener('click', closePanel);
  if (ui.connect) ui.connect.addEventListener('click', connect);
  if (ui.disconnect) ui.disconnect.addEventListener('click', disconnect);
  if (ui.align) ui.align.addEventListener('click', () => {
    if (!S.serverSeed) return;
    if (S.deps && S.deps.applyRoomSeed) S.deps.applyRoomSeed(S.serverSeed);
    setTimeout(refreshSeedUI, 250);
  });
  if (ui.chatSend) ui.chatSend.addEventListener('click', sendChat);
  if (ui.chatInput) {
    ui.chatInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); sendChat(); }
    });
  }

  // ESC: panel açıksa yalnız paneli kapat (oyunun ESC işleyicisine gitmesin)
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && ui.panel && ui.panel.classList.contains('open')) {
      closePanel();
      e.stopPropagation();
    }
  }, true);

  prefillInputs();
  refreshSeedUI();
  syncButtons();
  renderPlayers();
  renderChat();
  setStatus('Bağlı değil', '');
}

/* ============================================================
   DIŞA AÇILAN API
   ============================================================ */
export const MP = {
  init,
  update,
  connect,
  disconnect,
  hornRelay,
  refreshSeedUI,
  openPanel,
  closePanel,
  isConnected: () => S.connected,
  peerCount: () => S.peers.size,
};