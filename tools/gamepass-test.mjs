/* ============================================================
   GAMEPASS — OTOMATİK TESTLER
   Çalıştırma:  node tools/gamepass-test.mjs
   ------------------------------------------------------------
   1) gamepass.js mantık: katalog, fiyat sınırları, prestij/para
      kuralları, çift satın alma, kalıcılık, efekt API'leri.
   2) Prestij entegrasyonu: prestij migrasyonu + sıfırlama GamePass
      kaydını silmez; prestij sonrası avantajlar aktif kalır.
   3) server.js: hedefli uyarı yalnız alıcıya gider; boş/uzun/self/
      geçersiz hedef reddedilir; hız limiti çalışır.
   4) script.js / index.html / multiplayer.js statik bağlantıları.
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { WebSocket } from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const GP_SRC = fs.readFileSync(path.join(root, 'gamepass.js'), 'utf8');
const PRESTIGE_SRC = fs.readFileSync(path.join(root, 'prestige.js'), 'utf8');
const SCRIPT_SRC = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const MP_SRC = fs.readFileSync(path.join(root, 'multiplayer.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const HTML = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
let modSeq = 0;
async function loadModule(src) {
  const url = 'data:text/javascript;base64,' + Buffer.from(src + '\n// instance ' + (++modSeq), 'utf8').toString('base64');
  return import(url);
}
async function loadGP() { return (await loadModule(GP_SRC)).GamePass; }
async function loadPrestige() { return (await loadModule(PRESTIGE_SRC)).Prestige; }

/* ---- sahte localStorage ---- */
function makeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    dump() { return Object.fromEntries(m); },
    has(k) { return m.has(k); }
  };
}
/* gamepass.js her test için temiz örnek (modül durumu izole) — loadGP/loadPrestige yukarıda */
function makeDeps(storage, opt = {}) {
  const st = { money: opt.money != null ? opt.money : 100000, level: opt.level != null ? opt.level : 2, spent: [] };
  const deps = {
    storage,
    getPrestigeLevel: () => st.level,
    getMoney: () => st.money,
    spendMoney: (amt) => { if (st.money < amt) return false; st.money -= amt; st.spent.push(amt); return true; },
    toast: () => {}, uiClick: () => {}, saveGame: () => {}
  };
  return { deps, st };
}
let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✔ ' + name); pass++; }
  catch (e) { console.log('  ✘ ' + name + '\n     → ' + (e && e.message)); fail++; }
}
console.log('\n=== GAMEPASS MODÜL TESTLERİ ===');
/* 1) Katalog ve fiyat sınırları */
await test('10 GamePass, fiyatlar 10.000–60.000 ₺, tümü en az Prestij 2', async () => {
  const GP = await loadGP();
  GP.init(makeDeps(makeStorage()).deps);
  const list = GP.list();
  assert.equal(list.length, 10, 'tam 10 GamePass olmalı');
  const ids = new Set(list.map(g => g.id));
  assert.equal(ids.size, 10, 'kimlikler benzersiz');
  for (const g of list) {
    assert.ok(g.price >= 10000 && g.price <= 60000, g.id + ' fiyat aralığı: ' + g.price);
    assert.equal(g.prestigeReq, 2, g.id + ' Prestij 2 şartı');
    assert.ok(g.name && g.desc && g.icon, g.id + ' ad/açıklama/ikon');
  }
  const expected = ['rollskip', 'money', 'stormshield', 'smartauto', 'nitro', 'cargo', 'workerfish', 'weather', 'fogvision', 'alert'];
  assert.deepEqual([...ids].sort(), expected.sort(), 'istenen 10 GamePass');
  assert.equal(GP.get('money').price, 50000);
  assert.equal(GP.get('nitro').price, 60000);
});

/* 2) Prestij 1 kilidi */
await test('Prestij 1 oyuncusu GamePass satın alamaz (para yeterli olsa da)', async () => {
  const GP = await loadGP();
  const st = makeStorage();
  const { deps, st: state } = makeDeps(st, { level: 1, money: 200000 });
  GP.init(deps);
  const r = GP.canBuy('smartauto');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'prestige');
  assert.equal(r.need, 2);
  const b = GP.buy('smartauto');
  assert.equal(b.ok, false);
  assert.equal(GP.has('smartauto'), false, 'sahiplik yazılmamalı');
  assert.equal(state.money, 200000, 'para düşmemeli');
  assert.equal(state.spent.length, 0);
  assert.equal(st.has('acikdeniz_gamepass_v1'), false, 'kayıt oluşmamalı');
});

/* 3) Prestij 2 + yeterli para → satın alma */
await test('Prestij 2 oyuncusu yeterli parayla satın alır; para düşer, kayıt yazılır', async () => {
  const GP = await loadGP();
  const st = makeStorage();
  const { deps, st: state } = makeDeps(st, { level: 2, money: 60000 });
  GP.init(deps);
  const b = GP.buy('money');
  assert.equal(b.ok, true);
  assert.equal(GP.has('money'), true);
  assert.equal(state.money, 10000, '50.000 ₺ düşmeli');
  const saved = JSON.parse(st.getItem('acikdeniz_gamepass_v1'));
  assert.ok(saved.owned.money > 0, 'sahiplik kalıcı kayda yazılmalı');
  assert.equal(GP.moneyMul(), 1.3);
  // Çift satın alma engeli
  const again = GP.buy('money');
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'owned');
  assert.equal(state.money, 10000, 'ikinci kez para düşmemeli');
  assert.equal(state.spent.length, 1);
});

/* 4) Yetersiz para */
await test('Yetersiz para: satın alma engellenir, para/sahiplik değişmez', async () => {
  const GP = await loadGP();
  const st = makeStorage();
  const { deps, st: state } = makeDeps(st, { level: 2, money: 10000 });
  GP.init(deps);
  const r = GP.canBuy('nitro');            // 60.000
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'money');
  const b = GP.buy('nitro');
  assert.equal(b.ok, false);
  assert.equal(GP.has('nitro'), false);
  assert.equal(state.money, 10000);
  assert.equal(state.spent.length, 0);
});

/* 5) Sayfa yenileme: yeni modül örneği aynı storage'dan sahipliği okur */
await test('Sahiplik sayfa yenilemesinden sonra korunur', async () => {
  const st = makeStorage();
  const GP1 = await loadGP();
  GP1.init(makeDeps(st, { level: 2, money: 50000 }).deps);
  assert.equal(GP1.buy('cargo').ok, true);
  assert.equal(GP1.cargoBonusHours(), 2);
  const GP2 = await loadGP();               // "yeniden açılış"
  GP2.init(makeDeps(st, { level: 0, money: 0 }).deps);
  assert.equal(GP2.has('cargo'), true, 'sahiplik korunmalı');
  assert.equal(GP2.cargoBonusHours(), 2, 'avantaj otomatik aktif');
  assert.equal(GP2.ownedIds().length, 1);
});

/* 6) Efekt API'leri (tek uygulama / doğru kapsam) */
await test('Efekt API: para ×1.3, kargo +2, hava %50, sis görüş +%50 (yalnız doğru hava)', async () => {
  const GP = await loadGP();
  const st = makeStorage();
  const { deps } = makeDeps(st, { level: 2, money: 300000 });
  GP.init(deps);
  assert.equal(GP.moneyMul(), 1, 'satin alinmadan carpan yok');
  GP.buy('money'); GP.buy('cargo'); GP.buy('weather'); GP.buy('fogvision');
  assert.equal(GP.moneyMul(), 1.3);
  assert.equal(GP.moneyMul(), 1.3, 'çarpan üst üste binmez');
  assert.equal(GP.cargoHours(14), 16);
  assert.equal(GP.cargoHours(14), 16, 'aynı tabana iki kez eklenmez');
  assert.equal(GP.cargoHours(10), 12);
  assert.equal(GP.weatherDuration(300, 'storm'), 150);
  assert.equal(GP.weatherDuration(300, 'fog'), 150);
  assert.equal(GP.weatherDuration(300, 'rain'), 150);
  assert.equal(GP.weatherDuration(300, 'clear'), 300);
  assert.equal(GP.weatherDuration(300, 'cloudy'), 300);
  assert.equal(GP.weatherDuration(300, 'storm'), 150, 'tekrar çağrı bileşik değil');
  assert.ok(Math.abs(GP.fogVisionMul('fog') - (1 / 1.5)) < 1e-9);
  assert.equal(GP.fogVisionMul('clear'), 1);
  assert.equal(GP.fogVisionMul('storm'), 1);
  // Etkisiz GamePass sahipliği diğerlerini açmaz
  assert.equal(GP.has('nitro'), false);
  assert.equal(GP.has('workerfish'), false);
  // Nitro çarpanı: sahip değilken Turbo aynı, sahipken 2 katı
  assert.equal(GP.nitroBoost(1.3), 1.3);
  GP.buy('nitro'); GP.buy('workerfish');
  assert.equal(GP.nitroBoost(1.3), 2.6, 'Nitro = Turbo × 2');
  assert.equal(GP.nitroBoost(1.3), 2.6, 'üst üste binmez');
  // İşçi balık zamanlayıcısı: 60 sn'de tam 1, artan süre taşınmaz
  assert.deepEqual(GP.workerFishStep(0, 10, true), { acc: 10, catch: false });
  assert.deepEqual(GP.workerFishStep(59, 1, true), { acc: 0, catch: true });
  assert.deepEqual(GP.workerFishStep(0, 60, true), { acc: 0, catch: true });
  assert.deepEqual(GP.workerFishStep(0, 130, true), { acc: 10, catch: true });
  assert.deepEqual(GP.workerFishStep(30, 10, false), { acc: 0, catch: false }, 'çalışan işçi yoksa sıfır');
});
/* 7) Prestij kalıcılığı: migrasyon ve prestij sıfırlaması GamePass'i silmez */
await test('Prestij migrasyonu/sıfırlaması GamePass kaydını silmez; avantajlar aktif kalır', async () => {
  const st = makeStorage();
  const GP = await loadGP();
  GP.init(makeDeps(st, { level: 2, money: 60000 }).deps);
  assert.equal(GP.buy('money').ok, true);
  const gpRaw = st.getItem('acikdeniz_gamepass_v1');
  assert.ok(gpRaw, 'GamePass kaydı yazılmalı');
  // Eski oyun kayıtları (migrasyon tetiklensin) + ayarlar
  st.setItem('acikdeniz_worlds_v1', JSON.stringify([{ id: 'w1', name: 'Eski', mode: 'normal', seed: 1, created: 1 }]));
  st.setItem('acikdeniz_world_save_w1', JSON.stringify({ money: 999, ownedS: [0, 4], upg: { engine: 3 } }));
  st.setItem('acikdeniz_settings_v1', JSON.stringify({ quality: 'mid', volMaster: 0.3 }));
  const P = await loadPrestige();
  const run = { active: true, money: 500, ownedCount: 1, upgradeLevels: 0, careerStage: 0, level: 1, workers: 0, ingotWorkers: 0, workshopOwned: false, cargoDelivered: 0 };
  const counters = { resets: 0 };
  P.init({
    storage: st,
    getRunState: () => run,
    resetAllProgress: () => {
      counters.resets++;
      for (const k of Object.keys(st.dump())) if (k.indexOf('acikdeniz_world_save_') === 0) st.removeItem(k);
      st.removeItem('acikdeniz_worlds_v1'); st.removeItem('acikdeniz_lastworld_v1'); st.removeItem('acikdeniz_save_v1');
    },
    gfxQuality: () => 'high', shipName: i => 'Gemi ' + i, toast: () => {}
  });
  assert.equal(st.getItem('acikdeniz_gamepass_v1'), gpRaw, 'migrasyon GamePass kaydını değiştirmemeli');
  assert.equal(st.has('acikdeniz_world_save_w1'), false, 'dünya kaydı sıfırlanmalı');
  assert.equal(JSON.parse(st.getItem('acikdeniz_settings_v1')).volMaster, 0.3, 'ayarlar korunmalı');
  // Prestij işlemi (sıfırlama + seviye artışı)
  P._test.completeResetAndGrant({ id: 'gp-test', from: 0, to: 1, points: 1, stage: 'reset' });
  assert.equal(counters.resets, 1);
  assert.equal(P.level(), 1);
  assert.equal(st.getItem('acikdeniz_gamepass_v1'), gpRaw, 'prestij sıfırlaması GamePass kaydını silmemeli');
  const GP2 = await loadGP();
  GP2.init({ storage: st, getPrestigeLevel: () => P.level(), getMoney: () => 0, spendMoney: () => false, toast: () => {} });
  assert.equal(GP2.has('money'), true, 'prestij sonrası sahiplik korunmalı');
  assert.equal(GP2.moneyMul(), 1.3, 'prestij sonrası çarpan otomatik aktif');
  // Prestij modülü GamePass anahtarını hiç bilmemeli (silme riski yok)
  assert.equal(PRESTIGE_SRC.includes('acikdeniz_gamepass_v1'), false);
  assert.equal(SCRIPT_SRC.includes("removeItem('acikdeniz_gamepass"), false);
});

/* 8) Statik entegrasyon bağlantıları */
await test('script.js / index.html / multiplayer.js bağlantıları tam', async () => {
  assert.ok(SCRIPT_SRC.includes("import { GamePass } from './gamepass.js?v=1'"));
  assert.ok(SCRIPT_SRC.includes('GamePass.init({'));
  assert.ok(SCRIPT_SRC.includes("name === 'GamePass') GamePass.renderShop(body)"));
  assert.ok(SCRIPT_SRC.includes('GamePass.refreshShop()'));
  assert.ok(SCRIPT_SRC.includes('GamePass.moneyMul()'));
  assert.ok(SCRIPT_SRC.includes('GamePass.nitroBoost(BOOST_MUL)'), 'Nitro mevcut Turbo çarpanına bağlı');
  assert.ok(SCRIPT_SRC.includes("GamePass.has('stormshield')"));
  assert.ok(SCRIPT_SRC.includes("GamePass.has('smartauto')"));
  assert.ok(SCRIPT_SRC.includes('GamePass.cargoHours('));
  assert.ok(SCRIPT_SRC.includes('GamePass.workerFishStep('), 'işçi balık zamanlayıcısı');
  assert.ok(SCRIPT_SRC.includes('GamePass.weatherDuration('));
  assert.ok(SCRIPT_SRC.includes('GamePass.fogVisionMul('));
  assert.ok(SCRIPT_SRC.includes("GamePass.has('rollskip')"));
  assert.ok(SCRIPT_SRC.includes('hasGamePass: (id)'), 'MP köprüsü');
  assert.ok(HTML.includes('gamepass.css?v=1'));
  assert.ok(HTML.includes('<button class="menu-btn" data-shop="GamePass">GamePass</button>'));
  assert.ok(HTML.includes('id="gpConfirm"'));
  assert.ok(HTML.includes('id="nitroFx"'));
  assert.ok(HTML.includes('id="mpAlertTo"'));
  assert.ok(MP_SRC.includes('updateAlertList()'));
  assert.ok(MP_SRC.includes("case 'alertSent'"));
  assert.ok(MP_SRC.includes('hasGamePass'));
  assert.ok(SERVER_SRC.includes("t: 'alertSent'"));
  assert.ok(SERVER_SRC.includes('alertrate'));
  assert.ok(SERVER_SRC.includes('toName: tp.name'));
});
/* ============================================================
   SUNUCU TESTİ — hedefli uyarı + doğrulama + hız limiti
   ============================================================ */
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}
function waitPort(port, timeoutMs = 6000) {
  const t0 = Date.now();
  return new Promise((res, rej) => {
    const tryConnect = () => {
      const s = net.connect(port, '127.0.0.1');
      s.once('connect', () => { s.destroy(); res(); });
      s.once('error', () => {
        s.destroy();
        if (Date.now() - t0 > timeoutMs) rej(new Error('sunucu portu açılmadı'));
        else setTimeout(tryConnect, 120);
      });
    };
    tryConnect();
  });
}
function mpClient(port) {
  const ws = new WebSocket('ws://127.0.0.1:' + port);
  const msgs = [], waiters = [];
  ws.on('message', raw => {
    let m; try { m = JSON.parse(String(raw)); } catch (_) { return; }
    const wi = waiters.findIndex(w => w.pred(m));
    if (wi >= 0) { const w = waiters.splice(wi, 1)[0]; clearTimeout(w.t); w.res(m); return; }
    msgs.push(m);
  });
  const waitFor = (pred, ms = 3500) => new Promise((res, rej) => {
    const i = msgs.findIndex(pred);
    if (i >= 0) return res(msgs.splice(i, 1)[0]);
    const t = setTimeout(() => {
      const k = waiters.findIndex(w => w.t === t); if (k >= 0) waiters.splice(k, 1);
      rej(new Error('zaman aşımı (mesaj gelmedi)'));
    }, ms);
    waiters.push({ pred, res, t });
  });
  const open = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  return { ws, open, waitFor, send: o => ws.send(JSON.stringify(o)), msgs, close: () => { try { ws.close(); } catch (_) {} } };
}

console.log('\n=== SUNUCU (WSS) UYARI TESTLERİ ===');
await test('Hedefli uyarı yalnız alıcıya gider; doğrulama ve hız limiti çalışır', async () => {
  const port = await freePort();
  const srv = spawn(process.execPath, ['server.js'], { cwd: root, env: Object.assign({}, process.env, { PORT: String(port) }), stdio: ['ignore', 'pipe', 'pipe'] });
  let A, B, C;
  try {
    await waitPort(port);
    A = mpClient(port); await A.open;
    A.send({ t: 'hostworld', worldId: 'gpw' + Date.now(), seed: 424242, name: 'KaptanA', worldName: 'GP Test', password: '', maxPlayers: 8, fresh: false });
    const wA = await A.waitFor(m => m.t === 'welcome');
    const wid = wA.worldId;
    B = mpClient(port); await B.open;
    B.send({ t: 'joinworld', worldId: wid, name: 'KaptanB', password: '', ship: 0 });
    const wB = await B.waitFor(m => m.t === 'welcome');
    C = mpClient(port); await C.open;
    C.send({ t: 'joinworld', worldId: wid, name: 'KaptanC', password: '', ship: 0 });
    const wC = await C.waitFor(m => m.t === 'welcome');

    // --- doğrulama (başarısız istekler hız limitini tüketmez) ---
    A.send({ t: 'alert', msg: '   ' });
    assert.equal((await A.waitFor(m => m.t === 'error' && m.code === 'badmsg')).code, 'badmsg');
    A.send({ t: 'alert', msg: 'x'.repeat(200) });
    assert.equal((await A.waitFor(m => m.t === 'error' && m.code === 'badmsg')).code, 'badmsg');
    A.send({ t: 'alert', msg: 'kendime', to: wA.id });
    assert.equal((await A.waitFor(m => m.t === 'error' && m.code === 'badto')).code, 'badto');
    A.send({ t: 'alert', msg: 'yok', to: 'olmayan-id' });
    assert.equal((await A.waitFor(m => m.t === 'error' && m.code === 'notarget')).code, 'notarget');

    // --- hedefli gönderim ---
    A.send({ t: 'alert', msg: 'B kaptanına özel', to: wB.id });
    const gotB = await B.waitFor(m => m.t === 'alert');
    assert.equal(gotB.msg, 'B kaptanına özel');
    assert.equal(gotB.to, wB.id);
    assert.equal(gotB.toName, 'KaptanB');
    assert.equal(gotB.name, 'KaptanA');
    const sentA = await A.waitFor(m => m.t === 'alertSent');
    assert.equal(sentA.toName, 'KaptanB');
    await new Promise(r => setTimeout(r, 400));
    assert.equal(C.msgs.some(m => m.t === 'alert'), false, 'hedef olmayan C mesaj almamalı');

    // --- hız limiti (min 4 sn aralık) ---
    A.send({ t: 'alert', msg: 'çok hızlı', to: wC.id });
    const rate = await A.waitFor(m => m.t === 'error' && m.code === 'alertrate');
    assert.equal(rate.code, 'alertrate');
    await new Promise(r => setTimeout(r, 250));
    assert.equal(C.msgs.some(m => m.t === 'alert'), false, 'hız limitinde C mesaj almamalı');

    // --- bekleme sonrası tüm kaptanlara (mevcut davranış korunur) ---
    await new Promise(r => setTimeout(r, 4200));
    A.send({ t: 'alert', msg: 'herkese duyuru' });
    const bAll = await B.waitFor(m => m.t === 'alert' && m.msg === 'herkese duyuru');
    const cAll = await C.waitFor(m => m.t === 'alert' && m.msg === 'herkese duyuru');
    assert.equal(bAll.to, undefined, 'broadcast hedefsiz olmalı');
    assert.ok(cAll);
    await A.waitFor(m => m.t === 'alertSent');
    await new Promise(r => setTimeout(r, 150));
    assert.equal(A.msgs.some(m => m.t === 'alert'), false, 'gönderen kendi uyarısını almamalı');
  } finally {
    if (A) A.close(); if (B) B.close(); if (C) C.close();
    try { srv.kill(); } catch (_) {}
  }
});

console.log('\n=== SONUÇ ===');
console.log('  Başarılı: ' + pass + ' | Başarısız: ' + fail);
if (fail) { console.log('\n  ✘ Bazı GamePass testleri başarısız oldu.\n'); process.exit(1); }
console.log('  ✔ Tüm GamePass testleri geçti.\n');