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
