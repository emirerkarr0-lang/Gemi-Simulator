# 3D Modeller (`assets/models`)

Bu klasörde artık yalnız iki şey var:

| Klasör | İçerik |
| --- | --- |
| `ships/` | `fleet-00 … fleet-22` → 23 filo gemisi GLB'si (kaynak: `tools/fleet-forge.js`, derleyici: `node tools/build-fleet-glb.mjs`) + 8 Kenney "Pirate Kit" gemi GLB'si |
| `_licenses/` | Kenney CC0 lisans metinleri (`assets.json → licenses` buraya başvurur) |

Gemi dışı **tüm** modeller (balık, eşya, maden/külçe, atölye, liman, ada/çevre, karakter…)
`public/assets/models/**` altındadır; manifestteki `astra.*` anahtarları oraya bakar.
Lisans metinlerinin kopyası `public/licenses/` altındadır.

- Model kataloğu / roller / LOD: `assets/manifests/assets.json` (tek doğruluk kaynağı)
- Kart fotoğrafları: `assets/photos/` — üretici: `node tools/generate-photos.mjs`
- Model inceleme: `node tools/glb-preview.mjs inspect <dosya.glb>` (veya `serve` ile tarayıcıda önizleme)
- Eski Kenney kit builder'ları (`tools/build-glb-assets*.mjs`) **kullanılmıyor**: manifesti sıfırlar, çalıştırmayın.
