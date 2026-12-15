# 3D Asset Kütüphanesi (GLB)

Bu proje, çalışma zamanında **hiçbir üçüncü taraf model sunucusuna ihtiyaç duymaz**.
Tüm modeller bu klasörden (kendi proje dosyalarından) yüklenir ve `GLTFLoader` ile
`asset-manager.js` üzerinden çözülür. Dokular GLB içine **gömülüdür**.

## Kaynak & Lisans

| Kit | Lisans | Kaynak |
| --- | --- | --- |
| Kenney **Pirate Kit** | **CC0 1.0** (ticari kullanım serbest) | https://kenney.nl/assets/pirate-kit |
| Kenney **Nature Kit** | **CC0 1.0** (ticari kullanım serbest) | https://kenney.nl/assets/nature-kit |
| Kenney **City Kit Industrial** | **CC0 1.0** | https://kenney.nl/assets/city-kit-industrial |
| Kenney **Modular Cave Kit** | **CC0 1.0** | https://kenney.nl/assets/modular-cave-kit |
| Kenney **Mini Shop** | **CC0 1.0** | https://kenney.nl/assets/mini-shop |
| Kenney **Survival Kit** | **CC0 1.0** | https://kenney.nl/assets/survival-kit |
| Kenney **Animated Characters** | **CC0 1.0** | https://kenney.nl/assets/animated-characters-protagonists |

Lisans metinleri: `_licenses/License-PirateKit.txt`, `_licenses/License-NatureKit.txt`.

## Gemiler
Filo **orijinal prosedürel modellerle** (`fleet-models.js`) çalışır. Dış GLB gemi entegrasyonu
(`ships_ext/`, `ship.ext.*`, Poly Pizza modelleri) kullanıcı isteğiyle **geri alındı ve kaldırıldı**.
`fleet-models.js` / `model-details.js` değiştirilmedi. `ships/ship-*.glb` (Kenney Pirate Kit)
bağımsız CC0 varlıklardır; filo tarafından kullanılmaz.

## Dizin yapısı

```
assets/
  manifests/assets.json      # model + rol + LOD + eksik beyanı (tek doğruluk kaynağı)
  models/
    ships/                   # 8 gemi (stilize) — pipeline hazır, otomatik değişim KAPALI
    ports/                   # iskele, kasa, varil, sandık, kule, bayrak, top
    vegetation/              # palmiye, ağaç, çam, çalı, çiçek, kaktüs, kütük, çim
    rocks/                   # kaya/taş kümeleri (sahil + kara)
    props/                   # saksı, heykel, tabela, çadır, kamp ateşi
    environment/             # kıyı bloğu, mağara kayası, zemin platformu, yama
    _licenses/               # CC0 lisans metinleri
```

## Manifest rolleri

`roles` bölümü oyunun kullandığı soyut rolleri (`veg.palm`, `rock.large`,
`port.barrel` …) somut model dosyalarına bağlar. Her rol `variants` (çeşitlilik)
ve `lods` (low/medium/high/ultra) taşır. Kenney'de ayrı LOD geometrisi **yoktur**;
bu yüzden `lods` tüm seviyelerde en yakın mevcut modele düşer (dokümante edilmiş
fallback kuralı).

## Eksik / henüz eklenmeyen varlıklar

`assets.json → missing` alanında açıkça beyan edilir:

- `ship.semireal.<0-22>` — 23 gemilik filo için gemi-başına yarı-gerçekçi GLB yok
  (prosedürel `fleet-models.js` fallback olarak korunuyor).
- `ship.lod.ultra` — ayrı LOD geometri sürümleri yok.
- `island.terrain.<biome>` — ada arazi/kıyı tabanı prosedürel motordan üretiliyor.
- `island.cave` — mağara içi modeli yok.
- `veg.lod.tiers` — bitki LOD sürümleri yok.

## Yeniden üretim

```bash
node tools/build-glb-assets.mjs     # kitlerden seçer, dokuları gömer, manifest yazar
node tools/validate-glb-assets.mjs  # 130 GLB yapısal doğrulama
```