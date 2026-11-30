/* motion.js — menü giriş animasyonlarını her açılış/geçişte yeniden tetikler.
   (CSS animasyonları tanımlı; burada yalnızca "yeniden oynatma" zorlanır.)
   Böylece ESC ile ana menü her açıldığında ve ekranlar arası geçişte animasyon görünür. */
(function () {
  var menu = document.getElementById('menu');
  if (!menu) return;
  var SEL = '.menu-logo,.menu-worldtag,.menu-ship,.menu-btn';

  function restart(el) {
    if (!el) return;
    el.style.animation = 'none';
    void el.offsetWidth;          // reflow → animasyonu sıfırla
    el.style.animation = '';
  }

  function replay() {
    if (menu.classList.contains('hide')) return;
    var scr = menu.classList.contains('sub') ? document.getElementById('menuSub')
      : menu.classList.contains('shop') ? document.getElementById('menuShop')
      : document.getElementById('menuMain');
    if (!scr) return;
    scr.querySelectorAll(SEL).forEach(restart);
    // Alt ekran içeriğini de (yeniden) oynat
    var sb = document.getElementById('subBody');
    if (sb && menu.classList.contains('sub')) {
      for (var i = 0; i < sb.children.length; i++) restart(sb.children[i]);
    }
  }

  var last = menu.className;
  new MutationObserver(function () {
    if (menu.className !== last) { last = menu.className; replay(); }
  }).observe(menu, { attributes: true, attributeFilter: ['class'] });

  // Aynı alt ekrana tekrar giriş (class değişmese de) için tıklama yedeği
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('#menu .menu-btn')) setTimeout(replay, 0);
  }, true);
})();