# Açık Deniz — Gemi Simulator

Three.js 0.160.0 ile tarayıcıda çalışan prosedürel gemi oyunu.

## Çalıştırma

Bu klasörü VS Code Live Server veya başka bir statik HTTP sunucusuyla açın. ES modülleri nedeniyle `index.html` dosyasını `file://` üzerinden açmayın. Three.js ve Tailwind CDN üzerinden yüklendiği için internet bağlantısı gerekir.

## Model sistemi

- `script.js`: altı gemi, adalar, limanlar, canlılar ve ekipmanların temel geometrileri ile oyun mantığı.
- `model-details.js`: önbellekli ahşap/yelken dokuları, gemi korkulukları ve denizcilik detayları, palmiye yaprakları, martı kanatları, menteşeli sandıklar ve oltalar.
- Yeni gemi detayları aynı malzemeye göre birleştirilir. Radar, yelken ve sandık kapağı gibi hareketli parçalar ayrı tutulur.
- Dokular Canvas ile yerel üretilir; ek model/doku indirmesi veya yeni çalışma zamanı kütüphanesi yoktur.

## Kontrol

Node.js kuruluysa proje kökünde `node --check script.js` ve `node --check model-details.js` komutları sözdizimini kontrol eder. Görsel kontrol için oyunu HTTP üzerinden açıp gemi/ekipman mağazasındaki önizlemeleri, boya değişimini ve sandık açılmasını inceleyin.

## Grafik ayarları & performans

Menü → **Ayarlar** bölümündeki ayarlar `localStorage`'a (`acikdeniz_settings_v1`) kaydedilir ve seçim anında uygulanır:

- **Grafik Kalitesi** (Düşük/Orta/Yüksek): gölgeler (yalnızca yüksek), yağmur parçacık üst sınırı, balık sürüsü, martı ve yunus sayısı, dümen izi/köpük parçacık oranı, gemi süs detayları, deniz örgüsü yoğunluğu ve görüş mesafesi tavanını birlikte ayarlar.
- **Çözünürlük Ölçeği** (%50–%125): `renderer.setPixelRatio` üzerinden çizim çözünürlüğünü ölçekler (en büyük GPU kazancı).
- **Kenar Yumuşatma (AA)**: antialias yalnızca WebGL bağlamı kurulurken verilebildiği için renderer yeniden kurulur; tuval olayları yeni tuvale yeniden bağlanır, eski bağlam `forceContextLoss()` ile bırakılır.
- **Deniz Detayı**: su shader'ındaki `uDetail` üniformu (dalga/dalgalanma detay katmanı) açık/kapalı.
- **Görüş Mesafesi**: `RENDER_DIST` + sis yoğunluğu (ada ve hazine görünürlüğü bu değere bağlı).
- **FPS Sayacı**: HUD'un alt-orta kısmında küçük bir rozet açar (menü açıkken de görünür → ayarın etkisi anında izlenir).

Kare başına CPU maliyeti düşük tutulur: HUD/pusula/minimap 10 Hz güncellenir, saat yalnız dakika değişince yazılır, boş parçacık sistemleri döngüyü atlar, uzak adalar frustum + mesafe ile gizlenir.
