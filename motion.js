/* motion.js — premium arayüz animasyon denetleyicisi (v2)
   ------------------------------------------------------------------
   Görevleri:
   1) .fx-enter kapısı: liste/kart giriş animasyonları yalnız panel veya
      sekme GERÇEKTEN açıldığında oynar. Böylece bir satın alma ya da
      adet değişimi yüzünden tüm kartlar yeniden animasyona girmez
      (aynı animasyonun üst üste tetiklenmesi engellenir).
   2) Çok oyunculu sohbet/oyuncu/dünya listelerinde yalnız YENİ öğeleri
      .fx-new ile işaretler (mevcut olanlar animasyonsuz kalır).
   3) Menü ekranı / seçili gemi değişiminde hafif vurgu.

   Oyun mantığına dokunmaz; yalnız sunum sınıfları ekler/çıkarır.
   prefers-reduced-motion açıkken hiçbir şey tetiklemez.
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  /* --- .fx-enter kapısı: kısa süreli sınıf + reflow ile yeniden oynatma --- */
  function enter(el, ms) {
    if (!el) return;
    try {
      var had = el.classList.contains('fx-enter');
      if (had) {
        el.classList.remove('fx-enter');
        void el.offsetWidth;            // yalnızca yeniden oynatmada tek reflow
      }
      el.classList.add('fx-enter');
      if (el._fxT) clearTimeout(el._fxT);
      el._fxT = setTimeout(function () {
        el.classList.remove('fx-enter');
        el._fxT = 0;
      }, ms || 1150);
    } catch (_) { /* sunum katmanı: hiçbir hata oyunu etkilemesin */ }
  }

  /* --- "open" sınıfı yalnız EKLENDİĞİNDE tetikle --- */
  function watchOpen(el, ms) {
    if (!el) return;
    var was = el.classList.contains('open');
    new MutationObserver(function () {
      var is = el.classList.contains('open');
      if (is === was) return;
      was = is;
      if (is) enter(el, ms);
    }).observe(el, { attributes: true, attributeFilter: ['class'] });
  }

  /* ============================ 1) ANA MENÜ ============================ */
  var menu = $('menu');
  var lastMenuCls = menu ? menu.className : '';
  var lastSubSig = '';

  function menuScreen() {
    if (!menu) return null;
    if (menu.classList.contains('sub')) return $('menuSub');
    if (menu.classList.contains('shop')) return $('menuShop');
    return $('menuMain');
  }
  function subSig() {
    var sb = $('subBody');
    if (!sb) return '';
    var f = sb.firstElementChild;
    return sb.children.length + '|' + (f ? (f.className || f.tagName) : '');
  }
  /* Statik öğenin CSS animasyonunu yeniden oynat (eski motion.js tekniği) */
  function restart(el) {
    if (!el) return;
    el.style.animation = 'none';
    void el.offsetWidth;          // reflow → animasyon sıfırlanır
    el.style.animation = '';
  }
  function replayMenu() {
    if (!menu || menu.classList.contains('hide')) return;
    var scr = menuScreen();
    if (!scr) return;
    /* Statik başlık/butonların CSS animasyonunu yeniden başlat */
    var items = scr.querySelectorAll('.menu-logo,.menu-worldtag,.menu-ship,.menu-btn');
    for (var i = 0; i < items.length; i++) restart(items[i]);
    /* Alt ekran içeriği (kartlar/listeler) .fx-enter kapısından geçer */
    if (menu.classList.contains('sub')) {
      lastSubSig = subSig();
      enter($('menuSub'), 1000);
    }
  }

  if (menu) {
    new MutationObserver(function () {
      if (menu.className === lastMenuCls) return;
      lastMenuCls = menu.className;
      replayMenu();
    }).observe(menu, { attributes: true, attributeFilter: ['class'] });
  }
  /* Alt ekran içeriği değiştiğinde (ör. Ayarlar > alt başlık) giriş animasyonu */
  var subBody = $('subBody');
  if (subBody) {
    lastSubSig = subSig();
    new MutationObserver(function () {
      if (!menu || !menu.classList.contains('sub')) return;
      var s = subSig();
      if (s === lastSubSig) return;
      lastSubSig = s;
      enter($('menuSub'), 1000);
    }).observe(subBody, { childList: true });
  }
  /* Seçili gemi adı değişince hafif "bump" */
  var shipName = $('menuShipName');
  if (shipName) {
    var lastShip = shipName.textContent;
    new MutationObserver(function () {
      var t = shipName.textContent;
      if (t === lastShip) return;
      lastShip = t;
      shipName.classList.remove('fx-bump');
      void shipName.offsetWidth;
      shipName.classList.add('fx-bump');
    }).observe(shipName, { childList: true, characterData: true, subtree: true });
  }

  /* ============================ 2) LİMAN ============================ */
  var harbor = $('harbor');
  if (harbor) {
    var prevScreen = harbor.dataset.screen || 'home';
    /* ÖNEMLİ: enter() bu elemanın sınıfını değiştirir. Guard olmadan
       "class" gözlemcisi kendi kendini sonsuz tetikler (sayfa kilitlenir).
       Bu yüzden yalnızca open durumu GERÇEKTEN değiştiğinde çalışır. */
    var wasOpen = harbor.classList.contains('open');
    new MutationObserver(function () {
      var isOpen = harbor.classList.contains('open');
      var changed = (isOpen !== wasOpen);
      wasOpen = isOpen;
      if (!changed) return;
      if (!isOpen) return;
      if (harbor.classList.contains('closing')) return;      // çıkış animasyonuyla çakışmasın
      enter(harbor, 1400);
    }).observe(harbor, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(function () {
      var s = harbor.dataset.screen || 'home';
      if (s === prevScreen) return;                          // renderHarbor her çizimde yazar
      prevScreen = s;
      if (harbor.classList.contains('open')) enter(harbor, 1200);
    }).observe(harbor, { attributes: true, attributeFilter: ['data-screen'] });
  }

  /* ==================== 3) MODALLAR / KATMANLAR ==================== */
  watchOpen($('workshop'), 1000);
  watchOpen($('wsPick'), 700);
  watchOpen($('worldCreate'), 700);
  watchOpen($('mpPanel'), 700);
  watchOpen($('questDone'), 700);
  watchOpen($('fishGame'), 800);
  watchOpen($('digGame'), 800);
  watchOpen($('castGame'), 700);
  watchOpen($('cutscene'), 800);
  watchOpen($('bigMap'), 700);

  /* Sohbet kapağı (oyun içi) */
  (function () {
    var ch = $('mpChatHud');
    if (!ch) return;
    var was = ch.classList.contains('on');
    new MutationObserver(function () {
      var is = ch.classList.contains('on');
      if (is === was) return;
      was = is;
      if (is) enter(ch, 700);
    }).observe(ch, { attributes: true, attributeFilter: ['class'] });
  })();

  /* Sandbox paneli (data-open ile açılır; inline display'e dokunulmaz) */
  (function () {
    var sb = $('sandboxPanel');
    if (!sb) return;
    var was = sb.dataset.open === '1';
    new MutationObserver(function () {
      var is = sb.dataset.open === '1';
      if (is === was) return;
      was = is;
      if (is) enter(sb, 700);
    }).observe(sb, { attributes: true, attributeFilter: ['data-open'] });
  })();

  /* Dinamik oluşturulan köpek balığı katmanı */
  (function () {
    new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var adds = recs[i].addedNodes;
        for (var j = 0; j < adds.length; j++) {
          var n = adds[j];
          if (n && n.id === 'sharkGameOverlay') enter(n, 800);
        }
      }
    }).observe(document.body, { childList: true });
  })();

  /* ============ 4) ÇOK OYUNCULU: YENİ ÖĞE İŞARETLEME ============ */
  function ownKey(n) { return (n.className || '') + '|' + (n.textContent || '').slice(0, 44); }
  function watchListNew(box) {
    if (!box) return;
    var prev = {}, i;
    for (i = 0; i < box.children.length; i++) prev[ownKey(box.children[i])] = 1;
    new MutationObserver(function () {
      var kids = box.children, next = {};
      for (var m = 0; m < kids.length; m++) {
        var k = ownKey(kids[m]);
        if (!prev[k]) kids[m].classList.add('fx-new');
        next[k] = 1;
      }
      prev = next;
    }).observe(box, { childList: true });
  }
  function watchListLast(box) {
    if (!box) return;
    var last = box.lastElementChild;
    new MutationObserver(function () {
      var l = box.lastElementChild;
      if (!l || l === last) return;
      last = l;
      l.classList.add('fx-new');
    }).observe(box, { childList: true });
  }
  watchListNew($('mpWorlds'));
  watchListNew($('mpPlayers'));
  watchListLast($('mpChat'));
  watchListLast($('mpChatLog'));

  /* ============ 5) AÇILIŞTA ANA MENÜYÜ DE OYNAT ============ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(replayMenu, 30); });
  } else {
    setTimeout(replayMenu, 30);
  }
})();