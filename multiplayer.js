import * as THREE from 'three';

/* ============================================================
   ÇOK OYUNCULU — DÜNYA TABANLI İSTEMCİ
   ------------------------------------------------------------
   Akış: sunucu adresine bağlan → paylaşılan dünyaları listele →
   birini seç → oyuncu adı + şifre → katıl. Host ise dünyasını
   "paylaş" ile açar ve oyuncu bekler. Diğer gemiler hayalet çizilir.
   ============================================================ */

const CFG_KEY = 'acikdeniz_mp_v1';
const SEND_HZ = 12, SEND_DT = 1 / SEND_HZ;
const PEER_TIMEOUT = 8, MAX_CHAT = 40;
const ALERT_COST = 2000;          // uyarı mesajı ücreti (istemcide düşülür; sunucu yalnız doğrular)
const DEFAULT_URL = 'wss://gemi-simulator.onrender.com/';
const PEER_COLORS = ['#ff6b6b', '#ffd24a', '#7ef0b0', '#8fd8ff', '#c08cff', '#ff9f45', '#4ad6ff', '#ff7ad9', '#b6ff6b', '#ff8fb1'];

const S = {
  deps: null,
  ws: null,
  socketReady: false,      // sunucuya bağlı (lobide)
  joined: false,           // bir dünyanın içinde
  myId: null,
  roomId: null,
  roomName: '',
  serverSeed: 0,
  isHost: false,
  peers: new Map(),
  worlds: [],
  selectedId: null,
  hostTarget: null,
  ui: {},
  sendAcc: 0,
  lastShip: -1,
  chat: [],
  cfg: { name: 'Kaptan', url: '' },
  chatHudOn: false,
  chatHidden: false,
  worldAcc: 0,
  prestige: null,        // sunucudan gelen ortak prestij anlık görüntüsü
  prestigeVote: null,    // aktif prestij onay oylaması
  prStatAcc: 0,
  lastPrSig: '',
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

function loadCfg() {
  try { const raw = localStorage.getItem(CFG_KEY); if (raw) { const o = JSON.parse(raw); if (o && typeof o === 'object') S.cfg = Object.assign(S.cfg, o); } } catch (_) {}
}
function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(S.cfg)); } catch (_) {} }

function defaultUrl() { return DEFAULT_URL; }

function setStatus(text, kind) {
  const el = S.ui.status;
  if (!el) return;
  el.textContent = text;
  el.className = 'mp-status' + (kind ? ' mp-' + kind : '');
}

/* ---- Panel / form ---- */
/* Mini oyun / sandık açılışı sırasında MP para gönderimi ve panel kapalıdır:
   akışı bozmamak için hem paneli açmayı hem de para göndermeyi engeller. */
function inMinigameNow() {
  try {
    if (S.deps && typeof S.deps.inMinigame === 'function' && S.deps.inMinigame()) return true;
  } catch (_) {}
  try {
    const b = document.body;
    return !!(b && (b.classList.contains('in-minigame') || b.classList.contains('in-cutscene') || b.classList.contains('workshop-open')));
  } catch (_) { return false; }
}
function openPanel() {
  if (!S.ui.panel) return;
  if (inMinigameNow()) {
    setStatus('Mini oyun sırasında çok oyunculu menü açılamaz', 'warn');
    if (S.deps && S.deps.toast) { try { S.deps.toast('⛔ Mini oyun sırasında çok oyunculu menü açılamaz', 'warn'); } catch (_) {} }
    return;
  }
  S.hostTarget = S.deps ? S.deps.getActiveWorld() : null;
  prefillInputs();
  updateHostBox();
  renderWorlds();
  renderPlayers();
  renderChat();
  setMpTab('connect');
  refreshUI();
  S.ui.panel.classList.add('open');
  if (S.socketReady) requestList();
}
function closePanel() { if (S.ui.panel) S.ui.panel.classList.remove('open'); }

function prefillInputs() {
  if (S.ui.name) S.ui.name.value = S.cfg.name || '';
  if (S.ui.url) S.ui.url.value = S.cfg.url || defaultUrl();
}
function playerName() {
  const n = (S.ui.name && S.ui.name.value || '').trim().slice(0, 18) || 'Kaptan';
  S.cfg.name = n; saveCfg();
  return n;
}
function shipIdx() { return S.deps ? (S.deps.getLocal().idx | 0) : 0; }

function updateHostBox() {
  const box = S.ui.hostBox, nm = S.ui.hostName;
  const w = S.hostTarget;
  if (box) box.style.display = (w && S.socketReady && !S.joined) ? '' : 'none';
  if (nm) nm.textContent = w ? (w.name + '  ·  🌱 ' + (w.seed >>> 0)) : '—';
}

/* ---- Bağlantı düğmesi/durum ---- */
function refreshUI() {
  const lbl = S.ui.connect;
  if (lbl) lbl.textContent = S.socketReady ? '↻ Yenile' : '🔌 Bağlan';
  updateJoinBtn();
  updateHostBox();
  const hud = S.ui.hud;
  if (hud) hud.style.display = S.joined ? '' : 'none';
  if (S.ui.leaveBtn) S.ui.leaveBtn.style.display = S.joined ? '' : 'none';
  if (S.ui.shareBtn) S.ui.shareBtn.disabled = !S.socketReady || S.joined;
  if (S.ui.joinBtn) S.ui.joinBtn.style.display = S.joined ? 'none' : '';
  if (S.ui.hostCfg) S.ui.hostCfg.style.display = S.joined ? 'none' : '';
  if (S.ui.manageTab) S.ui.manageTab.style.display = (S.isHost && S.joined) ? '' : 'none';
  if (_mpTab === 'manage' && !(S.isHost && S.joined)) setMpTab('captains');
  renderManagePlayers();
  updateHudCount();
}
function updateJoinBtn() {
  const b = S.ui.joinBtn;
  if (!b) return;
  const can = S.socketReady && !!S.selectedId && !S.joined;
  b.disabled = !can;
  b.textContent = can ? '🎮 Seçili Dünyaya Bağlan' : '🎮 Dünyaya Bağlan';
}
function updateHudCount() {
  if (S.ui.hudCount) S.ui.hudCount.textContent = String(S.joined ? (S.peers.size + 1) : 0);
}

/* ============================================================
   BAĞLANTI & EYLEMLER
   ============================================================ */
function send(obj) {
  if (!S.ws || S.ws.readyState !== 1) return;
  try { S.ws.send(JSON.stringify(obj)); } catch (_) {}
}

function connect() {
  if (S.ws && (S.ws.readyState === 0 || S.ws.readyState === 1)) { requestList(); return; }
  const url = (S.ui.url && S.ui.url.value || '').trim() || defaultUrl();
  if (!/^wss?:\/\//i.test(url)) { setStatus('Adres ws:// veya wss:// ile başlamalı', 'err'); return; }
  S.cfg.url = url; saveCfg();
  setStatus('Bağlanıyor: ' + url, 'wait');

  let ws;
  try { ws = new WebSocket(url); } catch (e) { setStatus('Bağlanılamadı: ' + e.message, 'err'); return; }
  S.ws = ws;

  ws.onopen = () => {
    if (S.ws !== ws) return;
    S.socketReady = true;
    setStatus('Bağlandı ✓ · paylaşılan dünyalar yükleniyor...', 'ok');
    refreshUI(); requestList();
  };
  ws.onmessage = ev => {
    if (S.ws !== ws) return;
    let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
    handleMessage(m);
  };
  ws.onerror = () => { if (S.ws === ws) setStatus('Bağlantı hatası — sunucu çalışıyor mu?', 'err'); };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.ws = null; S.socketReady = false; S.worlds = [];
    if (S.deps && S.deps.saveNow) { try { S.deps.saveNow(); } catch (_) {} }
    leaveState('Bağlantı kapandı');
    setStatus('Bağlantı kapandı', '');
    renderWorlds(); refreshUI();
  };
}

function requestList() {
  if (!S.socketReady) { connect(); return; }
  send({ t: 'list' });
}
function selectWorld(id) {
  S.selectedId = (S.selectedId === id) ? null : id;
  renderWorlds(); updateJoinBtn();
}
function joinSelected() {
  if (!S.socketReady) { setStatus('Önce sunucuya bağlan', 'err'); return; }
  if (!S.selectedId) { setStatus('Önce bir dünya seç', 'warn'); return; }
  setStatus('Dünyaya katılınıyor...', 'wait');
  send({ t: 'joinworld', worldId: S.selectedId, password: (S.ui.pass && S.ui.pass.value) || '', name: playerName(), ship: shipIdx() });
}
function shareWorld() {
  if (!S.socketReady) { setStatus('Önce sunucuya bağlan', 'err'); return; }
  if (S.joined) { setStatus('Zaten bir dünyadasın; önce ayrıl', 'warn'); return; }
  const w = S.hostTarget || (S.deps && S.deps.getActiveWorld());
  if (!w) { setStatus('Paylaşmak için açık bir dünya olmalı', 'err'); return; }
  setStatus('Dünyan paylaşılıyor...', 'wait');
  let prShare = { level: 0, points: 0 };
  try { if (S.deps && S.deps.getPrestigeShare) prShare = S.deps.getPrestigeShare() || prShare; } catch (_) {}
  send({
    t: 'hostworld', worldId: w.id, worldName: w.name, seed: w.seed,
    password: (S.ui.pass && S.ui.pass.value) || '', name: playerName(), ship: shipIdx(),
    fresh: !!(S.ui.fresh && S.ui.fresh.checked),
    maxPlayers: Math.max(2, Math.min(12, +(S.ui.maxPlayers && S.ui.maxPlayers.value) || 8)),
    prLevel: prShare.level | 0, prPoints: prShare.points | 0,
  });
}
function leaveWorld() {
  guestCleanup();
  if (S.deps && S.deps.saveNow) { try { S.deps.saveNow(); } catch (_) {} }
  send({ t: 'leave' });
  leaveState('Dünyadan ayrıldın');
  requestList();
  closePanel();
  if (S.deps && S.deps.kickToMenu) { try { S.deps.kickToMenu(); } catch (_) {} }
}
function currentWorldId() { return S.roomId; }
function stopMP() {
  guestCleanup();
  if (S.deps && S.deps.saveNow) { try { S.deps.saveNow(); } catch (_) {} }
  if (S.joined) send({ t: S.isHost ? 'closeroom' : 'leave' });
  leaveState('MP kapatıldı');
  requestList();
  closePanel();
  if (S.deps && S.deps.kickToMenu) { try { S.deps.kickToMenu(); } catch (_) {} }
}
function leaveState(reason) {
  S.joined = false; S.myId = null; S.roomId = null; S.roomName = ''; S.serverSeed = 0; S.isHost = false;
  for (const id of [...S.peers.keys()]) removePeer(id);
  S.worldAcc = 0; S.prStatAcc = 0; S.prestige = null; S.prestigeVote = null; S.lastPrSig = '';
  if (S.deps && S.deps.setMirror) S.deps.setMirror(false);
  try { if (S.deps && S.deps.onPrestigeClear) S.deps.onPrestigeClear(); } catch (_) {}
  setStatus(reason || 'Bağlı değil', S.socketReady ? 'ok' : '');
  renderPlayers(); refreshUI(); updateChatHud();
}
/* Misafir çıkışında geçici MP dünyasını temizle (host'un dünyası kaydedilmesin) */
function guestCleanup() {
  if (!S.isHost && S.deps && S.deps.mpGuestCleanup) { try { S.deps.mpGuestCleanup(); } catch (_) {} }
}

/* ============================================================
   SUNUCU MESAJLARI
   ============================================================ */
function handleMessage(m) {
  if (!m || typeof m.t !== 'string') return;
  switch (m.t) {
    case 'worlds': {
      S.worlds = Array.isArray(m.worlds) ? m.worlds : [];
      if (S.selectedId && !S.worlds.some(w => w.id === S.selectedId)) S.selectedId = null;
      renderWorlds(); updateJoinBtn();
      if (!S.joined) setStatus('Bağlandı ✓ · ' + S.worlds.length + ' paylaşılan dünya', 'ok');
      break;
    }
    case 'welcome': {
      S.myId = m.id; S.joined = true;
      S.roomId = m.worldId; S.roomName = m.worldName || 'Dünya';
      S.serverSeed = (m.seed >>> 0) || 0; S.isHost = !!m.youAreHost;
      if (S.deps && S.deps.setMirror) S.deps.setMirror(!S.isHost);   // konuk: hava/dünyayı host'tan alır
      for (const id of [...S.peers.keys()]) removePeer(id);
      for (const p of (m.players || [])) makePeer(p.id, p.name, p.ship);
      renderPlayers(); refreshUI(); updateChatHud();
      if (!S.isHost) {
        if (S.deps && S.deps.joinWorld) S.deps.joinWorld(S.serverSeed, S.roomName);
        if (m.fresh && S.deps && S.deps.freshStartMP) { try { S.deps.freshStartMP(); } catch (_) {} }
        if (m.spawn && S.deps && S.deps.spawnAt) { try { S.deps.spawnAt(+m.spawn.x || 0, +m.spawn.z || 0); } catch (_) {} }
        closePanel();
        if (S.deps && S.deps.toast) S.deps.toast('🌐 "' + S.roomName + '" dünyasına bağlandın');
        setStatus('Bağlı ✓ · ' + S.roomName, 'ok');
      } else {
        if (m.fresh && S.deps && S.deps.freshStartMP) { try { S.deps.freshStartMP(); } catch (_) {} }
        if (S.deps && S.deps.toast) S.deps.toast('📤 "' + S.roomName + '" paylaşılıyor — oyuncu bekleniyor');
        setStatus('📤 Dünya paylaşılıyor — oyuncu bekleniyor', 'ok');
      }
      S.lastPrSig = ''; S.prStatAcc = 0;
      sendPrestigeStat();
      break;
    }
    case 'join': {
      makePeer(m.id, m.name, m.ship); renderPlayers(); updateHudCount();
      if (S.deps && S.deps.toast) S.deps.toast('⛵ ' + (m.name || 'Kaptan') + ' dünyaya katıldı');
      break;
    }
    case 'leave': {
      const p = S.peers.get(m.id);
      if (p && S.deps && S.deps.toast) S.deps.toast('👋 ' + p.name + ' ayrıldı');
      removePeer(m.id); renderPlayers(); updateHudCount();
      break;
    }
    case 'hostgone': {
      if (S.deps && S.deps.toast) S.deps.toast('⚠️ Dünyayı paylaşan kaptan ayrıldı — ana menüye dönülüyor');
      guestCleanup();
      if (S.deps && S.deps.saveNow) { try { S.deps.saveNow(); } catch (_) {} }
      leaveState('Host ayrıldı');
      closePanel();
      if (S.deps && S.deps.kickToMenu) { try { S.deps.kickToMenu(); } catch (_) {} }
      requestList();
      break;
    }
    case 'kicked': {
      if (S.deps && S.deps.toast) S.deps.toast('⛔ ' + (m.reason || 'Odadan atıldın'));
      guestCleanup();
      if (S.deps && S.deps.saveNow) { try { S.deps.saveNow(); } catch (_) {} }
      leaveState('Odadan atıldın');
      closePanel();
      if (S.deps && S.deps.kickToMenu) { try { S.deps.kickToMenu(); } catch (_) {} }
      requestList();
      break;
    }
    case 'roomclosed': {
      guestCleanup();
      leaveState('Dünya kapatıldı');
      closePanel();
      if (S.deps && S.deps.kickToMenu) { try { S.deps.kickToMenu(); } catch (_) {} }
      requestList();
      break;
    }
    case 'bansCleared': { if (S.deps && S.deps.toast) S.deps.toast('🧹 Ban listesi temizlendi'); break; }
    case 'roomconfig': { break; }
    case 'error': {
      setStatus('⚠️ ' + (m.msg || 'Hata'), 'err');
      if (S.deps && S.deps.toast) S.deps.toast('⚠️ ' + (m.msg || 'Hata'));
      if ((m.code === 'prvote' || m.code === 'prmax') && S.deps && S.deps.onPrestigeResult) {
        try { S.deps.onPrestigeResult({ ok: false, by: m.msg || 'İptal' }); } catch (_) {}
      }
      break;
    }
    case 'state': {
      let p = S.peers.get(m.id);
      if (!p) { p = makePeer(m.id, m.name, m.ship); if (!p) return; renderPlayers(); }
      p.tx = +m.x || 0; p.tz = +m.z || 0; p.tth = +m.th || 0; p.tv = +m.v || 0;
      if (!p.hasState) { p.x = p.tx; p.z = p.tz; p.th = p.tth; p.hasState = true; }
      if (typeof m.name === 'string' && m.name) p.name = m.name;
      if (typeof m.hull === 'number') p.hull = m.hull;
      if (typeof m.ship === 'number' && m.ship !== p.ship) setPeerShip(p, m.ship);
      if (typeof m.money === 'number') p.money = Math.max(0, m.money | 0);
      if (typeof m.tr === 'number') p.tr = Math.max(0, m.tr | 0);
      if (typeof m.ft === 'number') p.ft = Math.max(0, m.ft | 0);
      p.group.visible = true; p.tag.visible = true;
      p.lastT = nowSec();
      if (nowSec() - _boardT > 1) { _boardT = nowSec(); renderBoard(); }
      break;
    }
    case 'ship': { const p = S.peers.get(m.id); if (p) setPeerShip(p, m.ship); break; }
    case 'chat': { pushChat(m.name || 'Kaptan', m.msg, m.id === S.myId); break; }
    case 'alert': {
      if (S.deps && S.deps.showAlert) {
        try { S.deps.showAlert(m.name || 'Kaptan', String(m.msg || ''), String(m.toName || ''), !!m.to); } catch (_) {}
      }
      break;
    }
    case 'alertSent': {
      // Sunucu mesajı doğruladı → ücret ŞİMDİ düşülür (reddedilen mesajda para gitmez)
      if (S.deps && S.deps.addMoney) S.deps.addMoney(-ALERT_COST);
      const toName = String(m.toName || '');
      const txt = toName
        ? ('📢 Uyarı → ' + toName + ' gönderildi (−' + ALERT_COST + ' ₺)')
        : ('📢 Uyarı tüm kaptanlara gönderildi (−' + ALERT_COST + ' ₺)');
      setStatus(txt, 'ok');
      if (S.deps && S.deps.toast) S.deps.toast(txt);
      break;
    }
    case 'horn': { if (m.id !== S.myId && S.deps && S.deps.playHorn) { try { S.deps.playHorn(); } catch (_) {} } break; }
    case 'world': { if (!S.isHost && S.joined && S.deps && S.deps.applyWorldState) { try { S.deps.applyWorldState(m); } catch (_) {} } break; }
    case 'treasureTaken': { if (S.deps && S.deps.markTreasureTaken) { try { S.deps.markTreasureTaken(m.idx | 0); } catch (_) {} } break; }
    case 'treasureReset': {
      // Bir kaptan tüm hazineleri sıfırladı → aynı tur numarasıyla deterministik düzen kurulur
      if (S.deps && S.deps.applyTreasureReset) { try { S.deps.applyTreasureReset(m.gen | 0); } catch (_) {} }
      break;
    }
    case 'barrelTaken': { if (S.deps && S.deps.removeBarrel) { try { S.deps.removeBarrel(String(m.bid)); } catch (_) {} } break; }
    case 'money': {
      const amt = Math.max(0, Math.floor(+m.amount || 0));
      if (amt && S.deps && S.deps.addMoney) S.deps.addMoney(amt);
      if (amt && S.deps && S.deps.showMoneyReceived) S.deps.showMoneyReceived(m.fromName || 'Bir kaptan', amt);
      else if (S.deps && S.deps.toast) S.deps.toast('💰 ' + (m.fromName || 'Bir kaptan') + ' sana ' + amt + ' ₺ gönderdi');
      break;
    }
    case 'moneySent': {
      const amt = Math.max(0, Math.floor(+m.amount || 0));
      if (amt && S.deps && S.deps.addMoney) S.deps.addMoney(-amt);
      if (S.deps && S.deps.toast) S.deps.toast('💸 ' + (m.toName || 'Kaptan') + '\'a ' + amt + ' ₺ gönderdin');
      break;
    }
    /* ---- ORTAK PRESTİJ (MP) ---- */
    case 'prestigeState': {
      S.prestige = m;
      if (S.deps && S.deps.applyPrestigeState) { try { S.deps.applyPrestigeState(m); } catch (_) {} }
      break;
    }
    case 'prestigeAsk': {
      S.prestigeVote = m;
      if (S.deps && S.deps.onPrestigeAsk) { try { S.deps.onPrestigeAsk(m); } catch (_) {} }
      break;
    }
    case 'prestigeVoteUpdate': {
      if (S.deps && S.deps.onPrestigeVote) { try { S.deps.onPrestigeVote(m); } catch (_) {} }
      break;
    }
    case 'prestigeResult': {
      S.prestigeVote = null;
      if (S.deps && S.deps.onPrestigeResult) { try { S.deps.onPrestigeResult(m); } catch (_) {} }
      break;
    }
    case 'prestigeGo': {
      S.prestigeVote = null;
      if (S.deps && S.deps.onPrestigeGo) { try { S.deps.onPrestigeGo(m); } catch (_) {} }
      break;
    }
  }
}

/* ---- ORTAK PRESTİJ: sunucuya durum gönder ---- */
function sendPrestigeStat() {
  if (!S.joined || !S.ws || S.ws.readyState !== 1 || !S.deps || !S.deps.getPrestigeStat) return;
  let p = null;
  try { p = S.deps.getPrestigeStat() || null; } catch (_) { p = null; }
  if (!p) return;
  const stat = {
    earned: Math.max(0, Math.min(1e12, Math.floor(+p.earned || 0))),
    period: Math.max(0, p.period | 0),
    owned: Math.max(0, p.owned | 0), upg: Math.max(0, p.upg | 0), career: Math.max(0, p.career | 0),
    level: Math.max(0, p.level | 0), workers: Math.max(0, p.workers | 0),
    ingotWorkers: Math.max(0, p.ingotWorkers | 0), workshop: p.workshop ? 1 : 0
  };
  const sig = JSON.stringify(stat);
  if (sig === S.lastPrSig) return;
  S.lastPrSig = sig;
  send(Object.assign({ t: 'prestigeStat' }, stat));
}
function sendPrestigeAsk() {
  if (!S.joined || !S.ws || S.ws.readyState !== 1) return false;
  send({ t: 'prestigeAsk' });
  return true;
}
function sendPrestigeVote(voteId, accept) {
  if (!S.joined || !S.ws || S.ws.readyState !== 1) return false;
  send({ t: 'prestigeVote', voteId: String(voteId || ''), accept: !!accept });
  return true;
}

/* ============================================================
   EŞ GEMİLER
   ============================================================ */
function buildTag(name, color) {
  const text = String(name || 'Kaptan').slice(0, 18);
  const fs = 44, pad = 20;
  const cv = document.createElement('canvas');
  let ctx = cv.getContext('2d');
  ctx.font = '800 ' + fs + 'px system-ui,Segoe UI,sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  cv.width = Math.max(64, w); cv.height = fs + pad * 2;
  ctx = cv.getContext('2d');
  ctx.font = '800 ' + fs + 'px system-ui,Segoe UI,sans-serif';
  ctx.fillStyle = 'rgba(6,20,36,0.72)';
  const r = 16;
  ctx.beginPath();
  ctx.moveTo(r, 0); ctx.lineTo(cv.width - r, 0); ctx.quadraticCurveTo(cv.width, 0, cv.width, r);
  ctx.lineTo(cv.width, cv.height - r); ctx.quadraticCurveTo(cv.width, cv.height, cv.width - r, cv.height);
  ctx.lineTo(r, cv.height); ctx.quadraticCurveTo(0, cv.height, 0, cv.height - r);
  ctx.lineTo(0, r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = color || 'rgba(143,216,255,0.65)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#eaf6ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, cv.width / 2, cv.height / 2 + 1);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 2;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  const sp = new THREE.Sprite(mat);
  const k = 0.016;
  sp.scale.set(cv.width * k, cv.height * k, 1);
  sp.renderOrder = 999; sp.visible = false;
  return sp;
}

function makePeer(id, name, shipIdx) {
  if (S.peers.has(id)) { const ex = S.peers.get(id); if (name) ex.name = name; return ex; }
  if (!S.deps) return null;
  const idx = Math.max(0, Math.min((S.deps.shipCount() - 1) | 0, shipIdx | 0));
  let group; try { group = S.deps.cloneShip(idx); } catch (e) { group = null; }
  if (!group) return null;
  group.visible = false; group.position.set(0, 0, 0); group.rotation.set(0, 0, 0, 'YXZ');
  let tagH = 8;
  try { const bb = new THREE.Box3().setFromObject(group); tagH = Math.max(5, (bb.max.y - bb.min.y) + 3); } catch (_) {}
  const color = PEER_COLORS[S.peers.size % PEER_COLORS.length];
  const tag = buildTag(name, color);
  S.deps.scene.add(group); S.deps.scene.add(tag);
  const peer = {
    id, name: name || 'Kaptan', ship: idx, group, tag, tagH, color,
    tx: 0, tz: 0, tth: 0, tv: 0, x: 0, z: 0, th: 0, v: 0, hull: 100,
    hasState: false, phase: Math.random() * Math.PI * 2, lastT: nowSec(),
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
    g.position.copy(peer.group.position); g.rotation.copy(peer.group.rotation);
    S.deps.scene.add(g); peer.group = g;
  } catch (_) {}
}

function removePeer(id) {
  const p = S.peers.get(id);
  if (!p) return;
  if (S.deps) { try { S.deps.scene.remove(p.group); } catch (_) {} try { S.deps.scene.remove(p.tag); } catch (_) {} }
  try { if (p.tag.material) { if (p.tag.material.map) p.tag.material.map.dispose(); p.tag.material.dispose(); } } catch (_) {}
  S.peers.delete(id);
  updateHudCount();
}

/* Gemi modeli değiştiğinde (eski/yeni model modu veya GLB hazır oldu) eş gemileri
   YEREL olarak yeniden klonlar. Ağ protokolü değişmez: her oyuncu yalnız KENDİ
   grafik tercihini görür — bir oyuncunun eski model tercihi diğerlerini etkilemez.
   shipIdx verilirse yalnız o gemiyi kullanan eşler yenilenir. */
function refreshPeerShips(shipIdx) {
  if (!S.deps) return 0;
  const only = (typeof shipIdx === 'number') ? (shipIdx | 0) : null;
  let n = 0;
  for (const peer of S.peers.values()) {
    if (only !== null && (peer.ship | 0) !== only) continue;
    try {
      const g = S.deps.cloneShip(peer.ship | 0);
      if (!g) continue;
      const old = peer.group;
      g.visible = old ? old.visible : false;
      if (old) { g.position.copy(old.position); g.rotation.copy(old.rotation); }
      g.rotation.order = 'YXZ';
      if (old) { try { S.deps.scene.remove(old); } catch (_) {} }
      S.deps.scene.add(g);
      peer.group = g;
      let tagH = peer.tagH || 8;
      try { const bb = new THREE.Box3().setFromObject(g); tagH = Math.max(5, (bb.max.y - bb.min.y) + 3); } catch (_) {}
      peer.tagH = tagH;
      n++;
    } catch (_) {}
  }
  return n;
}

/* ============================================================
   KARE GÜNCELLEMESİ
   ============================================================ */
function update(dt) {
  if (!S.deps) return;

  if (S.joined && S.ws && S.ws.readyState === 1) {
    S.sendAcc += dt;
    if (S.sendAcc >= SEND_DT) {
      S.sendAcc = 0;
      const l = S.deps.getLocal();
      send({ t: 'state', x: l.x, z: l.z, th: l.th, v: l.v, hull: l.hull, ship: l.idx,
        money: l.money | 0, tr: l.tr | 0, ft: l.ft | 0 });
      if (l.idx !== S.lastShip) { S.lastShip = l.idx; send({ t: 'ship', ship: l.idx }); }
    }
    S.prStatAcc += dt;
    if (S.prStatAcc >= 0.9) { S.prStatAcc = 0; sendPrestigeStat(); }
  }
  // Host: dünya durumunu (hava/saat/alınan hazineler/variller) periyodik yayınla
  if (S.joined && S.isHost && S.deps && S.deps.getWorldState) {
    S.worldAcc += dt;
    if (S.worldAcc >= 1.5) {
      S.worldAcc = 0;
      try { send(Object.assign({ t: 'world' }, S.deps.getWorldState())); } catch (_) {}
    }
  }

  updateChatHud();

  if (!S.peers.size) return;
  const time = S.deps.getTime();
  const now = nowSec();
  const k = 1 - Math.exp(-dt * 8);
  const kth = 1 - Math.exp(-dt * 11);

  for (const p of [...S.peers.values()]) {
    const stale = (now - p.lastT) > PEER_TIMEOUT;
    if (!p.hasState || stale) {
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
    try { if (S.deps.animateShip) S.deps.animateShip(p.group, dt, p.v); } catch (_) {}   // GLB yelken/çark/pervane
    p.tag.position.set(p.x, y + p.tagH, p.z);
    p.group.visible = true; p.tag.visible = true;
  }
}

/* In-game sohbet paneli: yalnız dünyadayken ve oyun ekranındayken görünür */
function updateChatHud(force) {
  const hud = S.ui.chatHud;
  if (!hud) return;
  const inMenu = document.body.classList.contains('in-menu');
  const inHarbor = document.body.classList.contains('harbor-open');
  const show = S.joined && !inMenu && !inHarbor && !S.chatHidden;
  if (force || show !== S.chatHudOn) {
    S.chatHudOn = show;
    hud.classList.toggle('on', show);
  }
}

/* ============================================================
   ARAYÜZ: dünyalar, oyuncular
   ============================================================ */
function shipLabel(idx) {
  try { return S.deps && S.deps.shipName ? S.deps.shipName(idx) : ''; } catch (_) { return ''; }
}
function displayName() {
  return (S.ui.name && S.ui.name.value || '').trim() || S.cfg.name || 'Kaptan';
}

function renderWorlds() {
  const box = S.ui.worlds; if (!box) return;
  if (!S.socketReady) { box.innerHTML = '<div class="mp-empty">🌐 Önce sunucuya bağlan</div>'; return; }
  if (!S.worlds.length) { box.innerHTML = '<div class="mp-empty">Şu an paylaşılan dünya yok.<br>Bir dünyayı “Paylaş” ile aç.</div>'; return; }
  box.innerHTML = S.worlds.map(w => {
    const sel = w.id === S.selectedId;
    return '<button type="button" class="mp-world' + (sel ? ' sel' : '') + '" data-wid="' + esc(w.id) + '">'
      + '<span class="mp-wico">🌍</span>'
      + '<span class="mp-wmain"><span class="mp-wname">' + esc(w.name) + '</span>'
      + '<span class="mp-wmeta">' + (w.players | 0) + ' kaptan · ' + (w.locked ? '🔒 şifreli' : '🔓 şifresiz') + '</span></span>'
      + '<span class="mp-wgo">' + (sel ? '✔ Seçili' : 'Seç') + '</span></button>';
  }).join('');
}

function playerRow(ico, name, ship, self) {
  return '<div class="mp-player' + (self ? ' me' : '') + '"><span class="mp-pico">' + ico + '</span>'
    + '<div class="mp-pmain"><div class="mp-pname">' + esc(name) + (self ? ' <i>(sen)</i>' : '') + '</div>'
    + '<div class="mp-pship">' + esc(ship) + '</div></div></div>';
}

function renderPlayers() {
  updatePayList();
  updateAlertList();
  const box = S.ui.players; if (!box) return;
  if (!S.joined) { box.innerHTML = '<div class="mp-empty">Bir dünyaya bağlı değilsin</div>'; if (S.ui.count) S.ui.count.textContent = '0'; renderManagePlayers(); return; }
  const rows = [playerRow('🧭', displayName(), shipLabel(shipIdx()), true)];
  for (const p of S.peers.values()) {
    rows.push('<div class="mp-player"><span class="mp-pico">⛵</span><div class="mp-pmain"><div class="mp-pname">' + esc(p.name) + '</div><div class="mp-pship">' + esc(shipLabel(p.ship)) + '</div></div></div>');
  }
  box.innerHTML = rows.join('');
  if (S.ui.count) S.ui.count.textContent = String(1 + S.peers.size);
  renderManagePlayers();
  renderBoard();
}
// Yönetim sekmesi (yalnız dünya sahibi): kaptanları at / banla
function renderManagePlayers() {
  const box = S.ui.managePlayers; if (!box) return;
  if (!S.isHost || !S.joined) { box.innerHTML = '<div class="mp-empty">Yönetim yalnız dünya sahibinde görünür.</div>'; return; }
  const rows = ['<div class="mp-player me"><span class="mp-pico">👑</span><div class="mp-pmain"><div class="mp-pname">' + esc(displayName()) + ' <i>(kurucu)</i></div><div class="mp-pship">Dünya sahibi</div></div></div>'];
  for (const p of S.peers.values()) {
    rows.push('<div class="mp-player"><span class="mp-pico">⛵</span><div class="mp-pmain"><div class="mp-pname">' + esc(p.name) + '</div><div class="mp-pship">' + esc(shipLabel(p.ship)) + '</div></div>'
      + '<button class="mp-kick" data-id="' + esc(p.id) + '" title="Odadan at">⛔ At</button>'
      + '<button class="mp-ban" data-id="' + esc(p.id) + '" title="Banla">🚫 Ban</button></div>');
  }
  box.innerHTML = rows.join('');
}

/* ============================================================
   LİDERLİK TABLOSU — tüm kaptanlar: para / hazine / balık
   ============================================================ */
let _boardT = 0;
let _mpTab = 'connect';
function numShort(n) {
  n = Math.max(0, Math.round(+n || 0));
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.0', '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace('.0', '') + 'k';
  return String(n);
}
let _mpSub = 'players';
function setMpTab(tab) {
  if (tab !== 'connect' && tab !== 'captains' && tab !== 'manage') tab = 'connect';
  if (tab === 'manage' && !(S.isHost && S.joined)) tab = 'captains';
  _mpTab = tab;
  const panes = S.ui.panes || [];
  for (let i = 0; i < panes.length; i++) panes[i].hidden = (panes[i].getAttribute('data-mppane') !== tab);
  if (S.ui.tabs) {
    const tb = S.ui.tabs.querySelectorAll('.mp-tab');
    for (let i = 0; i < tb.length; i++) tb[i].classList.toggle('active', tb[i].dataset.mptab === tab);
  }
  if (tab === 'captains') { renderPlayers(); setMpSub(_mpSub); }
  if (tab === 'manage') renderManagePlayers();
}
function setMpSub(sub) {
  _mpSub = (sub === 'board') ? 'board' : 'players';
  if (S.ui.players) S.ui.players.style.display = (_mpSub === 'players') ? '' : 'none';
  if (S.ui.board) S.ui.board.hidden = (_mpSub !== 'board');
  if (S.ui.subTabs) { const tb = S.ui.subTabs.querySelectorAll('.mp-tab'); for (let i = 0; i < tb.length; i++) tb[i].classList.toggle('active', tb[i].dataset.mpsub === _mpSub); }
  if (_mpSub === 'board') renderBoard();
}
function renderBoard() {
  const box = S.ui.board; if (!box) return;
  if (!S.joined) { box.innerHTML = '<div class="mp-empty">Bir dünyaya bağlı değilsin</div>'; return; }
  const l = (S.deps && S.deps.getLocal) ? (S.deps.getLocal() || {}) : {};
  const rows = [{ name: displayName(), money: +l.money || 0, tr: +l.tr || 0, ft: +l.ft || 0, me: true }];
  for (const p of S.peers.values()) {
    rows.push({ name: p.name || 'Kaptan', money: p.money | 0, tr: p.tr | 0, ft: p.ft | 0 });
  }
  const byMoney = rows.slice().sort((a, b) => (b.money | 0) - (a.money | 0));
  const ftTop = rows.slice().sort((a, b) => (b.ft | 0) - (a.ft | 0))[0];
  const head = '<div class="mp-boardhead">🏆 Ödül alacak kaptan: <b>'
    + esc(ftTop && (ftTop.ft | 0) > 0 ? ftTop.name : '—') + '</b> · '
    + (ftTop ? (ftTop.ft | 0) : 0) + ' balık</div>';
  box.innerHTML = head + byMoney.map((r, i) =>
    '<div class="mp-brow' + (r.me ? ' me' : '') + '">'
      + '<span class="mp-brank">' + (i + 1) + '</span>'
      + '<span class="mp-bname">' + esc(r.name) + '</span>'
      + '<span class="mp-bmoney">💰 ' + numShort(r.money) + '</span>'
      + '<span class="mp-btr">💎 ' + (r.tr | 0) + '</span>'
      + '<span class="mp-bft">🐟 ' + (r.ft | 0) + '</span></div>').join('');
}

/* ============================================================
   SOHBET (panel + oyun içi)
   ============================================================ */
function renderChat() {
  const html = S.chat.length
    ? S.chat.map(c => '<div class="mp-line' + (c.self ? ' me' : '') + '"><b>' + esc(c.name) + '</b> ' + esc(c.msg) + '</div>').join('')
    : '<div class="mp-empty">Henüz mesaj yok</div>';
  [S.ui.chat, S.ui.chatHudLog].forEach(box => {
    if (!box) return;
    box.innerHTML = html;
    box.scrollTop = box.scrollHeight;
  });
}
function pushChat(name, msg, self) {
  S.chat.push({ name: String(name || 'Kaptan'), msg: String(msg || ''), self: !!self });
  if (S.chat.length > MAX_CHAT) S.chat.shift();
  renderChat();
}
function sendChatFrom(input) {
  if (!input) return;
  const msg = input.value.trim();
  if (!msg) return;
  if (!S.joined) { setStatus('Sohbet için önce bir dünyaya bağlan', 'err'); return; }
  send({ t: 'chat', msg });
  input.value = '';
  if (input === S.ui.chatHudInput) input.blur();   // yazdıktan sonra oyuna dön
}

/* ---- Korna (script.js horn() içinden) ---- */
function hornRelay() { if (S.joined) send({ t: 'horn' }); }

/* ---- Dünya olayları (script.js içinden çağrılır) ---- */
function treasureTaken(idx) { if (S.joined) send({ t: 'treasureTaken', idx: idx | 0 }); }
/* Hazine sıfırlama turu: sunucu odadaki HERKESE aynı gen ile iletir (gönderen dahil). */
function sendTreasureReset(gen) { if (S.joined) send({ t: 'treasureReset', gen: (gen >>> 0) || 0 }); }
function barrelTaken(bid) { if (S.joined) send({ t: 'barrelTaken', bid: String(bid) }); }

/* ---- Haritada diğer kaptanlar (isim + renk) ---- */
function mapPeers() {
  const out = [];
  for (const p of S.peers.values()) {
    if (!p.hasState) continue;
    out.push({ name: p.name, x: p.x, z: p.z, color: p.color || '#8fd8ff' });
  }
  return out;
}

/* Kaptanlık → Liderlik sekmesi için: o an BAĞLI gerçek kaptanlar (sen + eşler).
   Bot kaptanların yerine çok oyunculuda bu liste gösterilir. */
function boardPlayers() {
  if (!S.joined) return [];
  const l = (S.deps && S.deps.getLocal) ? (S.deps.getLocal() || {}) : {};
  const rows = [{ name: displayName(), money: +l.money || 0, tr: +l.tr || 0, ft: +l.ft || 0, me: true }];
  for (const p of S.peers.values()) {
    rows.push({ name: p.name || 'Kaptan', money: p.money | 0, tr: p.tr | 0, ft: p.ft | 0, me: false });
  }
  return rows;
}

/* ---- Para transferi ---- */
function updatePayList() {
  const sel = S.ui.payTo; if (!sel) return;
  const cur = sel.value;
  const opts = ['<option value="">Kaptan seç…</option>'];
  for (const p of S.peers.values()) opts.push('<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>');
  sel.innerHTML = opts.join('');
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}
/* Uyarı alıcısı: boş = tüm kaptanlar; belirli kaptan → GamePass gerekir */
function updateAlertList() {
  const sel = S.ui.alertTo; if (!sel) return;
  const cur = sel.value;
  const opts = ['<option value="">📢 Tüm kaptanlar</option>'];
  for (const p of S.peers.values()) opts.push('<option value="' + esc(p.id) + '">👤 ' + esc(p.name) + '</option>');
  sel.innerHTML = opts.join('');
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}
function sendMoney() {
  if (inMinigameNow()) {
    setStatus('Mini oyun sırasında para gönderilemez', 'warn');
    if (S.deps && S.deps.toast) { try { S.deps.toast('⛔ Mini oyun sırasında para gönderilemez', 'warn'); } catch (_) {} }
    return;
  }
  if (!S.joined) { setStatus('Para göndermek için bir dünyaya bağlan', 'err'); return; }
  const to = S.ui.payTo && S.ui.payTo.value;
  if (!to) { setStatus('Kaptan seç', 'warn'); return; }
  const amt = Math.floor(+(S.ui.payAmt && S.ui.payAmt.value) || 0);
  if (!(amt > 0)) { setStatus('Geçerli miktar gir', 'warn'); return; }
  const have = S.deps && S.deps.getMoney ? S.deps.getMoney() : 0;
  if (amt > have) { setStatus('Yetersiz kasa', 'err'); return; }
  send({ t: 'sendmoney', to, amount: amt });
  if (S.ui.payAmt) S.ui.payAmt.value = '';
}
/* Uyarı mesajı: 2000 ₺. Boş alıcı = tüm kaptanlara (mevcut davranış);
   belirli kaptan seçildiyse yalnız ona gönderilir ve "Kaptan Uyarı Mesajı" GamePass'i gerekir.
   Ücret sunucu doğrulamasından sonra (alertSent) düşülür → reddedilen mesaj para kaybettirmez. */
function sendAlert() {
  if (!S.joined) { setStatus('Uyarı için önce bir dünyaya bağlan', 'err'); return; }
  const msg = ((S.ui.alertMsg && S.ui.alertMsg.value) || '').trim();
  if (!msg) { setStatus('Uyarı mesajı yaz', 'warn'); return; }
  if (msg.length > 120) { setStatus('Uyarı mesajı çok uzun (en fazla 120 karakter)', 'err'); return; }
  const to = (S.ui.alertTo && S.ui.alertTo.value) || '';
  if (to && S.deps && S.deps.hasGamePass && !S.deps.hasGamePass('alert')) {
    setStatus('🔒 Belirli kaptana uyarı için "Kaptan Uyarı Mesajı" GamePass gerekli', 'err');
    if (S.deps && S.deps.toast) S.deps.toast('🔒 Kaptan Uyarı Mesajı GamePass\'i gerekli — Mağaza → GamePass');
    return;
  }
  const have = S.deps && S.deps.getMoney ? S.deps.getMoney() : 0;
  if (have < ALERT_COST) { setStatus('Uyarı için ' + ALERT_COST + ' ₺ gerekli', 'err'); return; }
  send({ t: 'alert', msg, to: to || undefined });
  if (S.ui.alertMsg) S.ui.alertMsg.value = '';
  setStatus('📢 Uyarı gönderiliyor…', 'wait');
}

/* ============================================================
   BAŞLATMA
   ============================================================ */
export function init(deps) {
  S.deps = deps;
  loadCfg();
  const ui = S.ui;
  ui.panel = $id('mpPanel');
  ui.close = $id('mpClose');
  ui.url = $id('mpUrl');
  ui.connect = $id('mpConnect');
  ui.refresh = $id('mpRefresh');
  ui.worlds = $id('mpWorlds');
  ui.name = $id('mpName');
  ui.pass = $id('mpPass');
  ui.joinBtn = $id('mpJoin');
  ui.shareBtn = $id('mpShare');
  ui.leaveBtn = $id('mpLeave');
  ui.hostBox = $id('mpHostBox');
  ui.hostName = $id('mpHostName');
  ui.players = $id('mpPlayers');
  ui.count = $id('mpCount');
  ui.board = $id('mpBoard');
  ui.tabs = $id('mpTabs');
  ui.chat = $id('mpChat');
  ui.chatInput = $id('mpChatInput');
  ui.chatSend = $id('mpChatSend');
  ui.status = $id('mpStatus');
  ui.hud = $id('mpHud');
  ui.hudCount = $id('mpHudCount');
  ui.chatHud = $id('mpChatHud');
  ui.chatHudLog = $id('mpChatLog');
  ui.chatHudInput = $id('mpChatHudInput');
  ui.chatHudSend = $id('mpChatHudSend');
  ui.urlReset = $id('mpUrlReset');
  ui.payTo = $id('mpPayTo');
  ui.payAmt = $id('mpPayAmt');
  ui.paySend = $id('mpPaySend');
  ui.fresh = $id('mpFresh');
  ui.maxPlayers = $id('mpMaxPlayers');
  ui.hostCfg = $id('mpHostCfg');
  ui.hostTools = $id('mpHostTools');
  ui.manageTab = $id('mpManageTab');
  ui.managePlayers = $id('mpManagePlayers');
  ui.alertMsg = $id('mpAlertMsg');
  ui.alertTo = $id('mpAlertTo');
  ui.alertSend = $id('mpAlertSend');
  ui.subTabs = $id('mpSubTabs');
  ui.panes = document.querySelectorAll('.mp-pane');
  ui.clearBans = $id('mpClearBans');
  ui.closeRoom = $id('mpCloseRoom');
  ui.chatHudClose = $id('mpChatHudClose');

  const menuBtn = $id('menuMulti');
  if (menuBtn) menuBtn.addEventListener('click', openPanel);
  if (ui.close) ui.close.addEventListener('click', closePanel);
  if (ui.connect) ui.connect.addEventListener('click', connect);
  if (ui.refresh) ui.refresh.addEventListener('click', requestList);
  if (ui.joinBtn) ui.joinBtn.addEventListener('click', joinSelected);
  if (ui.shareBtn) ui.shareBtn.addEventListener('click', shareWorld);
  if (ui.leaveBtn) ui.leaveBtn.addEventListener('click', leaveWorld);
  if (ui.hud) ui.hud.addEventListener('click', openPanel);
  if (ui.urlReset) ui.urlReset.addEventListener('click', () => {
    if (ui.url) ui.url.value = DEFAULT_URL;
    S.cfg.url = DEFAULT_URL; saveCfg();
    setStatus('Sunucu adresi varsayılana sıfırlandı', 'ok');
  });
  if (ui.paySend) ui.paySend.addEventListener('click', sendMoney);
  if (ui.payAmt) ui.payAmt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendMoney(); } });
  if (ui.alertSend) ui.alertSend.addEventListener('click', sendAlert);
  if (ui.alertMsg) ui.alertMsg.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendAlert(); } });
  if (ui.subTabs) ui.subTabs.addEventListener('click', e => {
    const b = e.target.closest('.mp-tab'); if (b && b.dataset.mpsub) setMpSub(b.dataset.mpsub);
  });
  if (ui.managePlayers) ui.managePlayers.addEventListener('click', e => {
    const k = e.target.closest('.mp-kick'); if (k && k.dataset.id) send({ t: 'kick', to: k.dataset.id });
    const b = e.target.closest('.mp-ban'); if (b && b.dataset.id) send({ t: 'ban', to: b.dataset.id });
  });
  if (ui.clearBans) ui.clearBans.addEventListener('click', () => send({ t: 'clearbans' }));
  if (ui.closeRoom) ui.closeRoom.addEventListener('click', stopMP);
  if (ui.chatHudClose) ui.chatHudClose.addEventListener('click', () => { S.chatHidden = true; updateChatHud(true); });
  if (ui.players) ui.players.addEventListener('click', e => {
    const k = e.target.closest('.mp-kick'); if (k && k.dataset.id) send({ t: 'kick', to: k.dataset.id });
    const b = e.target.closest('.mp-ban'); if (b && b.dataset.id) send({ t: 'ban', to: b.dataset.id });
  });
  /* Liderlik / Kaptanlar sekmeleri */
  if (ui.tabs) ui.tabs.addEventListener('click', e => {
    const b = e.target.closest('.mp-tab');
    if (b && b.dataset.mptab) setMpTab(b.dataset.mptab);
  });
  if (ui.worlds) ui.worlds.addEventListener('click', e => {
    const b = e.target.closest('.mp-world');
    if (b && b.dataset.wid) selectWorld(b.dataset.wid);
  });
  if (ui.chatSend) ui.chatSend.addEventListener('click', () => sendChatFrom(ui.chatInput));
  if (ui.chatInput) ui.chatInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); sendChatFrom(ui.chatInput); }
  });
  if (ui.chatHudSend) ui.chatHudSend.addEventListener('click', () => sendChatFrom(ui.chatHudInput));
  if (ui.chatHudInput) ui.chatHudInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); sendChatFrom(ui.chatHudInput); }
    if (e.key === 'Escape') { e.preventDefault(); ui.chatHudInput.blur(); }
  });

  // ESC: yalnız panel açıksa kapat (oyunun ESC işleyicisine gitmesin)
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && ui.panel && ui.panel.classList.contains('open')) { closePanel(); e.stopPropagation(); return; }
    const tag = e.target && e.target.tagName;
    if (e.code === 'KeyT' && S.joined && tag !== 'INPUT' && tag !== 'TEXTAREA' && !document.body.classList.contains('in-menu')) {
      e.preventDefault();
      // Aç / kapa (görünürse gizle, gizliyse göster ve yazmaya odaklan)
      const visible = !!(ui.chatHud && ui.chatHud.classList.contains('on'));
      if (visible) {
        S.chatHidden = true; updateChatHud(true);
        if (ui.chatHudInput) ui.chatHudInput.blur();
      } else {
        S.chatHidden = false; updateChatHud(true);
        if (ui.chatHudInput) ui.chatHudInput.focus();
      }
    }
  }, true);

  prefillInputs();
  renderWorlds(); renderPlayers(); renderChat(); refreshUI(); updateChatHud();
  setStatus('Bağlı değil', '');
}

/* ============================================================
   DIŞA AÇILAN API
   ============================================================ */
export const MP = {
  init, update, hornRelay,
  openPanel, closePanel,
  connect, requestList, shareWorld,
  treasureTaken, sendTreasureReset, barrelTaken, mapPeers, boardPlayers, sendMoney,
  currentWorldId, stopMP,
  refreshPeerShips,
  isJoined: () => S.joined,
  isHost: () => S.isHost,
  peerCount: () => S.peers.size,
  myId: () => S.myId,
  sendPrestigeAsk, sendPrestigeVote, sendPrestigeStat,
};