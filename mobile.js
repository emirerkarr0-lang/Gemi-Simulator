/* mobile.js — dokunmatik cihazlarda joystick + aksiyon butonları.
   Gerçek klavye olayları (KeyboardEvent) üretir → oyunun mevcut tuş
   mantığını aynen kullanır. PC'de hiç görünmez. */
(function () {
  var coarse = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
  if (!coarse) return;                            // masaüstü: hiç ekleme (joystick yok)

  document.body.classList.add('touch-ui');

  /* ---- TÜM ARAYÜZÜ TEK PARÇA ÖLÇEKLE (gerçek "ekranı küçült") ----
     Tüm UI katmanlarını #uiScale içine alır; 3D canvas dışarıda (tam ekran) kalır.
     Böylece buton/yazı ayrı ayrı değil, GUI bütünüyle orantılı küçülür. */
  var uiRoot = document.createElement('div'); uiRoot.id = 'uiScale';
  document.body.appendChild(uiRoot);
  Array.prototype.slice.call(document.body.children).forEach(function (el) {
    if (el === uiRoot || el.id === 'touchUI' || el.id === 'rotateHint' || el.tagName === 'SCRIPT' || el.tagName === 'CANVAS') return;
    uiRoot.appendChild(el);
  });
  var REF_W = 1000, REF_H = 560;          // sanal tasarım alanı (ölçek referansı)
  function applyScale() {
    var k = Math.min(window.innerWidth / REF_W, window.innerHeight / REF_H);
    k = Math.max(0.40, Math.min(1, k));
    uiRoot.style.width = (window.innerWidth / k) + 'px';
    uiRoot.style.height = (window.innerHeight / k) + 'px';
    uiRoot.style.transform = 'scale(' + k + ')';
    document.documentElement.style.setProperty('--ui-scale', String(k));
  }
  applyScale();
  addEventListener('resize', applyScale);
  addEventListener('orientationchange', function () { setTimeout(applyScale, 150); });
  // Sonradan body'ye eklenen katmanları da (köpekbalığı overlay, para pop...) sarmalayıcıya taşı
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      if (!m.addedNodes) return;
      Array.prototype.forEach.call(m.addedNodes, function (n) {
        if (n.nodeType !== 1) return;
        if (n === uiRoot || n.id === 'touchUI' || n.id === 'rotateHint' || n.tagName === 'CANVAS' || n.tagName === 'SCRIPT') return;
        uiRoot.appendChild(n);
      });
    });
  }).observe(document.body, { childList: true });

  function key(code) {
    if (code === 'Escape') return { code: 'Escape', key: 'Escape' };
    if (code === 'ShiftLeft') return { code: 'ShiftLeft', key: 'Shift' };
    if (code.indexOf('Key') === 0) return { code: code, key: code.slice(3).toLowerCase() };
    return { code: code, key: code };
  }
  function fire(type, code) {
    var k = key(code);
    try { window.dispatchEvent(new KeyboardEvent(type, { code: k.code, key: k.key, bubbles: true })); } catch (_) {}
  }

  var wrap = document.createElement('div');
  wrap.id = 'touchUI';
  wrap.innerHTML =
    '<div id="mobHud">' +
      '<span class="mh">💰<b id="mhMoney">—</b></span>' +
      '<span class="mh">🛡<b id="mhHull">—</b></span>' +
      '<span class="mh">⚡<b id="mhSpeed">—</b><small>kn</small></span>' +
      '<span class="mh">📦<b id="mhCargo">—</b></span>' +
      '<span class="mh">🕒<b id="mhTime">—</b></span>' +
      '<span class="mh">⭐<b id="mhLvl">—</b></span>' +
      '<span class="mh">🧭<b id="mhHdg">—</b></span>' +
    '</div>' +
    '<button id="fsBtn" type="button" title="Tam ekran">⛶</button>' +
    '<div id="joyBase"><div id="joyKnob"></div></div>' +
    '<div id="touchBtns">' +
      '<button type="button" data-k="KeyF">Olta</button>' +
      '<button type="button" data-k="KeyK" data-need="map">Harita</button>' +
      '<button type="button" data-k="ShiftLeft" data-need="turbo">Turbo</button>' +
      '<button type="button" data-k="KeyV" data-need="sonar">Sonar</button>' +
      '<button type="button" data-k="KeyG" data-need="map">Seyir</button>' +
      '<button type="button" data-k="KeyH">Korna</button>' +
      '<button type="button" data-k="KeyE">Yanaş</button>' +
      '<button type="button" data-k="KeyM">Ses</button>' +
      '<button type="button" class="menu" data-k="Escape">Menü</button>' +
    '</div>';
  document.body.appendChild(wrap);

  // Tam ekran + (destekleniyorsa) yatay yön kilidi
  var fsBtn = document.getElementById('fsBtn');
  if (fsBtn) fsBtn.addEventListener('click', function (e) {
    e.preventDefault(); e.stopPropagation();
    try {
      if (!document.fullscreenElement) {
        var pr = document.documentElement.requestFullscreen ? document.documentElement.requestFullscreen() : null;
        if (pr && pr.then) pr.then(function () {
          try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); } catch (_) {}
        }).catch(function () {});
      } else if (document.exitFullscreen) document.exitFullscreen();
    } catch (_) {}
  });

  // Dikey mod: siyah ekran + "telefonu yataya çevir" animasyonu
  var rot = document.createElement('div'); rot.id = 'rotateHint';
  rot.innerHTML = '<div class="phone"></div><div class="rt">Telefonu yataya çevir</div><div class="rs">Yatay modda oynamak için döndür</div>';
  document.body.appendChild(rot);

  // Yalnızca SATIN ALINAN tuşlar görünsün (Harita / Turbo / Sonar)
  function refreshButtons() {
    var f = (typeof window.__mobileFlags === 'function') ? window.__mobileFlags() : {};
    wrap.querySelectorAll('#touchBtns button[data-need]').forEach(function (b) {
      b.style.display = f[b.getAttribute('data-need')] ? '' : 'none';
    });
  }
  refreshButtons();
  setInterval(refreshButtons, 800);

  // Kompakt mobil durum şeridi: para / gövde / hız (ağır HUD gizli)
  var mhM = document.getElementById('mhMoney'), mhH = document.getElementById('mhHull'), mhS = document.getElementById('mhSpeed'), mhC = document.getElementById('mhCargo'), mhT = document.getElementById('mhTime'), mhL = document.getElementById('mhLvl'), mhHd = document.getElementById('mhHdg');
  function syncMobHud() {
    var g = function (id) { var e = document.getElementById(id); return e ? e.textContent.trim() : '—'; };
    if (mhM) mhM.textContent = g('moneyHud');
    if (mhH) mhH.textContent = g('hullTxt');
    if (mhS) mhS.textContent = g('speedTxt');
    if (mhC) mhC.textContent = g('cargoTxt');
    if (mhT) mhT.textContent = g('todText');
    if (mhL) mhL.textContent = g('levelTxt').replace(/^Lv\s*/i, '');
    if (mhHd) mhHd.textContent = g('hdgTxt');
  }
  syncMobHud(); setInterval(syncMobHud, 300);

  // Mobilde bir kez otomatik grafik optimizasyonu (FPS/batarya)
  setTimeout(function () { try { if (window.__mobileOptimize) window.__mobileOptimize(); } catch (_) {} }, 2600);

  /* ---- Aksiyon butonları: basılı tut = tuş basılı ---- */
  wrap.querySelectorAll('#touchBtns button').forEach(function (b) {
    var code = b.getAttribute('data-k');
    var holdTimer = null, held = false;
    var down = function (e) { e.preventDefault(); e.stopPropagation(); if (held) return; held = true;
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {}
      fire('keydown', code);
      // tek seferlik aksiyonlar için kısa süre sonra bırak
      if (code !== 'ShiftLeft') holdTimer = setTimeout(function () { if (held) { held = false; fire('keyup', code); } }, 80);
    };
    var up = function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } if (!held) return; held = false; if (holdTimer) clearTimeout(holdTimer); fire('keyup', code); };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
  });

  /* ---- Joystick: dikey = gaz, yatay = dümen ---- */
  var base = wrap.querySelector('#joyBase'), knob = wrap.querySelector('#joyKnob');
  var active = null, held = {};
  function setKey(code, on) {
    if (on && !held[code]) { held[code] = true; fire('keydown', code); }
    else if (!on && held[code]) { held[code] = false; fire('keyup', code); }
  }
  function releaseAll() { Object.keys(held).forEach(function (c) { setKey(c, false); }); knob.style.transform = 'translate(0,0)'; }
  function move(cx, cy) {
    var r = base.getBoundingClientRect();
    var dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
    var max = r.width / 2 - 22, len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    var t = max * 0.32;
    setKey('KeyW', dy < -t); setKey('KeyS', dy > t);
    setKey('KeyA', dx < -t); setKey('KeyD', dx > t);
  }
  base.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); active = e.pointerId; try { base.setPointerCapture(active); } catch (_) {} move(e.clientX, e.clientY); });
  base.addEventListener('pointermove', function (e) { if (active === null) return; e.preventDefault(); move(e.clientX, e.clientY); });
  var end = function (e) { if (e) { e.preventDefault(); } if (active === null) return; active = null; releaseAll(); };
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
  base.addEventListener('pointerleave', function (e) { if (active !== null) end(e); });
  addEventListener('blur', releaseAll);
})();