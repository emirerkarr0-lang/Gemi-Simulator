/* ============================================================
   PRESTİJ SİSTEMİ — OTOMATİK TESTLER (Node, bağımlılıksız)
   Çalıştırma:  node tools/prestige-test.mjs
   ------------------------------------------------------------
   prestige.js saf mantığı sahte localStorage + sahte oyun durumu
   ile test edilir; ayrıca script.js entegrasyon noktaları statik
   olarak doğrulanır (import, init sırası, çarpan, kilitler).
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PRESTIGE_SRC = fs.readFileSync(path.join(root, 'prestige.js'), 'utf8');
const SCRIPT_SRC = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const SHIP_NAMES = [
  'Korsan Kalyonu', 'Yelkenli Yat', 'Yük Gemisi', 'Römorkör', 'Katamaran', 'Lüks Yat',
  'Balıkçı Teknesi', 'Buharlı Vapur', 'Yarış Teknesi', 'Yelkenli Firkateyn', 'Hücumbot',
  'Sürat Katamaranı', 'Konteyner Gemisi', 'Petrol Tankeri', 'Yolcu Feribotu', 'Trol Teknesi',
  'Ahşap Gulet', 'Trimaran', 'Savaş Firkateyni', 'Mega Yat', 'Jet Sürat 900',
  'Fırtına Katamaranı', 'Kraliyet İncisi'
];

/* ---- sahte localStorage ---- */
function makeStorage(initial = {}, opts = {}) {
  const m = new Map(Object.entries(initial));
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) {
      if (opts.failKey && String(k).indexOf(opts.failKey) === 0) throw new Error('quota');
      m.set(String(k), String(v));
    },
    removeItem(k) { m.delete(k); },
    dump() { return Object.fromEntries(m); },
    has(k) { return m.has(k); }
  };
}

/* ---- her test için taze modül örneği ---- */
let seq = 0;
async function loadFresh() {
  const src = PRESTIGE_SRC + '\n// instance ' + (++seq);
  const url = 'data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64');
  const mod = await import(url);
  return mod.Prestige;
}
function makeRunState(over) {
  return Object.assign({
    active: true, money: 500, ownedCount: 1, upgradeLevels: 0, careerStage: 0,
    level: 1, workers: 0, ingotWorkers: 0, workshopOwned: false, cargoDelivered: 0
  }, over || {});
}
function makeDeps(storage, runState) {
  const counters = { resets: 0, toasts: [], applied: 0, done: 0 };
  const deps = {
    storage,
    getRunState: () => runState,
    resetAllProgress: () => { counters.resets++; },
    onPrestigeApplied: () => { counters.applied++; },
    onPrestigeDone: () => { counters.done++; },
    gfxQuality: () => 'high',
    shipName: i => SHIP_NAMES[i] || ('Gemi #' + i),
    toast: (m, t, c) => { counters.toasts.push([m, t, c]); }
  };
  return { deps, counters };
}
function legacyFixture() {
  return {
    acikdeniz_settings_v1: JSON.stringify({ quality: 'mid', volMaster: 0.42, fps: true, sens: 1.3 }),
    acikdeniz_mp_v1: JSON.stringify({ name: 'KaptanX', url: 'wss://example' }),
    acikdeniz_worlds_v1: JSON.stringify([{ id: 'w1', name: 'Eski Dünya', mode: 'normal', seed: 123, created: 1 }]),
    acikdeniz_world_save_w1: JSON.stringify({ money: 999999, ownedS: [0, 4, 19], upg: { engine: 3 } }),
    acikdeniz_world_save_mpw777: JSON.stringify({ money: 55555, ownedS: [0, 9] }),
    acikdeniz_save_v1: JSON.stringify({ money: 4242 }),
    acikdeniz_lastworld_v1: 'w1'
  };
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✔ ' + name); pass++; }
  catch (e) { console.log('  ✘ ' + name + '\n     → ' + (e && e.message)); fail++; }
}
console.log('\n=== PRESTİJ MODÜL TESTLERİ ===');
/* 1) Yeni oyuncu */
await test('Yeni oyuncu doğru başlangıç profiliyle açılır (sıfırlama/bildirim yok)', async () => {
  const P = await loadFresh();
  const st = makeStorage();
  const { deps } = makeDeps(st, makeRunState());
  const prof = P.init(deps);
  assert.equal(prof.saveVersion, 2);
  assert.equal(prof.migration.done, true);
  assert.equal(prof.migration.migrated, false);
  assert.equal(prof.notice.pending, false);
  assert.equal(prof.prestige.level, 0);
  assert.equal(prof.prestige.points, 0);
  assert.equal(Object.keys(st.dump()).some(k => k.indexOf('acikdeniz_backup_v2_') === 0), false);
  assert.equal(P.shipUnlocked(0), true);
  assert.equal(P.moneyMul(), 1);
});

/* 2) Eski oyuncu: tek seferlik sıfırlama + ayar koruma + yedek */
await test('Eski kayıtlar bir kez sıfırlanır, ayarlar/MP korunur, yedek alınır', async () => {
  const P = await loadFresh();
  const st = makeStorage(legacyFixture());
  const { deps } = makeDeps(st, makeRunState());
  const prof = P.init(deps);
  const d = st.dump();
  assert.equal(d.acikdeniz_worlds_v1, undefined, 'worlds listesi silinmeli');
  assert.equal(d.acikdeniz_world_save_w1, undefined, 'dünya kaydı silinmeli');
  assert.equal(d.acikdeniz_world_save_mpw777, undefined, 'MP geçici dünya kaydı silinmeli');
  assert.equal(d.acikdeniz_save_v1, undefined, 'eski tek kayıt silinmeli');
  assert.equal(d.acikdeniz_lastworld_v1, undefined);
  assert.deepEqual(JSON.parse(d.acikdeniz_settings_v1), { quality: 'mid', volMaster: 0.42, fps: true, sens: 1.3 });
  assert.deepEqual(JSON.parse(d.acikdeniz_mp_v1), { name: 'KaptanX', url: 'wss://example' });
  const bkeys = Object.keys(d).filter(k => k.indexOf('acikdeniz_backup_v2_') === 0);
  assert.equal(bkeys.length, 1, 'tam olarak bir yedek alınmalı');
  const bk = JSON.parse(d[bkeys[0]]);
  assert.equal(bk.keys.acikdeniz_world_save_w1, legacyFixture().acikdeniz_world_save_w1, 'yedek eski kaydı içermeli');
  assert.equal(bk.keys.acikdeniz_settings_v1, legacyFixture().acikdeniz_settings_v1);
  assert.equal(prof.migration.done, true);
  assert.equal(prof.migration.migrated, true);
  assert.equal(prof.notice.pending, true, 'bildirim bekliyor olmalı');
  // İkinci açılış: yeni kayıtlar sıfırlanmamalı, yeni yedek/sıfırlama olmamalı
  const newSave = JSON.stringify({ money: 1234, ownedS: [0, 1] });
  st.setItem('acikdeniz_world_save_wnew', newSave);
  st.setItem('acikdeniz_worlds_v1', JSON.stringify([{ id: 'wnew', name: 'Yeni', mode: 'normal', seed: 9, created: 2 }]));
  const P2 = await loadFresh();
  const prof2 = P2.init(makeDeps(st, makeRunState()).deps);
  assert.equal(st.getItem('acikdeniz_world_save_wnew'), newSave, 'yeni dünya kaydı korunmalı');
  assert.equal(prof2.notice.pending, true, 'bildirim onaylanana kadar bekler');
  const bkeys2 = Object.keys(st.dump()).filter(k => k.indexOf('acikdeniz_backup_v2_') === 0);
  assert.equal(bkeys2.length, 1, 'ikinci açılışta yeni yedek/sıfırlama olmamalı');
});

/* 3) Bildirim: onay sonrası bir daha gösterilmez */
await test('Bildirim onaylanınca tekrar gösterilmez ve kalıcıdır', async () => {
  const P = await loadFresh();
  const st = makeStorage(legacyFixture());
  P.init(makeDeps(st, makeRunState()).deps);
  assert.equal(P.profile().notice.pending, true);
  P.ackNotice();                       // DOM yok → yalnız veri işaretlenir
  assert.equal(P.profile().notice.pending, false);
  assert.equal(P.profile().notice.ack, true);
  const raw = JSON.parse(st.getItem('acikdeniz_profile_v2'));
  assert.equal(raw.notice.pending, false);
  const P2 = await loadFresh();
  const prof2 = P2.init(makeDeps(st, makeRunState()).deps);
  assert.equal(prof2.notice.pending, false, 'yeni açılışta bildirim kapalı kalmalı');
});

/* 4) Yarıda kalan migrasyon: kaldığı yerden tamamlanır */
await test('Yarıda kalan kayıt geçişi sonraki açılışta tamamlanır', async () => {
  const P = await loadFresh();
  const st = makeStorage(legacyFixture());
  st.setItem('acikdeniz_profile_v2', JSON.stringify({
    v: 1, saveVersion: 2, migration: { done: false, migrated: true, backupKey: null, at: 1 },
    notice: { version: 2, pending: false, ack: true },
    prestige: { level: 0, points: 0, runEarned: 0, lifetimeEarned: 0, count: 0, unlocked: {}, pending: null, shop: {} }
  }));
  const prof = P.init(makeDeps(st, makeRunState()).deps);
  const d = st.dump();
  assert.equal(prof.migration.done, true);
  assert.equal(d.acikdeniz_world_save_w1, undefined, 'geçiş tamamlanmalı');
  assert.ok(Object.keys(d).some(k => k.indexOf('acikdeniz_backup_v2_') === 0), 'yedek alınmalı');
  assert.equal(prof.notice.pending, true);
});

/* 5) Yedek alınamazsa veri silinmez (güvenli durur, sonra yeniden denenir) */
await test('Yedek yazılamazsa ilerleme silinmez; sonraki açılışta yeniden denenir', async () => {
  const P = await loadFresh();
  const st = makeStorage(legacyFixture(), { failKey: 'acikdeniz_backup_v2_' });
  const prof = P.init(makeDeps(st, makeRunState()).deps);
  assert.equal(st.has('acikdeniz_world_save_w1'), true, 'yedek yokken kayıt silinmemeli');
  assert.equal(st.has('acikdeniz_worlds_v1'), true);
  assert.equal(prof.migration.done, false);
  // Depolama düzeldi → sonraki açılış (taze storage kopyası) geçişi tamamlar
  const safe = makeStorage(st.dump());
  const P2 = await loadFresh();
  const prof2 = P2.init(makeDeps(safe, makeRunState()).deps);
  assert.equal(prof2.migration.done, true);
  assert.equal(safe.has('acikdeniz_world_save_w1'), false);
  assert.ok(Object.keys(safe.dump()).some(k => k.indexOf('acikdeniz_backup_v2_') === 0));
});
/* 6) Para çarpanı tablosu ve tek uygulama */
await test('Para çarpanı seviye tablosu doğru ve kazanç sayacı işliyor', async () => {
  const P = await loadFresh();
  const st = makeStorage();
  const P0 = P.init(makeDeps(st, makeRunState()).deps);
  assert.equal(P0.prestige.level, 0);
  const expected = [1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.65, 1.7, 1.75, 1.8, 1.85];
  expected.forEach((v, lv) => assert.equal(P.multiplierFor(lv), v, 'seviye ' + lv));
  const base = P._test.defaultProfile();
  base.prestige.level = 1;
  P._test.setProfile(base);
  const out = P.gain(1000);
  assert.equal(out, 1200, 'çarpan bir kez uygulanmalı');
  assert.equal(P.profile().prestige.runEarned, 1200);
  assert.equal(P.profile().prestige.lifetimeEarned, 1200);
  assert.equal(P.gain(0), 0, 'sıfır kazanç sayaca yazılmamalı');
});

/* 7) Gereksinimler dinamik hesaplanır */
await test('Gereksinimler dinamik hesaplanır ve canPrestige doğru çalışır', async () => {
  const P = await loadFresh();
  const st = makeStorage();
  const run = makeRunState({ ownedCount: 1, upgradeLevels: 4, careerStage: 1, level: 5 });
  P.init(makeDeps(st, run).deps);
  let reqs = P.requirementsFor(0);
  assert.deepEqual(reqs.map(r => r.id), ['earned', 'ships', 'upgrades', 'career', 'level']);
  assert.equal(reqs.find(r => r.id === 'ships').done, false);
  assert.equal(reqs.find(r => r.id === 'upgrades').done, true);
  assert.equal(P.canPrestige(), false, 'para şartı eksikken prestij yapılamaz');
  assert.equal(P.startPrestige(), false, 'eksik şartla prestij başlamaz');
  assert.equal(P.profile().prestige.pending, null);
  // Tüm şartlar tamam
  P.gain(100000);
  run.ownedCount = 2;
  reqs = P.requirementsFor(0);
  assert.equal(reqs.every(r => r.done), true);
  assert.equal(P.canPrestige(), true);
  // İlerleme çubuğu yüzdeleri 0..1 arasında
  for (const r of reqs) assert.ok(r.pct >= 0 && r.pct <= 1);
});

/* 8) İçerik kilitleri */
await test('Gemi/yükseltme/işçi/atölye kilitleri prestij seviyesine göre açılır', async () => {
  const P = await loadFresh();
  const st = makeStorage();
  P.init(makeDeps(st, makeRunState()).deps);
  const base = P._test.defaultProfile();
  const at = lv => { base.prestige = Object.assign({}, P._test.defaultProfile().prestige, { level: lv }); P._test.setProfile(JSON.parse(JSON.stringify(base))); };
  at(0);
  assert.equal(P.shipUnlocked(0), true);
  assert.equal(P.shipUnlocked(2), true);
  assert.equal(P.shipUnlocked(4), false); assert.equal(P.shipReq(4), 1);
  assert.equal(P.upgradeUnlocked('engine', 2), true);
  assert.equal(P.upgradeUnlocked('engine', 3), false);
  assert.equal(P.upgradeUnlocked('auto', 1), false);
  assert.equal(P.workerUnlocked(0), true); assert.equal(P.workerUnlocked(1), false);
  assert.equal(P.ingotWorkerUnlocked(0), true); assert.equal(P.ingotWorkerUnlocked(1), false);
  assert.equal(P.workshopUnlocked(), false);
  at(1);
  assert.equal(P.shipUnlocked(4), true);
  assert.equal(P.upgradeUnlocked('auto', 2), true);
  assert.equal(P.upgradeUnlocked('engine', 3), false);
  assert.equal(P.workerUnlocked(1), true);
  assert.equal(P.workerUnlocked(2), false);
  at(2);
  assert.equal(P.upgradeUnlocked('engine', 3), true);
  assert.equal(P.workshopUnlocked(), true);
  assert.equal(P.workerUnlocked(2), true);
  assert.equal(P.ingotWorkerUnlocked(1), true);
  assert.equal(P.shipUnlocked(9), true);
  assert.equal(P.shipUnlocked(13), false);
  at(3);
  assert.equal(P.ingotWorkerUnlocked(2), true);
  assert.equal(P.shipUnlocked(18), true);
  assert.equal(P.shipUnlocked(19), false);
  at(5);
  for (let i = 0; i < 23; i++) assert.equal(P.shipUnlocked(i), true, 'gemi ' + i);
  // Kalıcı açılmış içerik seviye düşse bile kilitlenmez
  const p2 = P._test.defaultProfile();
  p2.prestige.level = 0; p2.prestige.unlocked = { 'ship:4': true };
  P._test.setProfile(p2);
  assert.equal(P.shipUnlocked(4), true, 'kalıcı içerik kilidi açık kalmalı');
});
/* 9) Tam prestij akışı + çökme kurtarma + çift ödül engeli */
await test('Prestij: sıfırlama → seviye/puan → tekrar ödül verilmez, yenilemede kurtarılır', async () => {
  const P = await loadFresh();
  const st = makeStorage();
  const run = makeRunState({ ownedCount: 2, upgradeLevels: 4, careerStage: 1, level: 5 });
  const inst = makeDeps(st, run);
  P.init(inst.deps);
  P.gain(100000);                                   // para şartı
  assert.equal(P.canPrestige(), true);
  assert.equal(P.startPrestige(), true);
  assert.ok(P.profile().prestige.pending, 'niyet kaydı hemen yazılmalı');
  assert.equal(inst.counters.resets, 0, 'animasyon bitmeden sıfırlama yapılmamalı');
  assert.equal(JSON.parse(st.getItem(P._test.PROFILE_KEY)).prestige.pending.to, 1);
  assert.equal(P.isBusy(), true, 'işlem sürerken meşgul');
  // Sayfa yenilendi: yarım kalan işlem devam eder
  const P2 = await loadFresh();
  const inst2 = makeDeps(st, makeRunState());
  P2.init(inst2.deps);
  P2.afterBoot();
  const pr = P2.profile().prestige;
  assert.equal(inst2.counters.resets, 1, 'sıfırlama bir kez yapılmalı');
  assert.equal(pr.level, 1);
  assert.equal(pr.points, 1);
  assert.equal(pr.count, 1);
  assert.equal(pr.runEarned, 0, 'yeni dönem kazancı sıfırlanmalı');
  assert.equal(pr.pending, null);
  assert.equal(pr.unlocked['ship:4'], true);
  assert.equal(pr.unlocked['upg:auto'], true);
  assert.equal(pr.unlocked['worker:1'], true);
  // Tekrar açılış / tekrar grant → ödül iki kez verilmez
  const tx = { id: 'pr-test', from: 0, to: 1, points: 1, stage: 'reset-done' };
  assert.equal(P2._test.applyGrant(tx), false);
  assert.equal(P2.profile().prestige.points, 1);
  P2.afterBoot();
  assert.equal(P2.profile().prestige.level, 1);
  assert.equal(P2.isBusy(), false);
});

/* 10) Sıfırlama tamamlanmış ama ödül verilmemiş (çökme) → sıfırlama tekrarlanmaz */
await test('Sıfırlama tamamlanıp ödül verilmeden kapanırsa: sıfırlama tekrarlanmaz, ödül bir kez verilir', async () => {
  const P = await loadFresh();
  const st = makeStorage();
  st.setItem('acikdeniz_profile_v2', JSON.stringify({
    v: 1, saveVersion: 2, migration: { done: true, migrated: false, backupKey: null, at: 0 },
    notice: { version: 2, pending: false, ack: true },
    prestige: { level: 0, points: 0, runEarned: 1234, lifetimeEarned: 5000, count: 0, unlocked: {},
      shop: {}, pending: { id: 'prX', from: 0, to: 1, points: 1, at: 1, stage: 'reset-done' } }
  }));
  const inst = makeDeps(st, makeRunState());
  P.init(inst.deps);
  P.afterBoot();
  assert.equal(inst.counters.resets, 0, 'tamamlanmış sıfırlama tekrarlanmamalı');
  assert.equal(P.profile().prestige.level, 1);
  assert.equal(P.profile().prestige.points, 1);
  assert.equal(P.profile().prestige.lifetimeEarned, 5000, 'ömür boyu kazanç korunur');
  assert.equal(P.profile().prestige.runEarned, 0);
});

/* 11) Ödül tablosu gerçek içerikle tutarlı */
await test('Ödül listesi çarpan/puan ve gerçek kilit açmalarını içerir', async () => {
  const P = await loadFresh();
  P.init(makeDeps(makeStorage(), makeRunState()).deps);
  const r1 = P.rewardsFor(1);
  assert.ok(r1.length <= 5);
  assert.ok(r1.some(x => x.name.includes('×1.2')), 'çarpan ödülü');
  assert.ok(r1.some(x => x.name.includes('+1 Prestij Puanı')), 'puan ödülü');
  assert.ok(r1.some(x => x.name.includes('yeni gemi') && x.desc.includes('Katamaran')), 'gemi açılışı');
  assert.ok(r1.some(x => x.desc.includes('Tecrübeli Kaptan')), 'işçi açılışı');
  const r2 = P.rewardsFor(2);
  assert.ok(r2.some(x => (x.name + ' ' + x.desc).includes('Atölye')), 'atölye açılışı');
  assert.ok(r2.some(x => (x.name + ' ' + x.desc).includes('Lv3')), 'yükseltme kademesi');
  const r3 = P.rewardsFor(3);
  assert.ok(r3.some(x => x.desc.includes('Baş Dökümcü')));
  const r4 = P.rewardsFor(4);
  assert.ok(r4.some(x => x.name.includes('+2 Prestij Puanı')), 'P4 çift puan');
  const r5 = P.rewardsFor(5);
  assert.ok(r5.some(x => x.desc.includes('Kraliyet İncisi')), 'efsanevi gemi');
});

/* 12) MAX seviyede prestij başlatılamaz */
await test('Maksimum prestij seviyesinde yeni prestij başlatılamaz', async () => {
  const P = await loadFresh();
  const st = makeStorage();
  const prof0 = P._test.defaultProfile();
  prof0.prestige.level = P._test.MAX_PRESTIGE;
  st.setItem('acikdeniz_profile_v2', JSON.stringify(prof0));
  P.init(makeDeps(st, makeRunState()).deps);
  assert.equal(P.canPrestige(), false);
  assert.equal(P.startPrestige(), false);
  assert.equal(P.profile().prestige.pending, null);
  assert.equal(P.multiplierFor(P._test.MAX_PRESTIGE), 1.85);
});
console.log('\n=== SCRIPT.JS ENTEGRASYON TESTLERİ ===');
await test('script.js: import, init sırası ve gelir çarpanı tek noktadan bağlı', async () => {
  assert.ok(SCRIPT_SRC.includes("import { Prestige } from './prestige.js?v=1'"), 'Prestige import edilmeli');
  const initPos = SCRIPT_SRC.indexOf('Prestige.init({');
  const loadPos = SCRIPT_SRC.indexOf('\nloadWorlds();');
  assert.ok(initPos > 0, 'Prestige.init çağrısı olmalı');
  assert.ok(loadPos > 0, 'loadWorlds çağrısı olmalı');
  assert.ok(initPos < loadPos, 'migrasyon dünyalar yüklenmeden önce çalışmalı');
  assert.ok(SCRIPT_SRC.includes('Prestige.afterBoot()'), 'boot sonrası bildirim/kurtarma bağlı olmalı');
  assert.ok(SCRIPT_SRC.includes('function prestigeGain('), 'çarpan yardımcısı olmalı');
  assert.ok(SCRIPT_SRC.includes('Prestige.isBusy()'), 'klavye kilidi olmalı');
  assert.ok(SCRIPT_SRC.includes('prestigeTouchUi()'), 'canlı güncelleme bağlı olmalı');
  assert.ok(SCRIPT_SRC.includes('resetAllProgress: prestigeResetProgress'), 'gerçek sıfırlama köprüsü olmalı');
  assert.ok(SCRIPT_SRC.includes("k.indexOf('acikdeniz_world_save_') === 0"), 'prestij sıfırlaması dünya kayıtlarını temizlemeli');
  // Çarpansız kalan gelir kalıpları olmamalı
  const bad = [
    'money += c.reward;', 'money += e.reward;', 'money += job.reward;', 'money += r.pay;',
    'money += sum;', 'money += st.money;', 'money += pr.amount || 0;', 'money += hunt.got * 250;'
  ];
  for (const b of bad) assert.equal(SCRIPT_SRC.includes(b), false, 'çarpan atlanmış: ' + b);
  // MP transferi çarpanlanmamalı (para yaratmaz)
  assert.ok(/function mpAddMoney\(d\) \{ d = Math\.round\(\+d \|\| 0\); if \(!d\) return; money \+= d;/.test(SCRIPT_SRC));
  const uses = (SCRIPT_SRC.match(/prestigeGain\(/g) || []).length;
  assert.ok(uses >= 12, 'tüm gelir noktaları prestigeGain kullanmalı (bulunan: ' + uses + ')');
});

await test('script.js: Kaptanlık → Prestij sekmesi ve mağaza kilitleri bağlı', async () => {
  assert.ok(SCRIPT_SRC.includes("['prestige','🏆 Prestij']"), 'Prestij sekmesi eklenmeli');
  assert.ok(SCRIPT_SRC.includes("captainTab === 'prestige'"), 'sekme render bağlantısı olmalı');
  for (const fn of ['Prestige.shipUnlocked(', 'Prestige.upgradeUnlocked(', 'Prestige.workerUnlocked(',
    'Prestige.ingotWorkerUnlocked(', 'Prestige.workshopUnlocked(', 'Prestige.lockText(']) {
    assert.ok(SCRIPT_SRC.includes(fn), fn + ' kullanılmalı');
  }
  assert.ok(SCRIPT_SRC.includes("money -= pr; owned.add(i);"), 'gemi satın alma akışı korunmalı');
});

await test('index.html + prestige.css: bildirim, animasyon ve stiller mevcut', async () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'prestige.css'), 'utf8');
  assert.ok(html.includes('prestige.css?v=1'), 'stil bağlantısı');
  assert.ok(html.includes('id="prestigeNotice"'), 'bildirim konteyneri');
  assert.ok(html.includes('id="prNoticeOk"'), 'Tamam butonu');
  assert.ok(html.includes('id="prestigeOverlay"'), 'animasyon konteyneri');
  assert.ok(html.includes('YENİ DÖNEM BAŞLADI!'), 'bildirim başlığı');
  assert.ok(html.includes('Yeni Prestij sistemi ve ilerleme mekanikleri nedeniyle eski oyun kayıtları'),
    'bildirim metni');
  for (const c of ['.pr-hero', '.pr-req', '.pr-btn', '.pr-stage-1', '.pr-stage-4', '.pr-conf', '.pr-spark',
    '@media (max-width:600px)', 'prefers-reduced-motion']) {
    assert.ok(css.includes(c), 'CSS eksik: ' + c);
  }
});

console.log('\n=== SONUÇ ===');
console.log('  Başarılı: ' + pass + ' | Başarısız: ' + fail);
if (fail) { console.log('\n  ✘ Bazı testler başarısız oldu.\n'); process.exit(1); }
console.log('  ✔ Tüm prestij testleri geçti.\n');