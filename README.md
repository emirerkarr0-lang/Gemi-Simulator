# Açık Deniz — Gemi Simulator

Three.js 0.160.0 ile tarayıcıda çalışan prosedürel gemi oyunu.

## Çalıştırma

Bu klasörü VS Code Live Server veya başka bir statik HTTP sunucusuyla açın. ES modülleri nedeniyle `index.html` dosyasını `file://` üzerinden açmayın. Three.js ve Tailwind CDN üzerinden yüklendiği için internet bağlantısı gerekir.

## PC Sürümü İndirme Ekranı — Tema Kuralı (ÖNEMLİ, AI'lar için)

> **UYARI:** PC sürümü indirme ekranı (`#pcDownload` / `pcdl.css`) **MUTLAKA ana menüyle aynı sarı-kahverengi (altın / bronz / koyu kahve) temada** olmalıdır.
> **ASLA mavi tema, mavi arka plan, mavi buton veya lacivert kart kullanmayın.** Bu ekran oyunun ana menü temasının (koyu kahve zemin `#1a1006`–`#5c3d17`, altın çerçeve `#e7cc99` / `#bd9155`, krem-altın yazı) bir parçasıdır.
> Yeni bir AI bu dosyaya dokunacaksa önce `menu.css` içindeki `--mm-*` / altın-kahve paletini ve `pcdl.css`'i incelemeli, temayı bozmamalıdır.
> **Linux logosu** internetten çekilir (`https://upload.wikimedia.org/wikipedia/commons/3/35/Tux.svg`, yedek: devicon CDN) — gömülü SVG değildir. Windows logosu da altın gradyanla tema rengindedir.

## Web ↔ PC Kayıt Taşıma (Dışa / İçe Aktar)

Tarayıcı (`http://...`) ile PC/Electron (`file://...`) sürümü farklı `localStorage` alanları kullanır. Kayıtları taşımak için **Ayarlar → Kayıtları Dışa Aktar (.json)** ve PC tarafında **Ayarlar → Kayıtları İçe Aktar** kullanılır:

- Dışa aktarılan dosya tüm `acikdeniz_*` kayıtlarını taşır: dünyalar (`acikdeniz_worlds_v1`), dünya kayıtları (`acikdeniz_world_save_*`), dünya bazlı prestij profili (`acikdeniz_profile_v2` → `worlds` haritası), GamePass, ayarlar, MP yapılandırması.
- İçe aktarma mevcut `acikdeniz_*` kayıtlarının yerine yedekteki kayıtları koyar ve oyunu yeniden başlatır.
- Her dünyanın prestij seviyesi/puanı artık **dünyaya özeldir** (`profile.worlds[worldId]`) ve yedekle birlikte taşınır.

## Sürüm (Version)

Sürüm numarası **`X.XX.XX`** biçimindedir ve ana menünün **sol alt köşesinde** gösterilir (`#menuVersion`). Değerin **tek kaynağı** `script.js` içindeki `const GAME_VERSION` sabitidir; init sırasında `#menuVersion` metni buradan yazılır (`index.html`'deki değer yalnızca JS yüklenmeden önceki ilk kare içindir).

| Basamak | Adı | Ne zaman artar | Örnek |
| --- | --- | --- | --- |
| **1. hane** (`X`) | Ana sürüm | Oyunu **kökten/tamamen değiştiren** bir güncelleme olduğunda | `1.47.03` → `2.00.00` |
| **2–3. hane** (`XX`) | Özellik sürümü | Oyuna **yeni özellik** eklendiğinde — yeni gemi, eşya, görev, liman, mekanik… | `1.00.00` → `1.01.00` |
| **4–5. hane** (`XX`) | Yama sürümü | **Küçük düzeltmeler**, bug fix ve iyileştirmeler | `1.01.00` → `1.01.01` |

**Nasıl artırılır:** Sadece `script.js` içindeki `const GAME_VERSION = '1.36.00';` satırını güncelle ve aşağıdaki günlüğe bir satır ekle.

- **Yeni özellik** eklediğinde → 2–3. haneyi bir artır, 4–5. haneyi `00` yap.
- **Sadece yama/bug fix** yaptığında → 4–5. haneyi bir artır.
- Bir hanede **99**'u geçersen → bir üst haneyi 1 artırıp alt haneleri `00` yap.

**Başlangıç değeri bu oyunun geçmişine göre belirlendi:** README'deki içerik sürüm izi en yüksek **v36**'ya ulaştığı (ve git geçmişinde de onlarca güncelleme olduğu) için oyun **`1.36.00`**'dan başlatıldı — 1. hane hâlâ aynı türü (gemi simülatörü) gösterir, 2–3. hane birikimli **36** özellik sürümünü taşır.

### Sürüm günlüğü

- **1.58.00** — **AMD FidelityFX Super Resolution 1 (FSR 1) görüntü yükseltme** eklendi (Ayarlar → Grafik → ⚡ Performans → **"Görüntü Yükseltme (FSR)"** anahtarı, varsayılan **KAPALI**) · Yeni modül `fsr-upscale.js` (Three.js r160 + WebGL 1/2 uyumlu, GLSL ES 1.00): AMD'nin MIT lisanslı `ffx_fsr1.h` (v1.20210629) kaynağından birebir uyarlanan **EASU** (12-tap kenar-uyarlamalı yükseltme; resmi `textureGather` yolu WebGL1 için 12 doğrudan `texture2D` örneğiyle eşdeğer uygulanır) ve **RCAS** (5-tap kontrast-uyarlamalı keskinleştirme; `FSR_RCAS_DENOISE` kapalı, ara hedef RGBA8 yalnız RCAS açıkken ayrılır) · **Upscaling Modu:** FSR Quality (%77) / FSR Balanced (%67) / FSR Performance (%59) / FSR Ultra Performance (%50) / Custom (**Render Scale %50–%100** slider) · **Keskinlik (RCAS) %0–%100** slider · Mimari: EffectComposer zincirinin SONUNA `FsrEasuRcasPass` eklendi (`RenderPass → … → OutputPass(ACES+sRGB) → FSR`), iç zincir `composer.setPixelRatio(rendererPR × fsrScale)` ile düşük çözünürlükte çizilir, tuval/çıktı çözünürlüğü ve DOM tabanlı HUD/menüler **native** kalır · FSR **kapalıyken pass render edilmez**, ara hedef oluşturulmaz, görüntü ve performans birebir eski davranıştır · **Ultra Performans** profilinde FSR açıksa zincir minimal composer'dan (RenderPass + OutputPass + FSR) geçer · Nokta parçacık ölçeği (`ptScale`, `onFov`) iç çözünürlüğe göre düzeltildi · Performans paneline "Yükseltme (FSR)" satırı (iç → çıktı çözünürlük) · `SETTINGS.fsr / fsrMode / fsrScale / fsrSharpness` localStorage'da saklanır (bozuk kayıtlar `_fsrSanitizeSettings` ile güvenli aralığa çekilir) · Tanılama: `window.__fsrDiag()`
- **1.57.00** — **Frame Gen (Kare Üretimi) özelliği TAMAMEN KALDIRILDI.** Harmanlama (1.54) ghosting, ileri tahmin (1.55) titreme, interpolasyon (1.56) gecikme + yeterince akıcı olmama sorunları yüzünden özellik oyundan çıkarıldı: `FrameGen` motoru, `SETTINGS.frameGen`, profil anahtarları (`frameGen`), Ayarlar → Performans satırı + açıklama notu, `#frameGenCanvas` katmanı, FPS sayacındaki `FG xN` göstergesi ve `animate()` içindeki `fgOn/fgSkip` sarmalayıcısı **silindi**. Render döngüsü 1.54 öncesi hâline döndü (her karede doğrudan render). **Bir daha eklenmemeli** — GPU tasarrufu için Dynamic Resolution / kalite profilleri / Ultra Performans kullanılır
- **1.56.00** — Frame Gen: tahmin kaldırıldı → titreme bitti (bkz. 1.57.00 — özellik kaldırıldı). 1.55'teki ileri tahmin (ölçülen açısal hızla extrapolasyon) kamera hızı her aralıkta değiştiği için (dalga sallaması, fare yumuşatması, ivmelenme) her çizim karesinde geri sıçrama yapıyordu. Yeni yöntem **bilinen iki çizilmiş kare arasında TAM İNTERPOLASYON**: her çizim karesinde kamera pozu (quaternion + konum + fov/aspect/near) saklanır (`_qOld/_qNew`, `_pOld/_pNew`), ara karede `D = qNew·qOld⁻¹` eksen-açıya çevrilip `f` oranında ara kamera kurulur (`_shift`), eski karede ekran merkezindeki çok uzak referans noktanın izdüşümü kadar (`p.x·0.5, −p.y·0.5`) eski kare kaydırılıp basılır. **Tahmin yok → overshoot/geri sıçrama yok; harmanlama yok → ghosting yok.** Oran artık kare sayısı değil **zaman tabanlı** (`f = (now − tOld − T)/T`, 0..1 arası clamp) → değişken kare sürelerinde bile hız dalgalanması olmaz; kamera duruyorsa (açı < 0.0008 rad) veya sıçrama varsa (≥ 0.42 rad / menü / liman / mini oyun) interpolasyon ve gecikme uygulanmaz, en güncel kare basılır. Çift tampon (`_a` eski, `_b` yeni) + `present()` her karede çağrılır; bedeli 1 çizim aralığı gecikme (x2'de ~33 ms). Kenar payı sabit %1.5, büyük kaymada arka kopya kenarları doldurur. Ayarlar → Grafik → Performans'a açıklama notu eklendi
- **1.55.00** — **Frame Gen yeniden yazıldı (ghosting giderildi)**: artık kareler **harmanlanmıyor**; ara kareler **hareket telafili kaydırma** ile üretiliyor. Son çizilen kameranın açısal hızı ölçülür (`q·q0⁻¹` → eksen/açı), ara kare oranı `k/N` ile çok uzak bir referans noktası tahmini kameraya izdüşürülür (`FrameGen._shift`) ve son kare o kadar piksel kaydırılıp basılır (`_present`, sabit %2.5 kenar payı → zoom nefes alması yok, kaydırma ±%2.5 ile sınırlı). Kamera duruyorsa veya sıçrama varsa (≥0.42 rad / teleport) kaydırma yapılmaz · **Çarpan seçimi:** Ayarlar → Grafik → ⚡ Performans → **"Kare Üretimi (Frame Gen)" = Kapalı / x2 / x4 / x6 / x8** (3D sahne her N karede 1 kez çizilir; x8'de ~7.5 çizim/sn). Profiller: Performans / Dahili GPU / Ultra Performans = **x2**, diğerleri kapalı. Eski `true` kaydı otomatik x2 sayılır
- **1.54.00** *(1.57.00'de tamamen kaldırıldı)* — **Kare Üretimi / Frame Generation** (web + PC): Ayarlar → Grafik → ⚡ Performans → **"Kare Üretimi (Frame Gen)"** · Açıkken 3D sahne yalnız **her 2. karede** çizilir, aradaki kareler önceki+yeni karenin düşük çözünürlüklü harmanıyla (`#frameGenCanvas`, 2D tuval) basılır → GPU yükü ~yarıya iner, simülasyon/oyun mantığı 60 Hz akmaya devam eder (`FrameGen`: `capture()` / `composite()`; `renderer.domElement` opacity 0'a alınır) · **Performans** ve **Dahili GPU** profillerinde varsayılan AÇIK, **Ultra Performans**'ta AÇIK (720 px harman tamponu), diğer profillerde KAPALI · **PC/Electron optimizasyonları** (`electron/main.js`): `ignore-gpu-blocklist`, `enable-gpu-rasterization`, `enable-zero-copy`, `enable-accelerated-2d-canvas`, `disable-renderer-backgrounding`, `backgroundThrottling:false`, `ready-to-show` ile daha hızlı açılış · Ultra Performans'ta gölge haritası **3 karede bir** tazelenir · PC indirme ekranının **altına** "Web'den PC'ye kayıt taşıma" adımları eklendi (`.pcdl-steps`) · **Telefon/tabletlerde PC indirme ekranı ve "PC Sürümünü İndir" butonu tamamen gizlenir** (`html.is-mobile` + `IS_MOBILE`)
- **1.53.00** — **MP'de ortak prestij**: para şartı tüm kaptanların bu dönem kazancının **toplamına** göre sayılır, prestij seviyesi/puanı ve tüm ödülleri/avantajları **herkeste aynıdır**; gemi/yükseltme/işçi/atölye/kariyer/seviye şartları **toplam değil herkesin kendi ilerlemesi** için ayrı ayrı aranır (sunucu oyuncu özetlerini toplar, şartlar **minimuma** göre değerlendirilir) · Toplu prestij **oylama** ile: tüm kaptanlara onay penceresi gider, biri reddederse iptal, herkes kabul ederse herkeste aynı anda uygulanır (mesajlar: `prestigeAsk` / `prestigeVote` / `prestigeGo`, `server.js` yeniden deploy edilmeli) · Prestij artık **dünyaya özel** kaydedilir (`acikdeniz_profile_v2` → `worlds[worldId]`; her dünyanın kendi seviyesi/puanı/varlığı) · **Web ↔ PC kayıt taşıma**: Ayarlar → 📤 Kayıtları Dışa Aktar (.json) / 📥 Kayıtları İçe Aktar
- **1.52.00** — **Yeni GLB filo modelleri** (23 gemi): `assets/models/ships/fleet-00..22-*.glb`, manifestte `fleet.ship.XX` modelleri + `ship.model.<id>` rolleri (`meta: { ext, unit }` = oyun ölçeği, pruva +Z, pivot su hattı) · Ayarlar → Grafik → 🧊 3D Modeller → **"Eski Gemi Modellerini Kullan"** anahtarı (varsayılan **KAPALI**): kapalıyken **oyuncu gemisi, işçi kaptan gemileri, çok oyunculu gemiler, 3D önizleme, satın alma cutscene'i ve gemi seçim kart görselleri** yeni GLB modellerini kullanır; açıkken eski prosedürel Three.js modelleri ve eski PNG kart görselleri geri gelir · Merkezi model seçimi `ShipModels` + `getShipModel(id)` / `cloneShipModel(id)` (eski modeller silinmez, GLB katmanı yalnız prosedürel statik meshleri gizler → yükseltme parçaları/ışıklar/fallback korunur) · Model yüklemesi talep üzerine + AssetManager önbelleği; eski moda geçilince GLB gemi şablonları `dispose` edilir · Ayar localStorage'da saklanır ve anında uygulanır (sayfa yenileme yok) · Multiplayer'da tercih yalnız yereldir (`MP.refreshPeerShips`, ağ protokolü değişmez)
- **1.51.02** — Arayüz yumuşatıldı (tüm GUI köşelerine yuvarlaklık: 1/2/3px → 9/12/16px + çipler/çubuklar pill) · **Nitro Turbo** artık Turbo hızının **1.5×**'i (2× yerine) · Gemi yatışı **±70°** ile sınırlandı (yüksek hızda 360° atma düzeltildi) · **Borsa Radyosu ekranı ve HUD radyo paneli kaldırıldı** (liman borsası korunur) · **Sinematik kamera (CINE yönetmeni) ve ayarları kaldırıldı** (ESC'de sade orbit) · ESC menüsü başlıklarına **mm-emblem** logosu eklendi, başlıklar altın gradyanla yenilendi · `#fishPanel` artık yalnız X işaretine/hazineye/balık sürüsüne yakınken (veya olta sudayken) görünür · Yeni GamePass: **Hazine Sıfırlama** (hız göstergesinin üstünde düğme; her basışta 2000 ₺ ile tüm hazineler sıfırlanır) · Külçe işçileri hızlandı: **Çırak Külçeci 20 sn**, **Usta Külçeci 10 sn** · **Multiplayer hazine senkronu düzeltildi**: hazineler (tohum + tur no) ile deterministik üretilir, sıfırlamada tüm istemciler aynı düzeni alır (`tgen` + `treasureReset` mesajı) · **Dünya sınırı (5 dünya) kaldırıldı**; localStorage dolmasın diye dünya kayıtları bütçeyle (~2.6 MB) otomatik budanır · **generate-photos** aracı doğrulama + `__fleet` sürümü + eski PNG temizliği kazandı (eksik 4 yükseltme fotoğrafı üretildi) · **Tam ekran yükleme ekranı**: sarı-kahverengi ana menü teması + 90° adımlarla dönen mm-emblem; tüm 3D modeller, detaylar, kart fotoğrafları ve yazı tipleri yüklenene kadar bekler
- **1.51.01** — GamePass satın alma sandbox'ta düzeltildi: sandbox kasası (∞ para) artık bakiye olarak kullanılıyor; “yetersiz bakiye” hatası giderildi (gerçek kasa `moneyBS` etkilenmez, sahiplik yine kalıcı)
- **1.51.00** — Sandbox menüsüne **Prestij** bölümü eklendi: güncel Prestij seviyesi (0/10), “⬆ Prestij +1” ve “🔓 Tüm Kilitleri Aç” (Prestij 5) butonları (`Prestige.addLevel`: seviyeyi kalıcı artırır, yeni seviyeye kadar **tüm gemi/yükseltme/işçi/atölye kilitlerini açar**; puanlara dokunmaz, dünya/prestij sıfırlaması seviyeyi silmez)
- **1.50.00** — **GamePass sistemi** eklendi (ESC Menüsü → Mağaza → 🎫 **GamePass**): 10 özel GamePass ₺ ile satın alınır (10.000–60.000 ₺, min. **Prestij 2**), onay penceresi + anında aktivasyon + kalıcı kayıt (`acikdeniz_gamepass_v1`, prestij sıfırlamasından bağımsız) · **Hazine Roll Atlaması** (hazine açılışını atlar, ödüller aynı) · **Para Çarpanı** (tüm gelirlere ×1.3, prestij çarpanıyla tek kez birleşir) · **Fırtına Koruması** (yelkenli fırtına hasarı kapalı, diğer hasarlar aynı) · **Akıllı Otopilot** (hedefte gazı kesip durur) · **Nitro Turbo** (Turbo hızı ×2 + mavi ekran efekti, süre/bekleme aynı) · **Kargo Süresi +2 Saat** (kabul anında tek kez) · **Gemi İşçileri Balık Tutma** (çalışan işçi varken 60 sn'de 1 balık, çevrimdışı kazanç yok) · **Hava Durumu Süresi %50 Azaltma** (yalnız fırtına/sis/yağmur) · **Sisli Havada %50 Fazla Görüş** (yalnız sisli havada) · **Kaptan Uyarı Mesajı** (çok oyunculuda kaptan listesinden seçilen alıcıya özel uyarı; sunucu doğrulaması + hız limiti; mevcut tüm-kaptan duyurusu korunur) · Prestij sıfırlaması GamePass kaydını silmez, avantajlar prestij sonrası otomatik aktif kalır
- **1.49.00** — **Prestij sistemi** eklendi (Kaptanlık → 🏆 Prestij sekmesi): Prestij seviyesi/puanı/kalıcı para çarpanı (×1.0 → ×1.2 ×1.3 ×1.4 ×1.5 ×1.6 … en fazla ×1.85), dinamik gereksinim çubukları, ödül listesi ve 4 aşamalı prestij animasyonu (sıfırlama listesi → seviye yükseltme → ödüller → tamamlandı) · **Yeni kayıt dönemi (saveVersion 2)**: eski ilerleme kayıtları yedeklenip bir kez sıfırlanır, ayarlar korunur, eski oyunculara tek seferlik "YENİ DÖNEM BAŞLADI!" bildirimi gösterilir · Gemi / yükseltme / işçi / atölye içerikleri Prestij seviyesine göre kilitlenir (kilitli içerik görünür, satın alınamaz) · Prestij çarpanı tüm para kazançlarına (balıkçılık, borsa, kargo, işçi, görev, sözleşme, turnuva, kariyer) tek noktadan uygulanır
- **1.48.00** — Gemi Hazinesi önizleme/ikonu artık Kraliyet İncisi yerine ortanca bir gemi gösteriyor (hata düzeltildi) · Gemi/Olta/Kürek hazinelerinde **fiyat arttıkça nadirlik**: en pahalı öğe ≈ %0.1 (Kraliyet İncisi dahil), rastgele değil ağırlıklı olasılık
- **1.47.00** — Mitik hazinede cevher görselleri kaldırıldı (reel ve liste artık yalnız KÜLÇE) · Mitik'e %5 Olta Hazinesi (mitik-yeşil) + %5 Kürek Hazinesi (mitik-kırmızı) eklendi · Gemi Hazinesi envanterde gemi fotoğrafı/3D modeliyle ayrı gösteriliyor (mitikten ayrıldı)
- **1.46.00** — Gemi Hazinesi artık normal hazine altyapısını kullanıyor (aynı sandık modeli, aynı açılış reel/GUI, aynı Envanter kartı ve "Aç" akışı) · Özel roll animasyonu ve ayrı model kaldırıldı · İçinden yalnızca gemi çıkar
- **1.45.00** — Çok oyunculu menüsü sekmeli oldu (üst sekmeler) · Bağlan / Kaptanlar / Yönetim ayrıldı · Kaptanlar sekmesine uyarı mesajı eklendi (2000 ₺, ekran üstünde 10 sn) · Kick/ban Yönetim sekmesine taşındı
- **1.44.00** — Külçe fiyatı değişti (6 katı → 3 katı) · Fren Sistemi yükseltmesi eklendi · Motorlu gemide S önce gazı keser, bırakıp tekrar S geri gider · Sandbox hazineleri artık kazılıp açılabiliyor · MP para ekranı eklendi (üstte gönderen, altta miktar)
- **1.43.00** — Gemi hazinesi roll animasyonu eklendi · Gemi hazinesi modeli değişti (mitik sandık + RGB döngü) · Mitik hazine 3 çevirme oldu · Efsanevi hazine külçe şansı %5 oldu · Günlük sözleşmeler ve acil işler kaldırıldı · Kargo ilanı 5 oldu · Deniz feneri gerçek ışık yayıyor (değişti) · Yüksek/Ultra öğle parlaması azaltıldı · Sürüm notları sadeleştirildi
- **1.42.00** — Gemi hazinesi eklendi · Sürüm notları menüsü eklendi · Ayarlar 3D Modeller kategorisi eklendi · Hazine olası ödül listesi eklendi · Hazine sonuç fotoğrafları değişti · Külçe işçi süreleri değişti · Adalarda 3D model arttı · WebGL bug düzeltildi
- **1.41.01** — Dinamik çözünürlük değişti (profillerden çıktı) · Turbo durdurma eklendi · Gemi detayları bug düzeltildi
- **1.41.00** — Gemi GLB geri alındı (değişti) · Gemiler prosedürel modele döndü · Çevre/liman/NPC GLB korundu
- **1.40.01** — Gemi görünmeme bug düzeltildi · Mağaza kart fotoğrafları düzeltildi
- **1.40.00** — Gemiler harici GLB oldu (değişti) · Lisans atıfları eklendi
- **1.39.00** — Gemiler GLB gövdeye geçti (deneme) · Prosedürel animasyon korundu
- **1.38.00** — 60 yeni GLB model eklendi · Animasyonlu NPC eklendi · GLB kategori ayarları eklendi
- **1.37.00** — GLB çevre yerleşimi değişti (zemine oturma)
- **1.36.00** — Sürüm sistemi eklendi

## Model sistemi

- `script.js`: oyun mantığı, adalar, limanlar, canlılar, eşyalar, 3D önizleme ve kart fotoğrafı sistemi. Gemi inşacıları artık burada değil; `const builders = SHIP_BUILDERS` ile `fleet-models.js`'e bağlanır (gemi **indeksleri değişmez**).
- `fleet-models.js`: **PROJECT FLEET REBORN** — 23 geminin TAMAMI için bağımsız modeller. Parametrik gövde motoru (`shipHull`: baş/kıç profili, sheer, flare/tumblehome, chine, raked stem, sugar-scoop kıç, UV'li güverte) + detay kütüphanesi (korkuluk, lümbuz, baca, direk, vinç, top kulesi, filika, konteyner, havuz, helipad). Her gemi kendi gövdesi, pruva/kıç biçimi, üst yapısı ve malzemeleriyle inşa edilir; `variantShip` tamamen kaldırıldı.
- `model-details.js`: önbellekli PBR doku motoru (ahşap, tahta, metal, karbon, halat, kanvas...), oltalar, menteşeli sandıklar ve `improveShip` (yalnızca yelken dokusunu atar — artık **tüm gemilere aynı korkuluğu eklemez**, detaylar geminin kendisinde üretilir).
- **Doku sistemi**: `surfaceTexture(kind)` ahşap/yelken/pruva dokularını, `detailTexture(kind)` + `withTexture(mat, kind, x, y)` ise 12 prosedürel doku türünü (`grain, plank, plaster, roof, stone, rock, metal, bark, leather, carbon, paper, scale, rope`) üretip malzemelere uygular. Doku türleri ada zeminleri, palmiye/çam gövdeleri, kayalar, liman duvar/çatı/kaplamaları, metal parçalar, kordeler, balıklar, kristaller ve gövde/yükseltme panellerinde kullanılır.
- Dokular Canvas ile yerel üretilir; tür başına bir kez oluşturulup önbelleğe alınır. Ek model/doku indirmesi veya yeni çalışma zamanı kütüphanesi yoktur.
- Gemi kart görselleri `node tools/regen-ship-photos.mjs` ile yeniden üretilir (yalnız `ship*` PNG'leri + `manifest.json`). Manifest'teki `__fleet` sürüm mührü, yeni modelle üretilmemiş eski gemi görsellerinin gösterilmesini engeller; eşleşmezse kart çalışma anında yeni modelden render edilir.
- Gemi detayları `mergeStatics` ile malzemeye göre tek mesh'e indirilir; ardından `mergeModelStatics` gövdedeki kalan statikleri birleştirir. **Hareketli parçalar** (radar, pervane, çark, ağ tamburu, yelken, bayrak) ve `Denizcilik detayları` grubu (kalite anahtarı) ayrı tutulur.
- Adadaki statik parçalar `mergeIslandStatics` ile tek mesh'e indirilir; düz renkli malzemeler vertex rengine çevrilir. **Dikkat:** dokulu *ve* `vertexColors` kullanan malzemelerde (ör. grain dokulu ada arazi) `color` attribute'u korunur — silinirse three.js `vColor`'u (0,0,0) okur ve yüzey tümüyle siyah görünür.

### İki gemi model sistemi (v1.52) — GLB filo ↔ prosedürel filo

- **Yeni GLB filosu**: `assets/models/ships/fleet-00-galleon.glb` … `fleet-22-royal-pearl.glb` (23 dosya, numaralar gemi indeksleriyle **birebir** eşleşir). Manifestte her gemi için `fleet.ship.XX` modeli ve `ship.model.<id>` rolü vardır; rolün `meta.unit` alanı modelin **oyun ölçeğinde** (1 birim = 1 m, pruva +Z, pivot su hattı merkezli) export edildiğini bildirir → `GLB._applyExternal` ölçek/yön/su hattı normalizasyonu **yapmaz**.
- **Eski prosedürel filo**: `fleet-models.js` (`SHIP_BUILDERS`) + `model-details.js` — **silinmedi**, eski model modunda ve GLB yüklenemediğinde fallback olarak aynen kullanılır.
- **Ayar**: Ayarlar → Grafik → 🧊 3D Modeller → **"Eski Gemi Modellerini Kullan"** (`SETTINGS.legacyShipModels`, varsayılan `false`). `localStorage` (`acikdeniz_settings_v1`) içinde saklanır; değiştirilince sayfa yenilemeden tüm yüzeyler güncellenir (`ShipModels.setMode`).
- **Merkezi seçim**: `ShipModels` modülü + `getShipModel(id)` (aktif moda göre geminin görsel modeli: eski mod → prosedürel, kapalı → GLB gövde) ve `cloneShipModel(id)` (önizleme / kart fotoğrafı / MP / cutscene klonları). `getModel(i)` modeli oluştururken `ShipModels.sync` çağrılır; GLB katmanı prosedürel modelin statik meshlerini **gizler** (silmez) → yükseltme parçaları (`upgG`), ışıklar ve gövde davranışı korunur.
- **Görseller**: yeni modda `photoSrc` gemi PNG'lerini devre dışı bırakır → kart fotoğrafı çalışma anında GLB modelinden render edilir (model henüz yüklenmediyse önce yüklenir); eski modda hazır PNG'ler (`assets/photos/ship*.png`) kullanılır.
- **Performans**: filo GLB'leri talep üzerine yüklenir ve `AssetManager` önbelleğinde tek kez tutulur; eski moda geçilince `GLB.freeShipAssets` şablonları `dispose` eder; `m.__extVisual` işaretli gemilerde yelken/bayrak vertex deformasyonu atlanır (GLB gövdesi bu animasyonu kullanmaz).
- **Multiplayer**: model tercihi yalnız yereldir — ağ protokolü değişmez; `MP.refreshPeerShips` eş gemileri yerel olarak yeniden klonlar.
- **Tanılama**: `window.__shipModelsDiag()`, `window.__setShipModelMode(true|false)`, `window.__glbShipScene()`, `window.__glbShipManifest()`.

## Gemiler, önizleme ve yükseltmeler

- **Gemi Mağazası** kart listesi; bir gemiye basınca **3D önizleme** yuvarlak zeminin tam ortasında döner ve altındaki `#shipStats` panelinde **hız / ivme / manevra / dayanıklılık** barları ile boy, genişlik, tip ve tonaj yazar (`shipStatValues`, `shipStatRefs`, `showShipStats`, `hideShipStats`).
- Önizleme ortalaması `contactPoint(obj, box)` ile **taban temas noktasına** göre yapılır; eğik duran oltalar/kürekler artık dairenin dışına taşmaz. Model `previewSpin` sarıcı grubu üzerinden kendi yerinde döner, kamera sabittir.
- **Gemi Yükseltmeleri** satın alındığı anda gemide 3D olarak görünür (`applyUpgrades`): pervane (`buildPropUnit` — seviyeye göre kanat sayısı ve yarıçap, üst seviyede kavitasyon halkası), gövde güçlendirme (`buildHullPlate` — perçinli zırh plakaları + altın kuşak + baş/kıç takviyesi) ve radar (`buildRadarUnit` — dönen bar/çanak anten + artan görüş mesafesi).
- **23 gemi & kategorili mağaza:** Toplam 23 gemi (`builders`) 7 kategoriye ayrılır (`SHIP_CATS` / `SHIP_CAT`): **⚡ Hız, ⛵ Yelkenli, 📦 Kargo, 🛳️ Yolcu, 🎣 Balıkçı, 🛥️ Lüks, ⚔️ Savaş**. `renderShips` her bölümü ayrı başlıkla çizer ve gemileri **ucuzdan pahalıya** sıralar. Yeni gemiler: Hücumbot, Sürat Katamaranı, Konteyner Gemisi, Petrol Tankeri, Yolcu Feribotu, Trol Teknesi, Ahşap Gulet, Trimaran, Savaş Firkateyni, Mega Yat. Mevcut gemi fiyatları **%40 artırıldı**.
- **10 yeni eşya** (`ITEMS`, benzersiz 3D modelleriyle): Dürbün (+görüş menzili), Sonar (+balık şansı), Altın Kanca (+%25 balık değeri), Çapa (fırtına hasarı ×0.5), Kargo Vinci (+4 kargo), Hız Astarı (+%6 hız), Takviye Plakaları (+20 gövde), Tüccar Mührü (+%15 satış), Tamir Takımı (−%30 tamir ücreti), Otomatik Tulumba (seyirde yavaş onarım). Eşyalar `items` kaydına eklenir ve `resetRun` hepsini sıfırlar.

## Kaptan Seviyesi, Görevler v2 ve Başarımlar

- **Seviye (Level) sistemi:** `level` / `xp` doğrusal eğriyle (`xpNeeded(l)=100+(l-1)*60`, en çok Lv 40) artar. XP kazanma: görev, başarım, balık, hazine, kargo teslimatı, sandık/varil, turnuva ve mini oyunlar. HUD'da **Lv + XP çubuğu**, menüde **⭐ Kaptanlık** ekranı (3 sekme: Seviye / Başarımlar / Görevler).
- **Seviye ile kilit açma (`UNLOCKS`):** Lv3 **Sonar**, Lv4 **Fanus**, Lv5 **Turbo**, Lv6 **Altın Kanca**, Lv8 **Tüccar Mührü**, Lv10 **Savaş Gemileri**. Mağazada kilitli öğeler "🔒 Seviye X gerekli" rozetiyle gösterilir ve satın alma engellenir.
- **Görevler v2 (korsan yok):** Zincire **24 yeni görev** eklendi (`q18`–`q41`): balık, hazine, maden, keşif, kargo teslimatı, turnuva, filo, seviye, tür koleksiyonu… Yeni türler `questState`/`Q_COUNTER_KINDS` içinde (`deliver`, `tourney`, `shipCount`, `level`, `explore`, `fishSpecies`). Görev bitince para + **XP** (`q.xp`).
- **Başarımlar geri geldi:** `ACHIEVEMENTS` (12 adet) `checkAchievements` ile XP + bildirim verir; `ach` kayda dahildir.
- **Kaptanlık sekmeleri:** **Başarımlar** ve **Görevler** artık ayrı menü düğmesi değil; **Kaptanlık** ekranının üstündeki 3 sekmede yer alır. (Hızlı Seyahat tamamen kaldırıldı.)
- **Mini oyun derinliği (J):** kazmada **“Kaya”** riski (o sırada tıklamak cezayı ve hızlı boşalmayı getirir); balıkta **seri (combo)** değer bonusu.
- **Juice (M):** uçan **+XP** balonları, seviye atlama parlaması, FOV'un hızla ölçeklenmesi, seri göstergesi.

## Prestij Sistemi (v1.49)

- **Modül:** `prestige.js` (+ `prestige.css`), `script.js` içinde `Prestige.init({...})` ile başlatılır (multiplayer.js ile aynı deps deseni).
- **Kalıcı profil:** `acikdeniz_profile_v2` — Prestij seviyesi (0–10), Prestij puanı, bu dönem/ömür boyu kazanç, açılan kalıcı içerikler, yarım kalan prestij işlemi (`pending`) ve bildirim durumu. Dünya kayıtları sıfırlansa da bu kayıt korunur.
- **Yeni kayıt dönemi (saveVersion 2):** İlk açılışta eski ilerleme anahtarları (`acikdeniz_worlds_v1`, `acikdeniz_world_save_*`, `acikdeniz_save_v1`, `acikdeniz_lastworld_v1`) **bir kez** silinir. Silmeden önce tüm `acikdeniz_*` kayıtları `acikdeniz_backup_v2_<zaman>` anahtarına yedeklenir (yedek yazılamazsa silme yapılmaz). `acikdeniz_settings_v1` ve `acikdeniz_mp_v1` korunur. İşlem yarıda kalırsa (`migration.done=false`) sonraki açılışta kaldığı yerden tamamlanır.
- **Bildirim:** Geçiş yapan oyuncuya ana menüde bir kez “YENİ DÖNEM BAŞLADI!” kutusu gösterilir; **Tamam** sonrası bir daha çıkmaz.
- **Kalıcı para çarpanı:** Prestij 0→×1.0, 1→×1.2, 2→×1.3, 3→×1.4, 4→×1.5, 5→×1.6, sonrası her seviye +×0.05 (üst sınır ×1.85). Çarpan **tüm olumlu para kazançlarına** (balık/maden/külçe satışı, borsa, kargo, işçi teslimatı, görev, sözleşme, acil iş, turnuva, kariyer, hazine avı) `prestigeGain()` üzerinden **tek kez** uygulanır. MP para transferleri, iade/geri ödemeler ve sandbox kapsam dışıdır.
- **Ekran:** Menü → Kaptanlık → **🏆 Prestij** sekmesi: üst bölüm (seviye, toplam puan, sonraki seviye, çarpan, dönem kazancı), dinamik gereksinim çubukları (yeşil tik), sonraki prestij ödülleri ve **PRESTİJ YAP** butonu. Ekran açıkken 450 ms'de bir + her para değişiminde canlı güncellenir.
- **Animasyon:** 4 aşama — sıfırlama listesi (maddeler sırayla + ~3.4 sn sonra tik) → Prestij yükseltme (altın parçacık/konfeti/ışık patlaması) → “YENİ ÖDÜLLER KAZANILDI!” → “PRESTİJ BAŞARILI!” + TAMAM. Grafik kalitesi (`SETTINGS.quality`) parçacık sayısını belirler; `prefers-reduced-motion` desteklenir.
- **Güvenlik:** İşlem başlarken `prestige.pending` yazılır; sıfırlama ve ödül verme atomik/idempotenttir (aynı `to` seviyesi ikinci kez ödül vermez). Animasyon sırasında sayfa kapanırsa sonraki açılışta işlem güvenle tamamlanır; oyuncu içerikleri iki kez almaz. Animasyon sırasında klavye/oyun girişleri kilitlenir.
- **Prestij kilitleri (gemi/yükseltme/işçi/atölye):** P0 başlangıç gemileri, P1 gelişmiş gemiler + Otopilot/Hazine Ustası + Tecrübeli Kaptan, P2 ağır/savaş gemileri + tüm yükseltmelerin Lv3 kademesi + Atölye + Usta Kaptan/Usta Külçeci, P3 büyük gemiler + Sürat Kaptanı + Baş Dökümcü, P4 Mega Yat, P5 Kraliyet İncisi. Kilitli içerik mağazada görünür, satın alınamaz; açılan içerik kalıcı olarak `prestige.unlocked` içine yazılır.

## GamePass Sistemi (v1.50)

- **Modül:** `gamepass.js` (+ `gamepass.css`), `script.js` içinde `GamePass.init({...})` ile başlatılır. Ekran: **ESC Menüsü → Mağaza → 🎫 GamePass** (`openSub('GamePass')`).
- **Kalıcı kayıt:** `acikdeniz_gamepass_v1` → `{ v:1, owned:{ id: zamanDamgası } }`. Dünya kayıtlarından **ayrı** anahtardadır: `prestigeResetProgress` yalnız `acikdeniz_world_save_*` / worlds / lastworld / legacy anahtarlarını siler; GamePass kaydına ve ayarlara dokunmaz. Prestij migrasyonu (`clearProgressKeys`) da bu anahtarı bilmez (yedekte kopyalanır). Prestij sonrası avantajlar `GamePass.has(id)` üzerinden otomatik aktif kalır.
- **Kurallar:** 11 GamePass; fiyatlar 10.000–60.000 ₺; tümü için min. **Prestij 2**; yetersiz para / çift satın alma engelli; satın alma öncesi onay penceresi (`#gpConfirm`); başarıda para düşer, kart `AKTİF` olur, kayıt anında yazılır. Sandbox'ta satın alma sandbox kasasından (∞ para) yapılır; gerçek kasa (`moneyBS`) etkilenmez.
- **GamePass → bağlandığı sistem:**
  1. **Hazine Roll Atlaması (`rollskip`)** → `skipChestCutsceneRolls()` / `spinNextReel()` / `setFastBtn()`: cutscene ödül kuyruğu aynen verilir, reel animasyonu atlanır (ekstra ödül/çevirme yok).
  2. **Para Çarpanı (`money`)** → `prestigeGain()` / `prestigePreview()`: `base × 1.3` sonra Prestij çarpanı (her biri bir kez).
  3. **Fırtına Koruması (`stormshield`)** → `updateShip()` fırtına hasarı bloğu + `updateStormWarn()`; çarpışma hasarı (`damageHull(..., 'collision')`) değişmez.
  4. **Akıllı Otopilot (`smartauto`)** → `updateShip()` otopilot tamamlanması: `ship.thr = 0` (gemi durur).
  5. **Nitro Turbo (`nitro`)** → `BOOST_MUL * 1.5` (mevcut Turbo çarpanı 1.5 katına çıkar), HUD `NİTRO`, `body.nitro-on` + `#nitroFx` mavi ekran katmanı; süre/cooldown/durdurma aynı, menüde/bitince sınıf kalkar.
  6. **Kargo Süresi +2 Saat (`cargo`)** → `GamePass.cargoHours()` (`acceptCargoJob` + liman ilan kartı): kabul anında bir kez, `job.hours` değiştirilmez.
  7. **Gemi İşçileri Balık Tutma (`workerfish`)** → `updateWorkerFishing(dt)` (`updateWorkers` içinden): rest olmayan işçi varken 60 sn'de 1 balık (`FISH`, özel türler hariç) envantere + `caught`/`stats.fish`; çevrimdışı kazanç yok; sayaç `wfT` olarak dünya kaydında (geriye uyumlu).
  8. **Hava Durumu Süresi %50 Azaltma (`weather`)** → `setWeather()`: `wxTimer = GamePass.weatherDuration(rnd(300,360), n)`; yalnız `storm`/`fog`/`rain`.
  9. **Sisli Havada %50 Fazla Görüş (`fogvision`)** → `updateEnvironment()`: `scene.fog.density` ve `uFogDensity` yalnız `wxName==='fog'` iken `1/1.5` ile çarpılır (renk/atmosfer aynı).
  10. **Kaptan Uyarı Mesajı (`alert`)** → `multiplayer.js` (`#mpAlertTo` alıcı seçimi + `sendAlert`/`alertSent`) ve `server.js` (`case 'alert'`): boş/uzun mesaj, kendine/olmayan hedefe gönderme reddi, 4 sn aralık + 30 sn'de 4 mesaj limiti, hedefli mesaj **yalnız** alıcıya; hedefsiz (tüm kaptanlar) mevcut davranış korunur. Ücret (2000 ₺) sunucu onayından (`alertSent`) sonra düşer. GamePass sahipliği istemcide kontrol edilir (sunucuda hesap/para altyapısı yoktur).
  11. **Hazine Sıfırlama (`treasurereset`)** → `#treasureResetBtn` (hız göstergesinin ÜZERİNDE, yalnız sahip olunca görünür). Her basışta 2000 ₺ düşülür ve `treasureResetByGamePass()` → `resetAllTreasures(gen)`: (tohum + tur no) ile deterministik yeni hazine düzeni kurulur; MP'de `treasureReset` mesajıyla tüm kaptanlara aynı `gen` yayılır (`server.js` → `case 'treasureReset'`).

## Kurtarma (Rescue)

- **Ayarlar → 🆘 Kurtarma → «Gemiyi Kurtar»:** düğmeye basınca gemi **en yakın limana** çekilir. **Otomatik kurtarma yoktur**; yalnızca düğme ile çalışır (`rescueNowFromMenu` → `startRescue`).
- **Ücret mesafeye bağlı:** `200 ₺` taban + `2 ₺/m`; kasa yetmezse ücret yine düşülür ve **kasa eksiye** inebilir.
- **Bekleme ekranı:** arka plan kararır; ortada beyaz «Limana götürülüyor...», altında beyaz ilerleme çubuğu (`#rescueOverlay`). Süre mesafeyle `5–40 sn` arasında değişir.
- **Bitiş:** gemi iskeleye yanaştırılır ve liman ekranı açılır (`openHarbor`). İşlevler: `startRescue`, `updateRescue`, `finishRescue`, `renderSettingsRescue`.

## Borsa (Liman Piyasası)

- **Borsa Radyosu ekranı/HUD radyo paneli v1.51.02'de kaldırıldı** (`renderBorsaMenu`, `renderRadio`, `flashItemHud`, `#radioPanel` yok). Piyasa yalnız limandaki **Borsa** sekmesinden görülür.
- Fiyat grafiği sütun değil **çizgi grafiğidir** (`drawPriceChart`): renk geçişli alan dolgusu, veri noktaları, en düşük/en yüksek etiketleri ve son fiyat kesikli çizgisi.

## Dünyalar

- Dünya oluşturma ekranındaki önizleme, eski küre yerine **gerçek oyun dünyasıdır** (`buildWorldModel(seed)`): `genIslands`/`islandH` ile aynı adalar, renkli arazi, ağaç noktaları, deniz feneri kulesi, liman iğnesi ve dünya sınırı halkası. Tohum değişince adaların yeri, boyu ve rengi de değişir.
- `mountMiniViewer` yassı modellerde (harita) tepeden, dik modellerde (gemi/eşya) hafif açıyla kamera kullanır.

## Adalar & biyomlar

- Her dünyada **14 ada** üretilir (`ISLAND_SLOTS`); ada yerleşimi tohumdan gelir (`genIslands`) ve harita yarıçapı ~1750 birime yayılır (büyük harita `MAP_BASE` 4200, `MAP_LIMIT` 3200).
- Her adanın bir **biyomu** vardır (`BIOMES`): **Tropikal, Ormanlı, Volkanik, Buzul, Mercan, Kızıl Kaya, Mistik**. Biyom; arazi renk paletini (kum/çim/orman/kaya/resif), yükseklik profilini (`pow` ile tepe dikliği), arazi dokusunu (`grain/rock/plaster/stone`) ve bitki örtüsünü belirler.
- Biyom seçimi bölgeye göre ağırlıklıdır (`BIOME_BY_REGION`): kuzeyde buzul/orman, doğuda mercan/tropikal, güneyde volkanik/kızıl kaya, batıda mistik/orman. Gök ve deniz rengiyle birlikte ada listesi de değişir.
- Bitki örtüsü türleri: **palmiye, çam (buzulda karla kaplı ton), buz kütlesi, kristal küme (emissive), kuru ağaç, kaya** (`buildIslandProps`). Volkanik/mercan gibi biyomlarda kaya tonu ve çam tonu `BIOME_PROP` ile değişir.
- Minimap, büyük harita ve dünya oluşturma 3D önizlemesi adaları **biyom renkleriyle** çizer.
- Su shader'ı 16 ada slotunu destekler (`uIsl[16]`, `uIslN` ile sınırlanır) → kıyı köpüğü/sığ su tüm adalarda çalışır.
- **Güvenli doğuş (deniz/ada kontrolü):** Gemi, ada yerleşimi rastgele olduğu için eskiden bazen adanın kara parçasının içinde/tepesinde doğabiliyordu (başlangıç noktası adaya denk geliyordu). Artık `seaClearance`/`isSeaAt`/`findSeaSpawn` yardımcıları konumu **gerçek kıyı hattına** (`shoreAt`) göre ölçer: dünya oluştururken/çok oyunculuya katılırken gemi **daima açık denize** yerleşir (kıyıdan `SPAWN_CLEAR`=26 birim uzak); kayıttan yüklerken yalnızca gerçekten karaya oturmuş konum kurtarılır, limana yanaşmış gemi (`dock` ≈ 30 açıklık) yerinde kalır.

## PROJECT ARCHIPELAGO — Procedural Ada & Kıyı Motoru

Ada/kıyı/kara sistemi sıfırdan yeniden tasarlandı. Artık her ada, tohumundan türeyen **bağımsız bir şekil tanımı** ile üretilir; hiçbir ada diğerinin kopyası değildir.

- **Şekil motoru (`makeIslandShape`)**: Elips oranı + dönüş, kıyı harmonikleri (n=2…7), Gauss **koylar** ve **yarımadalar**, yerleştirilmiş **dağ zirveleri**, **krater çukuru**, kara içi **gölet havuzları**, **teraslar** (kızıl kaya/volkanik katmanları) ve **atol halkası/lagünü** üretir. Aynı seed aynı adayı birebir verir (deterministik).
- **Yükseklik alanı (`islandH`)**: Ada tipine özel profil (plaj bandı + iç yükselim, `pow`), çok ölçekli fbm + sırt (ridged) gürültüsü, zirveler/krater/gölet/teras ve atol lagünü. Gürültü genliği yüksekliğe bağlıdır → kıyıda yapay su çukuru oluşmaz; kıyı hattı (h=0) daima `shoreR` çizgisiyle aynıdır.
- **Kıyı LUT'u (`bakeShoreLUT`, 256 örnek)**: Kıyı yarıçapı hem **gemi çarpışmasına** (`shoreAt`) hem de **okyanus shader'ına** (256×16 `uShoreTex` dokusu) beslenir. Böylece sığ turkuaz su ve kıyı köpüğü gerçek düzensiz kıyıyı takip eder; koyların içi turkuaz, burunların ucu köpüklü olur. Köpük dalga genliğiyle genişler ve kıyıya akan bir nabızla canlanır.
- **9 ada tipi (biyom + şekil profili)**: Tropikal Cennet · Volkanik · Kayalık · Orman · Dağlık · Mercan Atolü · Sisli Gizemli · Buzul · Kızıl Kaya. Tip; arazi paletini (kum/ıslak kum/çimen/orman/kaya/uçurum/kar/resif), yükseklik profilini, kıyı karakterini ve bitki örtüsünü birlikte belirler. Boyut, yükseklik, silüet ve kıyı geometrisi ada başına değişir.
- **Arazi mesh'i**: Kaliteye bağlı örgü yoğunluğu; köşe renkleri yükseklik + eğim (uçurum kayası) + ıslak kum + kar + katmanlarla harmanlanır. PBR albedo/normal/roughness (`applyPBR`) uygulanır.
- **Bitki örtüsü**: İki palmiye türü, geniş yapraklı ağaç, çam, çalı, eğrelti, çim kümesi, kuru ağaç, kristal ve buz kütleleri — hepsi ayrı `InstancedMesh` ve renk/boyut çeşitliliğiyle. Yerleşim **yükseklik + eğim** testinden geçer (havada duran/gömülü ağaç yok). Yapraklar/çimen rüzgârda hafifçe salınır (shader).
- **Kaya & jeoloji**: Yuvarlak kıyı taşı, sivri volkanik, katmanlı tortul olmak üzere 3 prosedürel kaya stili + kıyı çakılları; normal map + roughness + renk tonu.
- **Özel oluşumlar (her adaya değil)**: Deniz kaya sütunları (sea stack), doğal deniz kemeri, kara içi göletler, volkan bacası + krater, şelale (mevcut efekt). Kayalık/dağlık/volkanik tiplere özgüdür.
- **Ada çevresi yaşamı**: Daire çizen kanat çırpan kuşlar ve sahilde gezinen yengeçler (instanced, LOD'lu). Ağaç/çim rüzgâr salınımı.
- **Kalite entegrasyonu (`ISLAND_QUALITY`)**: LOW → düşük örgü + seyrek bitki + kapalı ince detay (kıyı dokusu daireye düşer); MEDIUM → orta; HIGH → yoğun bitki + gölge; ULTRA → en yüksek örgü/bitki. Küçük detaylar (çim, eğrelti, çalı, küçük kaya) kamera uzaklığına göre LOD ile kapanır; tüm ada `CULL` ile frustum/mesafe/kamera-arkası elemeye girer.
- **Harita**: Mini harita ve büyük harita adaları artık daire değil, **gerçek kıyı poligonu** ile çizer (koylar ve burunlar görünür).
- Mevcut okyanus shader'ı korunmuştur; yalnız kıyı dokusu + dalga nabızlı köpük eklendi. Gemi/liman/balıkçılık/kraken/kayıt sistemlerine dokunulmadı.

## Hazineler (nadirliğe göre modeller)

- Toplam **20 hazine** (`TOTAL_TREASURE`); 12'si adaların çevresine, kalanı geniş haritaya dağıtılır. Haritadan gelen X işareti Mistik kalitede sandık verir.
- Sandık görseli nadirliğe göre değişir (`buildTreasureModel(q)` → `treasureDecor`):
  - **Sıradan** → klasik ahşap sandık (temel model, ek süs yok; 7 parça),
  - **Nadir** → gümüş kuşaklar + mavi mühürlü kilit + parıltı bulutu + mavi ışın,
  - **Efsanevi** → mor büyülü sandık: iki **çalışan büyü halkası** (additive) + parlayan taşlar + mor ışın,
  - **Mitik** → altın sandık: dört **ışın direği** + halkalar + yoğun parıltı bulutu + altın ışın.
- Aynı süs sistemi kazma mini oyununda, envanter görselinde (`invPhoto(type, name, q)`) ve açılış cutscene'inde (`buildOpenableChest(q)` — kapak süsleri ayrı gruba eklenir, açılış animasyonu bozulmaz) kullanılır.
- Işın rengi/opaklığı nadirliğe göre ayarlanır (`TREASURE_BEAM`).

## Görevler

- Görevler **oyuncu seçtikten sonra** sayılır: `pickQuest` seçim anındaki istatistiği taban alır (`activeQuestBase`); seçilmeden önce yapılanlar ilerlemeyi artırmaz ve görev kartları seçilmeden **"0 / hedef"** gösterir (`questProg`). Görev yalnızca aktifken tamamlanır (`checkActiveQuest`) → ödül ekranı açılır.
- Kart butonu yalnızca «🎯 Görevi Seç» / «✔ Aktif Görev» durumlarını gösterir.

## Ayarlar (Grafikler / Atmosfer / Kontroller / Ses)

Ayarlar ekranı Mağaza menüsüyle aynı görünümdeki (`menu-btn`) **dört kategoriye** ayrılmıştır (`renderSettingsMenu`); alt ekranların «Geri» düğmesi ana menüye değil Ayarlar kategorilerine döner.

- **Grafikler** (`renderSettingsGfx`): iki bölümlü düzen. **Solda genel ayarlar** (Kalite Profili, 🔍 Donanıma Göre Optimize Et, Grafik Kalitesi, Çözünürlük Ölçeği, AA). **Ayrıntılı ayarlar kategorilere** ayrılmıştır (Deniz & Dalga, Işık & Gölge, Doku & Malzeme, Atmosfer, Performans); bir kategoriye basınca **sağa doğru detay paneli açılır** (✦ kapat düğmesi). Seçili kategori hatırlanır; panel genişliği animasyonla açılır/kapanır. Dar ekranlarda (≤1000px) detay paneli alt alta gelir.
- **Atmosferik Işıklandırma** (`renderSettingsAtmo`): güneş/ay ışıklandırması, lens flare, god rays, bloom, göz adaptasyonu, deniz yansımaları ve ışık kalitesi (aşağıya bakın).
- **Kontroller** (`renderSettingsCtrl`): fare hassasiyeti (0.3–2.5×), ters Y ekseni, kamerayı otomatik ortalama, kamera mesafesi (14–110 m) + tuş listesi.
- **Ses Ayarları** (`renderSettingsAudio`): dört bağımsız kanal —
  - **Ana Ses** (`volMaster`) tüm sesleri ölçekler,
  - **Deniz & Hava Durumu** (`volAmbient`) dalga/rüzgâr/yağmur,
  - **Buton Sesleri** (`volUi`) tüm menü/HUD tıkları (`uiClick`, global tıklama delegasyonu),
  - **Uyarı Sesleri** (`volAlert`) korna, gök gürültüsü, çarpışma ve düşük gövde uyarıları (`warnSfx`).
  - Kaydırıcı oynatılırken ses motoru kurulur/açılır ve ayar anında duyulur; «Sessize Al» düğmesi M tuşuyla aynı işi yapar.

## Atmosferik Işıklandırma & Post-Processing (Güneş / Ay)

Eski **DOM/CSS lens flare tamamen kaldırıldı** (ekranı kaplayan devasa halkalar, yatay beyaz şerit, aşırı parlamalar ve geometrik hayaletler yok). Yerine `three/addons` üzerinden gerçek bir **HDR EffectComposer** zinciri kuruldu:

`RenderPass → UnrealBloom → God Rays (özel) → Lens Flare (özel) → OutputPass (ACES + sRGB)`

- Sahne artık **doğrusal (linear HDR)** bir hedefe çizilir; renk tonlaması yalnız `OutputPass`'te bir kez uygulanır → temel görüntü bozulmaz, parlama/ışın/flare hesapları HDR'de yapılır. (Three.js render-target çizerken `NoToneMapping` kullandığı için bu otomatiktir.)
- **God Rays** (`GodRaysShader`): sahne rengi ışık kaynağına doğru radyal örneklenir → bulut aralarından süzülen yumuşak ışık huzmeleri ve güneş/ay çevresinde doğal saçılım (yapay düz çizgi yok).
- **Lens Flare** (`LensFlareShader`): ölçülü çevresel glow + ince **anamorphic** yatay hüzme + merkeze simetrik dairesel hayaletler + hafif **kromatik aberasyon** (radyal RGB ayrışması). Işık görüş alanından çıkınca flare kaybolur.
- **Bloom & Parlama** (`UnrealBloomPass`): yalnız en parlak alanlar (HDR eşik 0.85) kontrollü taşar; tüm görüntü beyaza dönüşmez.
- **Göz Adaptasyonu**: kamera pozlaması (`renderer.toneMappingExposure`) ortam parlaklığına ve ışığa bakış yönüne göre yumuşakça uyarlanır (karanlıktan parlağa geçişte doğal).
- **Deniz Işık Yansımaları** (su shader'ı `uOceanRefl`): güneş için parlak ışık yolu + gece ay için gümüş-mavi yol; kapatılınca yansıma tümüyle susar. Dalga animasyonu/fizik değişmez.
- **Güneş/Ay Işıklandırması** (gökyüzü shader'ı `uAtmo`): atmosferik saçılım/hale gücü; kapatılınca yalnız dekoratif parlaklık azalır, **temel aydınlatma ve gökyüzü asla kaybolmaz**.

Kurulum `script.js` sonundadır (`buildAtmosphere` / `applyAtmosphereSettings` / `updateAtmosphere` / `renderAtmosphere`). Kapatılan efektin pass'i `enabled=false` yapılır → render EDİLMEZ (GPU tasarrufu). Pencere/pixel-ratio değişiminde `resizeAtmosphere`, AA nedeniyle renderer yeniden kurulduğunda `rebuildAtmosphere` çağrılır; zincir kurulamazsa güvenli biçimde doğrudan render'a düşülür.

## Deniz, hava ve canlı efektleri

- **Ay yolu:** su shader'ı güneş specular'ının yanında **ay** için ikinci bir parıltı hesaplar (`moonD=-uSunDir`); gece su yüzeyinde ince mavi-beyaz bir yol oluşur, gündüz `nightW` sıfıra indiği için kapalıdır. Kıyı köpüğü (ada mesafesinden) ve fırtına tepesi köpükleri aynı shader'da çalışmaya devam eder.
- **Sabah/akşam pusu** (`mistMat` / `mist`): kamera ile birlikte gezen 2600×2600 tek düzlem; yoğunluk `tod` 4.2–10 ve 18.2–23.5 aralıklarında `smooth` ile açılır, sisli havada (`fogD`) azaltılır. Görünmezken `mist.visible=false` → ek maliyet yok.
- **Yağmur:** damlalara ek olarak gemi çevresinde **sekme sıçramaları** (`sprayPS` + `rainSplashAcc`) ve ekranda CSS **damla lensi** (`#rainLens`, opacity `cur.rain` ile) bulunur.
- **Deniz canlıları (görsel):** kaldırıldı — yunus/kaplumbağa/vatoz/uçan balık artık denizin içinde gezmez. Yalnız oltayla yakalanabilen balık türleri olarak kalırlar (`FISH` + `buildFishModel`).
- **Avlanabilir deniz canlıları:** `FISH` tablosunda `sea` alanı taşıyan türler (**Deniz Kaplumbağası**, **Vatoz**, **Yunus**) normal oltayla yakalanır; `buildFishModel` bu türler için `makeTurtle` / `makeRay` / `makeDolphin` modelini döndürür → yakalama ekranı ve envanter görseli canlının kendisidir. Ödül değeri diğer balıklarla aynı formülle (`FISH_VALUE_MUL`) hesaplanır ve limanda satılır.
- **Liman martıları:** kaldırıldı.
- **Ada efektleri** (`buildIslandFx` / `updateIslandFx`): volkanik biyomda krater ağzı + yukarı süzülen duman; yüksek ve dik kıyılarda şelale perdesi + dibinde köpük. Parçacıklar 5 Hz'de, yalnız görünür ve gemiye 460 m'den yakın adalar için doğar.
- **Su altı bakışı:** kaldırıldı — kamera artık su yüzeyinin altına inmez (`cy` clamp'i yüzey + 1.5 m).

## Next-Gen Okyanus

- **Dalga motoru (Gerstner):** `OCEAN_WAVE_DEFS` 10 katmanlı dalga spektrumu (dalga boyu 142 m → 3.6 m, farklı yönler). Derin su dispersiyonu `w=√(g·k)` ile her dalga kendi doğal hızında ilerler; dalga boyları birbirinin tam katı olmadığından tekrar eden yapay desen oluşmaz. `waveH()` (gemi fiziği, yüzen nesneler, olta, multiplayer) ile GLSL vertex **birebir aynı** formülü kullanır; kalite seviyesi `waveCount` (JS) ve `uWaveN` (shader) aynı anda güncellenir → geminin sallanması görselle tutarlıdır.
- **Su shader'ı:** Gerstner tepe keskinleştirmesi (mesafeyle sönen yatay yer değiştirme), analitik dalga normali, rüzgâr yönlü anizotropik mikro-normal (LOD), yağmur halkaları, Schlick Fresnel (F0≈0.02), GGX micro-facet güneş parlaması + kıvılcım (glitter), ay yolu, subsurface scatter, dinamik köpük (tepe + kıyı + gemi izi) ve atmosferik sis — tek geçişte.
- **Derinlik rengi:** ada mesafesine göre sığ turkuaz → orta mavi → derin lacivert geçişi (`uShallow`/`uMid`/`uDeep`). `updateEnvironment` hava durumuna (fırtına/bulut) ve gün batımına göre bu renkleri yumuşakça değiştirir.
- **Dinamik yansıma (opsiyonel):** `Dinamik Yansımalar (Ortam)` **varsayılan KAPALI**dır. Açılırsa High/Ultra'da düşük frekanslı **küp harita** (`CubeCamera`, ≈1.5 sn, 128/192 px) kullanılır; ancak **yalnız yakın suda ve yukarı bakan yansıma ışınlarında** karıştırılır (`envW`, 45→260 m sönüm) — uzak suda paralaks hatası (adaların yanlış yerde yansıması) böylece engellenir. Küp oluşturulamazsa analitik `skyBase` yansımasına güvenle döner; renderer yeniden kurulunca `ensureOceanEnv` kendini yeniler.
- **Gemi ↔ su:** gemi `waveH` ile 5 noktadan örneklenerek doğal yükselip alçalır/eğilir (mevcut fizik korunur). `uShip` (konum/rota/hız) + `uShipDim` (yarı boy/en) ile **gövde su hattı** ve **baş dalgası** köpüğü hıza bağlı oluşur. **Gemi izi artık gemiye yapışık değildir:** `updateWakeTrail` kıçtan **dünya uzayında kalıcı damgalar** bırakır (`uWakePt[36]`); her damga büyür, **dışa yayılan dalga halkaları** üretir, hareketli köpük dokusuyla canlanır ve ~6.5 sn'de söner (`WAKE_LIFE`). Emisyon yalnız hareket ederken olur → **gemi durunca iz zamanla kaybolur**; damga aralığı hıza bağlı (`1.5 + v·0.28`) → **hız arttıkça iz daha uzağa gider**. Mevcut parçacık sistemi (spray/wake) korunur.
- **Grafik ayarları (🌊 Deniz):** `Deniz Kalitesi` = **Low / Medium / High / Ultra** → dalga katmanı (5/7/9/10), örgü yoğunluğu ve köpük yoğunluğu; ayrıca `Dalga Detayı`, `Deniz Yansımaları`, `Dinamik Yansımalar (Ortam)`, `Deniz Köpükleri`, `Gemi İzi (Wake)`, `Kıyı Efektleri`, `Su Altı Işık Efektleri`. Tümü anında uygulanır (`applySettings` → `waveCount` + `uWaveN` birlikte).

## Kargo / teslimat (kargoculuk)

- Limanda **📦 Kargo** sekmesi (`data-hview="cargo"`) 3 ilan gösterir: `ensureCargoJobs` ilanları **gün + ada tohumu** ile deterministik üretir (aynı gün aynı ilanlar). Her ilan bir hedef liman, 1–3 paket, paket başına 1–3 ton ve ödül taşır.
- **Kapasite gemiye göre**: `cargoCap()` = `cargoCapOf()` = `round(L × B × 0.055) + (vinç ? 4 : 0)` (2–38) → yük gemisi/firkateyn çok, sloop/yarış teknesi az paket alır. Paket başına hız cezası `speedMul()` içinde uygulanır (%1.2, en fazla %25).
- **Teslimat MANUEL ve TEK TEK**: kabul edilen paketler `cargo[]` dizisine girer; HUD'da **Kargo** çubuğu ve hedef liman yazar, büyük haritada hedef liman **📦** ile işaretlenir. Hedef limana yanaşınca para OTOMATİK gelmez: **📦 Kargo** sekmesi bu limana ait paketleri satır satır listeler, her satırdaki "Teslim Et +X ₺" düğmesi o paketi verir (`deliverCargoOne`), sağdaki vitrin de "1 Paket Teslim Et" sunar. Sekmeler: **🎒 Satış / 📦 Kargo / 🔧 Onarım** (ESC satışa döner).
- `cargo`, `caught` (balık defteri) ve `cargoDelivered` kayda dahildir (`collectSave` / `loadFrom`); `resetRun` hepsini sıfırlar.

## Rastgele olaylar

- **Yüzen varil**: 70–150 sn aralıkla gemi çevresinde doğar (`spawnBarrel`), dalgada yüzer, altın parıltı verir. Üzerinden geçince **envantere** `{ t:'barrel', name:'Yüzen Varil' }` olarak girer; Envanter → **Variller** bölümünde "🔓 Aç" ile sandık gibi açılır (`startChestCutscene`, `barrel:true`) ve içinden **tam 1 maden** çıkar. `stats.chest` artmaz, `stats.ore` artar.
- **Deniz feneri:** her zaman yanar (arıza özelliği kaldırıldı).
- **Madenler** (`ORES`, 16 tür): Bakır/Gümüş/Altın Külçe, Yakut, Zümrüt, Elmas, Kalay Külçe, Demir Cevheri, Obsidyen, Ametist, Safir, **Kurşun Külçe, Nikel Cevheri, Titanyum Külçe, Akuamarin, Turmalin**. `ORE_W` ağırlık tablosu ORES ile **aynı uzunlukta** tutulmalı (şu an 4×16).
- **Balıklar** (`FISH`, 23 tür): 9 klasik + 3 deniz canlısı (kaplumbağa/vatoz/yunus) + **Mezgit, Kefal, Orkinos, Kırmızı Mercan, Ay Balığı, Palamut, Lüfer, Barlam, Kalkan, Orfoz** + özel av **Köpek Balığı** (`special: 'shark'`, yalnız köpek balığı mücadelesinden gelir).

## Balık defteri

- **📖 Balık Defteri** (ana menü → Balık Defteri, `renderFishBook`): `FISH` tablosundaki tüm türler listelenir; yakalananlar 3D görseliyle (`getPhoto` + `buildFishModel`) ve yakalanma sayısıyla görünür, yakalanmayanlar **???** olarak kilitli kalır. Sayaç `caught{}` içinde tutulur ve kayda dahildir.

## Arayüz: gösterge, günlük, konfeti, tembel fotoğraf

- **Hız göstergesi:** kaldırıldı (HUD'da yalnız hız sayısı vardır).
- **Olay günlüğü:** kaldırıldı (bildirim merkezi ve L tuşu yok).
- **Başarım konfetisi:** kaldırıldı (başarım sistemi tamamen çıkarıldı).
- **Tembel gemi fotoğrafları (E7):** `renderShips` kartları boş `<img>` ile kurar; `lazyPhoto()` + `IntersectionObserver` kart ekrana girince `getPhoto('ship'+i, …)` ile 3D fotoğrafı üretir. Fotoğraflar korunur, yalnız üretim zamanı ertelenir.

## Gemi hissi: darbe ve iz

- **Hit-stop:** adaya çarpınca `ship.hitStop` (0.04–0.14 sn) devreye girer; `updateShip` bu sürede kendi `dt`'sini 0.22 ile ölçekler → gemi kısa süre "donar", darbe ağırlık kazanır.
- **Dönel sarsıntı:** kamera konum sarsıntısına ek olarak `camera.rotation.z/x` üzerinde küçük rastgele sapma alır (`sh = ship.shake*0.8 + storm*0.08`); fırtınada sürekli hafif yalpa olur.
- **V şeklinde iz:** `updateWake` gövde yanlarından (`B*0.42`) dışa doğru açılan iki köpük kolu + kıç ortasında kısa türbülans üretir; kollar suda kalıp gemi uzaklaştıkça V oluşturur ve hızla birlikte açılır.
- **Turbo boost (Shift):** yalnız **turbo yükseltmesi** alındıysa çalışır. Süre seviyeye bağlı: **Lv1 5 sn · Lv2 10 sn · Lv3 20 sn**, her seviyede **%30** hız (`BOOST_MUL`). `speedMul()` artık pasif turbo bonusu içermez; boost yalnız `boostT > 0` iken çarpılır. HUD'da `⚡ Turbo` satırı kalan süreyi yazar.
- **İskele çarpışması:** `buildHarbor` her liman için `I.pier` (iskele ekseni + yarı genişlik) üretir; `updateShip` bu segment ile gemi arasındaki mesafeyi kontrol eder. İskelenin içinden geçilemez; yanaşma noktası iskelenin 12 m yanında olduğu için çarpışma dışında kalır (yanaşma engellenmez).
- **Limanda büyük ada:** liman adaları (0/3/6) artık **geniş ve alçak** üretilir (`R` 135–210). Hazine kalitesi düşürmesi yalnız `lowReward` işaretli 2 özel adada geçerli.
- **Mağaza fotoğrafları:** Gemi, Olta, Kürek, Yükseltmeler ve Eşyalar kartlarında `.shop-photo` görseli vardır; hepsi `lazyPhoto` ile **kart ekrana girince** üretilir. Gemi özelleştirme ekranı renk kartlarıyla çalıştığı için fotoğraf içermez.

## Bildirimler, kasa animasyonu ve atmosfer efektleri

- **Kategoriler — buradan kapat (`TOAST_ON`):** `toast()` üçüncü parametre olarak kategori alır (`toast(msg, 'warn', 'kargo')`); verilmezse `toastCat()` mesajdan tahmin eder. `TOAST_ON` tablosunda bir kategoriyi `false` yapmak o kategorideki **tüm** bildirimleri susturur: `bilgi`, `para`, `kargo`, `balik`, `tehlike`, `gorev`, `sistem`, `atmosfer`.
- **Bildirim kuyruğu** (`toast(msg, type)`): tek `#toast` elemanı yerine `#toastWrap` içinde en fazla **3** bildirim üst üste gösterilir; dördüncüsü gelince en eski çıkış animasyonuyla kapanır. `toastKind()` tipi mesajdan tahmin eder (`warn` / `success` / `info`) veya ikinci parametreyle açıkça verilir; tip yalnız kenarlık/rengi değil `toastSfx()` ile çalınan çok kısık UI tıkını da belirler (240 ms kırpma, yalnız uyarı/başarı). Eski `TOAST_KEEP` regex'i kaldırıldı → daha önce sessizce yutulan bilgilendirmeler artık görünür.
- **Kasa sayacı** (`updateMoney` / `updateMoneyAnim` / `paintMoney`): para değişince değer animasyonla hedefe akar ve `#moneyHud` hizasında `+250 ₺` / `−250 ₺` rozeti uçar (`moneyPop`, en fazla 6 rozet üst üste). Dünya/mod yüklemesinde sayaç atlar (`updateMoney(false)`) → sahte fark rozeti oluşmaz; aynı metin DOM'a tekrar yazılmaz.
- **Gövde hasarı görseli** (`updateDamage`): gövde %50'nin altında geminin bacasından/güvertesinden sürekli duman (`smokePS`), %25'in altında ek kıvılcım (`goldPS`) çıkar; hasar arttıkça gemi suya biraz daha gömülür (`dmgSink`, en çok 0.38 m). Hasar yoksa sayaç sıfırlanır → sağlam gemide kare başına ek maliyet yoktur.

## Son güncellemeler (v25)

- **Menüde/limanda gemi durur:** `updateShip` içindeki `hold = menuOpen || harborOpen` koşulu ana menü ve liman ekranı açıkken fizik entegrasyonunu tamamen atlar. Gemi ne hızlanır ne yer değiştirir (dalga salınımı ve yelken animasyonu sürer). Menüden çıkınca hız/gaz korunduğu için kaldığı yerden devam eder.
- **Limandan ayrılınca geri gitme düzeltildi:** `openHarbor` yanaşma anındaki hız/gazı `ship.resumeV` / `ship.resumeThr` içine saklar, `closeHarbor` bunları geri yükler. Motorlu gemilerin negatif rölanti gazı (`minThr = -0.3`) artık ayrılışta uygulanmaz.
- **Büyük harita dikdörtgen ve büyük:** tuval 16:10 oranında `fitBigMap()` ile ekrana sığdırılır (`%94` genişlik / `%86` yükseklik). Çizim DPR ölçekli mantıksal pikselde yapıldığı için yazılar/ikonlar net kalır; `mapK`, `mapCanvasPos` ve `mapZoomAt` yeni genişlik/yükseklik ile çalışır.
- **Mağaza fotoğrafları büyütüldü:** `.shop-photo` 110×78, gemi kartı görseli 132×82; `getPhoto` çıktısı 340×200'e yükseltildi.
- **Koli kapasitesi:** gemi özellikleri panelinde "Koli Kapasitesi" satırı ve alt bilgide `📦` değeri gösterilir (`cargoCapOf`, kargo sistemiyle aynı formül).
- **Balık Defteri 2 sekmeli:** üstte **Balıklar** ve **Madenler** sekmeleri, 3D fotoğraflı kart ızgarası, nadirlik rengi ve toplam sayılar. Madenler sandık/varillerden çıktıkça `oreSeen` ile kalıcı olarak kaydedilir.

## v26 — Çarpışma, harita, VIP kargo, işçi kaptanlar ve ekstralar

- **Gerçek kıyı çarpışması:** `bakeIslandShore(I)` her ada için 72 yönde `islandH()≈0.15` kıyı hattını üretir (`I.shore`). Çarpışma artık baş/orta/kıç **3 probe** ile bu eğriye göre itilir; iskele kapsülü `4.5 + B/2` (gemi kirişi) olarak düzeltildi, yanaşma alanında (`dock.r`) devre dışı. Hasar eşiği 5.5 m/s'ye çıkarıldı, teğetsel kayma eklendi → boş suya çarpma/hasar bitti.
- **Harita büyütüldü:** adalar `520–2720` birime yayıldı; limanlar kademeli (150 / 780–1100 / 1500–2100). `MAP_BASE 7600`, `MAP_LIMIT 4600`, minimap `W/6200`, hazine/balık dağılımı ve `RENDER_DIST` (1700 / 2800) büyütüldü.
- **VIP kargo + süreli sözleşme:** her limanda %8 (+itibar) VIP iş; tek paket, 2.500–4.500 ₺. Tüm işlerde `⏱ saat` süresi var; zamanında teslim +%25 (VIP +%50), gecikme %40 kesinti.
- **Liman itibarı:** teslimat sayısına göre Lv 0–3 (`harborRep`); VIP şansı +%2/Lv, ödül +%5/Lv. Liman ekranında gösterilir.
- **Turbo cooldown + bar:** `BOOST_CD [0,10,9,8]`; saniye yazısı kaldırıldı, altın/kırmızı/yeşil bar (`#boostFill`).
- **İşçi kaptanlar:** Mağaza → **👷 İşçi Kaptanlar**. 3 kademe (60.000 / 115.000 / 190.000 ₺; maaş 900 / 1.600 / 2.600 ₺/gün; hız %40/55/68). Her kademe için 3D kaptan modeli + özellik paneli. MAX 3. Limanlar arası 1'er paket taşır, haritada 👷. Maaş her gece 00:00'da ödenir; para yetmezse kasa eksiye düşer (kırmızı) ve gelir gelince otomatik kapanır.
- **Günlük balık turnuvası:** HUD'da `Turnuva 0/5`; hedefe ulaşınca kasa ödülü.
- **Harita rota + filtreler:** haritaya tıkla → waypoint + mesafe/ETA çizgisi (kargo varsa otomatik kargo rotası); sağ tık temizler. Liman/Kargo/Hazine/Balık/İşçi katman düğmeleri.
- **Fırtına kuralı:** fırtınada **15 knot altı** seyreden gemi hasar almaz; `#stormWarn` balık panelinin üstünde kalıcı uyarı verir (toast değil). 15 knot üstünde hasar riski yazar.
- **Dalga etkisi:** dalga/fırtına hızı düşürür (dalgaya karşı daha fazla), kamera sarsıntısı korunur.
- **Liman ambiyansı:** rıhtıma yaklaşınca sentezlenmiş lap sesi + ara sıra martı çığlığı; ek ses dosyası yok.

## v27 — Panel düzeni, işçi AI ve kaptan fiyatları

- **Bildirim merkezi** butonu sol üstte **balık panelinin sağına** taşındı (`left:286px; top:12px`). HUD'daki eski işçi paneli tamamen kaldırıldı; işçi durumları artık **ESC menüsünün sağ tarafında** (`#menuWorkerPanel`).
- **İşçi teslimat bildirimi:** her teslimatta sağ üstten başarım kartı gibi 👷 bildirimi gelir, ~3.3 sn sonra kaybolur (`#workerPop`, `showWorkerPop`).
- **İşçi AI:**
  - Adaların gerçek kıyı hattına (`shoreAt`) göre **yönlendirme + sert itme** → adaların üstünden geçmiyor.
  - Liman kapasitesi: hedef iskelede başka işçi yükleme yapıyorsa veya daha yakınsa, diğerleri **85 m geride kuyrukta** bekliyor.
  - İşçi–işçi ayrışması (`workerSeparate`, 17 m) ve oyuncu gemisiyle itme → iç içe geçmiyorlar.
  - Oyuncu işçi gemisine çarparsa **gövde hasarı alır** ve geminin içinden geçemez.
- **Kaptan fiyatları/kademeleri:** Çırak **42.000** · Tecrübeli **75.000** · Usta **100.000** · **Sürat Kaptanı 150.000** (sürat teknesi, hız etiketi ×2 / katsayı 0.80, maaş 4.000 ₺). MAX işçi sayısı 3.

- **İz/köpük:** hıza göre büyüyen V izi + kıç köpük şeridi.
- **Bildirim merkezi:** sol altta 📜 düğmesi + okunmamış rozeti; gürültülü toast'lar (hava, fener, bölge, fanus, boya, kayıt vb.) artık yalnız günlüğe yazılıyor. "Yeterli paran yok", balık yavaşla/sürü yok, harita yok, yanaşma yavaşla, gövde ağır hasar uyarıları throttle edildi.

- **1. şahıs kamera dümende:** `HELM_POINTS` tablosu her geminin dümen/köprü noktasını (`x`, `z`, göz yüksekliği `e`) tanımlar. FPS modunda imleç `requestPointerLock` ile ekran ortasında kilitlenir (`#fpsAim` nişangâhı), fare doğrudan bakışı döndürür ve görüş açısı 78°'dir. `C` ile açılır/kapanır, ESC kilidi bırakıp 3. şahsa döner.
- **İlk girişte "Dünya Oluştur":** hiç dünya yokken ana menüde "Oyuna Başla" ve "Dünyalar" gizlenir; yerine tek **🧭 Dünya Oluştur** düğmesi gelir (`syncMenuWorldButtons`).


- **Kayan yıldız (meteor):** kaldırıldı.

## Kontrol

Node.js kuruluysa proje kökünde `node --check script.js` ve `node --check model-details.js` komutları sözdizimini kontrol eder. Görsel kontrol için oyunu HTTP üzerinden açıp gemi/ekipman mağazasındaki önizlemeleri, boya değişimini ve sandık açılmasını inceleyin.

> ⛔ **FOTOĞRAFLI / EKRAN GÖRÜNTÜLÜ TEST YAPMA.** Bu projede otomatik screenshot veya Playwright tabanlı foto testi üretilmez; repo kökünde `_shot_*.png`, geçici `_t*.mjs` / test HTML dosyaları bırakılmaz ve README'ye fotoğraflı test sonucu eklenmez. Doğrulama yalnızca `node --check` (sözdizimi) ve tarayıcıda manuel/görsel inceleme ile yapılır. Kod bittiğinde ek doğrulama için fotoğraf testi çalıştırma.

## Grafik ayarları & performans

Menü → **Ayarlar → Grafikler** bölümündeki ayarlar `localStorage`'a (`acikdeniz_settings_v1`) kaydedilir ve seçim anında uygulanır (ses ve kontrol ayarları aynı kayıtta tutulur):

- **Grafik Kalitesi** (Düşük/Orta/Yüksek): gölgeler (yalnızca yüksek), yağmur parçacık üst sınırı, balık sürüsü, martı ve yunus sayısı, dümen izi/köpük parçacık oranı, gemi süs detayları, deniz örgüsü yoğunluğu ve görüş mesafesi tavanını birlikte ayarlar.
- **Çözünürlük Ölçeği** (%50–%125): `renderer.setPixelRatio` üzerinden çizim çözünürlüğünü ölçekler (en büyük GPU kazancı).
- **Kenar Yumuşatma (AA)**: antialias yalnızca WebGL bağlamı kurulurken verilebildiği için renderer yeniden kurulur; tuval olayları yeni tuvale yeniden bağlanır, eski bağlam `forceContextLoss()` ile bırakılır.
- **Deniz Detayı**: su shader'ındaki `uDetail` üniformu (dalga/dalgalanma detay katmanı) açık/kapalı.
- **Görüş Mesafesi**: `RENDER_DIST` + sis yoğunluğu (ada ve hazine görünürlüğü bu değere bağlı).
- **FPS Sınırı** (30 / 60 / 120 / Sınırsız): kare hızı üst sınırı; 120–144 Hz ekranlarda simülasyonun 2× çalışmasını engeller (SETTINGS.fpsCap; ana döngüde biriken gerçek süre ile fazla kareler atlanır). Ayrıca **sekme arka plandayken** (document.hidden) simülasyon ve render tamamen durur.
- **FPS Sayacı**: HUD'un alt-orta kısmında küçük bir rozet açar (menü açıkken de görünür → ayarın etkisi anında izlenir). Rozet ayrıca kare süresini ve `çizilen/kayıtlı` nesne sayısını yazar → culling'in (void sistemi) etkisi anlık izlenebilir.

Kare başına CPU maliyeti düşük tutulur:

- **HUD** 20 Hz (düşükte 10 Hz) güncellenir; DOM'a yalnız **değer değişince** yazılır (hudText / hudCss önbelleği), minimap 10 Hz, pusula yalnız yön/rüzgâr değişince çizilir, liman/hazine/harita taraması 4 Hz'de yapılır, envanter balık sayısı yalnız envanter uzunluğu değişince hesaplanır.
- **Menü / duraklatma** (menuOpen) sırasında HUD, iz-köpük doğurma, balık matrisleri, hazine animasyonu, yağmur, balıkçılık, av modu ve görev taraması atlanır; ortam, gemi salınımı, martı/yunus ve önizleme çalışmaya devam eder.
- **Yelken** vertex deformasyonu 30 Hz (normalleri ~10 Hz); **yağmur** (6000 çizgi) ve **balık sürüleri** 30 Hz; ışık/sis/renk üniformaları 30 Hz güncellenir.
- **Parçacık sistemleri** yalnız canlı indeksler üzerinde döner (O(canlı); boş slotlar taranmaz) ve ölen kayıtlar listeden çıkarılır.
- **Gölge haritası** 2 karede bir tazelenir (sunLight.shadow.autoUpdate = false); çözünürlük ölçeği %100'ün altındaysa 512'lik harita kullanılır.
- Başarım kontrolü ~0.4 sn'de bir, saat yalnız dakika değişince yazılır; otomatik kayıt 60 sn'de bir **boşta** (requestIdleCallback) çalışır → kare takılması olmaz.

Eşya etkileri (radar/sonar/hız/gövde/satış/tamir) satın alma anında canlı okunur; ayrıca HUD paneli yoktur.

### Kalite profilleri, dinamik çözünürlük ve performans paneli (v30)

Grafik ayarlarına **Kalite Profili** eklendi (`GFX_PROFILES`, `applyGfxProfile`): **Yüksek Performans** (verimli render, görsel kalite korunur), **Dahili GPU** (entegre GPU'da gereksiz GPU/CPU yükünü azaltır — düşük kalite DEMEK DEĞİLDİR; tüm güneş/ay efektleri açık kalır), **Ultra Görsel**, **Özel**. Bir bireysel ayar değiştirilince profil otomatik «Özel»e düşer → kullanıcı kontrolü korunur.

- **Donanım algılama** (`detectHardware`): `WEBGL_debug_renderer_info` ile gerçek GPU adı, WebGL2 ve `MAX_TEXTURE_SIZE` okunur. İlk açılışta (kayıtlı ayar yoksa) `initAutoProfile` uygun profili seçer; mevcut kullanıcının kayıtlı ayarlarına dokunulmaz. «🔍 Donanıma Göre Optimize Et» düğmesi algılamayı elle tetikler.
- **Dinamik çözünürlük** (`updateDynamicRes` + `DYN`): `renderer.setPixelRatio` başlangıçta tam (×1.0). Yalnız FPS uzun süre (<45) düşük VE darboğaz GPU ise (CPU payı kare süresinin <%55'i) 0.05 adımlarla iner (en çok %60); FPS >57 olunca yavaşça geri çıkar. Cooldown salınımı önler. 30/50 FPS sınırında devre dışı. Artık **profil bağımsızdır** (hiçbir kalite profili zorlamaz, varsayılan **KAPALI**); kullanıcı Ayarlar → Performans → "Dinamik Çözünürlük" ile kendisi açar. post-processing (`resizeAtmosphere`) da ölçeklenir.
- **Performans paneli** (`#perfPanel`, varsayılan KAPALI, 2 Hz): anlık/ortalama FPS, **1% low**, kare süresi, **CPU ana iş parçacığı süresi**, draw call, üçgen, görünür/kayıtlı nesne, aktif parçacık, doku/geometri, render çözünürlüğü + pixel ratio, dinamik ölçek, aktif post-process pass sayısı, JS heap (destekleniyorsa). Veriler `renderer.info`'dan (`autoReset=false; kare başına bir kez reset`) ve `CULL`'dan gelir.
- **CPU hot-path**: `updateShip` ada çarpışmasında **geniş-faz** erken çıkış (`I.broadR` = ada merkezinden kıyıya/iskele ucuna en büyük uzaklık → iskele ucu asla atlanmaz), paylaşımlı `SHIP_PROBES` sabiti, bayrak deformasyonu 30 Hz (buffer yüklemesi ↓); işçi AI'da kare başına `filter/some` tahsisi kaldırıldı. **WebGL context-loss/restore** dinleyicileri eklendi (sürücü sıfırlamasında oyun donmaz).

### AMD FSR 1 görüntü yükseltme (v1.58.00)

Ayarlar → **Grafik → ⚡ Performans → Görüntü Yükseltme (FSR)**. Ayar `localStorage`'a (`acikdeniz_settings_v1` → `fsr`, `fsrMode`, `fsrScale`, `fsrSharpness`) kaydedilir; **varsayılan KAPALI** ve kapalıyken render yolu/o çözünürlükleri birebir eskisi gibidir.

| Mod | Render Scale | İç çözünürlük oranı |
| --- | --- | --- |
| FSR Quality | %77 | ≈ 1.30× (en yüksek iç çözünürlük) |
| FSR Balanced | %67 | ≈ 1.50× |
| FSR Performance | %59 | ≈ 1.70× |
| FSR Ultra Performance | %50 | 2.00× (en düşük iç çözünürlük) |
| Custom | %50–%100 (slider) | elle |

> AMD FSR 1'in standart oranları 1.5× / 1.7× / 2.0× / 3.0×'tir; bu projede render scale **%50'nin altına inmeyeceği** için modlar %50–%100 aralığına eşlenmiştir (Ultra Performance 3× yerine 2×'tir). Custom slider %50–%100 arasıdır.

- **Keskinlik (RCAS) %0–%100**: EASU sonrası RCAS gücü (`con.x = exp2(-stops)` ile aynı anlamda 0..1 ölçek; %100 = AMD'nin izin verdiği en yüksek keskinlik, 0 stop). %0'da RCAS tamamen atlanır → ara hedef oluşturulmaz, tek pass çalışır.
- **Algoritma (`fsr-upscale.js`)**: AMD FidelityFX FSR 1 (`ffx_fsr1.h` v1.20210629, MIT) 32-bit float (non-packed) varyantının GLSL ES 1.00 uyarlamasıdır:
  - **EASU** — `FsrEasuCon` sabitleri CPU'da hesaplanır; 12-tap çekirdek (b,c,e,f,g,h,i,j,k,l,n,o), gradyan yönü/uzunluk birikimi (`FsrEasuSetF`), negatif loblu Lanczos2 benzeri ağırlıklar (`FsrEasuTapF`), 4 komşu min/max dering. Resmi GLSL yolu `textureGather` (WebGL2/GLSL ES 3.00) kullanır; WebGL1 uyumluluğu için gather'ın okuduğu texeller **tam texel merkezinden 12 `texture2D`** ile örneklenir (matematiksel olarak eşdeğer).
  - **RCAS** — `FsrRcasF` 5-tap komşuluk (b,d,e,f,h), çember min/max sınırlayıcıları, `FSR_RCAS_LIMIT = 0.1875`. `FSR_RCAS_DENOISE` kapalıdır (AMD varsayılanı).
  - AMD'nin yaklaşık `rcp/rsqrt` fonksiyonları yerine tam hassasiyetli karşılıkları kullanılır; 0'a yakın paydalar için güvenli kırpma vardır (siyah/beyaz bölgelerde NaN oluşmaz).
- **Zincir sırası**: `RenderPass → SSAO → Bloom → GodRays → LensFlare → ColorGrade → SMAA → OutputPass (ACES + sRGB) → FsrEasuRcasPass`. EASU girdisi **perceptual** (ton eşlenmiş + sRGB kodlanmış) düşük çözünürlüklü görüntüdür — AMD FSR 1 akışıyla aynıdır. `FsrEasuRcasPass` zincirin son pass'idir ve `renderer.setRenderTarget(null)` ile doğrudan tuvalin tam (çıktı) çözünürlüğüne yazar.
- **Çözünürlük ayrımı**: Tuval/çıktı `renderer.setPixelRatio` (çözünürlük ölçeği, kalite profili, dinamik çözünürlük, menü çarpanı — hepsi aynen işler) **değişmez**; yalnız composer iç zinciri `rendererPR × fsrScale` ile düşülür (`resizeAtmosphere`, `buildAtmosphere`). HUD/menüler DOM katmanıdır → her zaman native çözünürlükte ve etkilenmez; fare/raycast/oyun mantığı tuval boyutundan bağımsız çalıştığından etkilenmez.
- **GPU/bellek**: Sahne + post-process piksel maliyeti `scale²` kadar düşer (Quality ≈ %59, Performance ≈ %35, Ultra Performance = %25). Ek maliyet yalnız tam çözünürlükte 12-tap EASU (+ keskinlik açıksa 5-tap RCAS) pass'idir. RCAS ara hedefi tek bir RGBA8 dokusudur (1080p'de ≈ 8 MB), yalnız RCAS açıkken oluşturulur/boyut değişince yeniden kullanılır ve upscaling kapanınca `releaseIntermediate()` ile bırakılır. FSR kapalıyken pass `enabled = false` olduğu için EffectComposer onu hiç render etmez → **sıfır ek maliyet**.
- **Parçacıklar**: `onFov()` içindeki `ptScale` (gl_PointSize ölçeği) FSR açıkken sahnenin **iç** yüksekliğine göre hesaplanır; parçacık boyutları ekranda değişmez.
- **Ultra Performans + FSR**: `profile === 'ultraperf'` iken FSR açıksa doğrudan render yerine minimal composer (RenderPass + OutputPass + FSR) kullanılır; diğer tüm pass'ler ayarlarla kapalıdır.
- **Kapsam / sınırlamalar**:
  - FSR yalnız ana dünya yolu (`renderAtmosphere`) içinde çalışır. Ana menüdeki arka plan (menü performansı için doğrudan render), harita/mini oyun (şeffaf tuval), liman (ana dünya çizilmez) ve ayrı renderer kullanan mini görüntüleyiciler FSR kullanmaz (eskisi gibi).
  - Composer kurulamazsa (`atmo === null`) oyun doğrudan render'a düşer, FSR sessizce devre dışı kalır (fallback).
  - WebGL1'de composer'ın HalfFloat hedefleri yine `OES_texture_half_float` (+linear) gerektirir; bu, mevcut HDR post-processing'in ön koşuludur. Shader'lar WebGL1 ve WebGL2'de derlenir/çalışır (Chromium'da her iki bağlamda doğrulandı).
  - RCAS ara hedefi 8-bit'tir (bellek dostu); RCAS sonrası değerler [0,1]'e kırpılır.
  - Ölçüm notu: Bu geliştirme ortamında gerçek GPU yoktur (yalnız yazılım WebGL / SwiftShader); FPS kazancı hedef donanımda (ör. Intel UHD) ayrıca ölçülmelidir. Beklenen kazanç pixel-bound sahnelerde iç çözünürlük oranının karesi kadardır (Quality ~%59, Performance ~%35, Ultra Performans %25 piksel işi) + EASU/RCAS pass maliyeti.
  - Tanılama: konsoldan `__fsrDiag()` → `{ enabled, active, passEnabled, mode, scale, sharpness, info, canvas, internal }`; Performans Paneli'nde "Yükseltme (FSR)" satırı iç → çıktı çözünürlüğü gösterir.

### Görünürlük (void) sistemi — `CULL`

Adalar, hazineler, yunuslar, martılar ve balık sürüleri **tek bir görünürlük kayıt defterinden** geçer. Her karede yalnızca **bir** frustum hesabı yapılır ve her nesne için sırayla şu üç eleme uygulanır:

1. **Kamera arkası** — nesnenin kapsül küresi tamamen kameranın arkasında kalıyorsa (void),
2. **Görüş konisi** — küre frustum ile kesişmiyorsa,
3. **Mesafe** — `RENDER_DIST` (harita hazineleri için 170 m) dışındaysa.

Görünmeyen nesne `visible = false` olur; three.js alt ağacı hiç ziyaret etmez (draw call + matris maliyeti sıfır), ayrıca hazine salınımı, martı kanat çırpma, balık matrisleri gibi kare başına animasyon hesapları da atlanır. Balık sürüleri `InstancedMesh` olduğu için görünmeyen sürülerin örnekleri sıfır ölçeğe çekilir; hiç görünür sürü yoksa mesh tümden çizilmez.

Yeni bir dünya nesnesi eklerken:

```js
CULL.add(obj, { cy: 8, r: 12, range: () => RENDER_DIST * 0.7, tag: 'treasure' }); // kaydet
CULL.enable(obj, false);   // oyun içi koşul (hava durumu, kalite limiti)
CULL.hide(obj);            // kalıcı gizle (toplanan hazine)
CULL.drop(obj);            // sahneden kalkan nesneyi kayıttan düşür
```

`cy` = nesne konumuna göre dikey merkez kayması, `r` = kapsül yarıçapı, `range` = kameraya maksimum yatay uzaklık. Değerler `script.js` içindeki `CULL` bloğunda tanımlıdır.

## Son güncellemeler (v29)

- **Turbo barı düzeltildi:** cooldown bitince bar yeniden **yeşil (HAZIR)** olur (önceden kırmızı kalıyordu).
- **Gemi başına gövde:** her geminin gövde durumu kendine aittir; gemi değiştirince veya yeni gemi alınca önceki geminin hasarı **taşınmaz** (`shipHull`, `hullMaxOf`).
- **Hasar görselleri:** çarpmada çarpma noktasında gövde **içe göçer + kararır** (`dentHull` / `collisionDent`); fırtınada **yelkenler yırtılır** (`tearSail`). **Yelkensiz (motorlu) gemiler fırtınada hasar almaz.** Hasar büyüdükçe göçme/yırtılma artar.
- **Limanda süreli tamir:** tamir artık anında değil; **çekiç animasyonu** eşliğinde sürer, üstte «Gemi tamir ediliyor…» yazar, bitince göçme/yırtıklar giderilir (`repairJob`, `startRepairHammer`, `updateRepair`).
- **Sandbox paneli:** sandbox dünyasında sağ altta **hava durumu**, **saat** ve **model ekleme** (gemi/sandık/varil) kontrolleri (`#sandboxPanel`, `sbSpawn`, `updateSandbox`).
- **Minimap sadeleşti:** yalnız **adalar + balık sürüleri** (+ oyuncu oku). Liman/hazine/X işareti/işçi burada gösterilmez → büyük harita gerekir.

## v30 — Sandbox menüsü, tamir ekranı, hasar görselleri

- **Hasar görselleri KALDIRILDI:** gövde göçmesi ve yelken yırtılması (vertex deformasyonu) artık yok; hasar yalnızca sayısal (`ship.hull`) tutulur. Yelkensiz gemilerin fırtınada hasar almaması korunur.
- **Gemi tamir ekranı:** limanda tamir başlatılınca arka plan kararır; ekranda **beyaz çekiç + beyaz gemi animasyonu** ve büyük **«Gemi Tamir Ediliyor»** yazısı, yanında **ilerleme %** ve **kalan süre** görünür (`#repairOverlay`, `updateRepair`). Süre hasarla orantılıdır (1.5–15 sn). 3D çekiç kaldırıldı.
- **Sandbox menüsü (🧪 düğmesiyle aç/kapa):** zaman ileri/geri, **zaman hızlandır/yavaşlat** (×0.25–×10), **zaman durdur/devam**, hava durumu, gemi hızı (×0.25–×6), gemi dayanıklılık (±30), anında tamir, tüm yükseltmeler, tüm olta/kürek/eşya, tüm gemiler, envantere rastgele eşya ekle/boşalt, limanlar arası teleport ve dünyayı sıfırlama.
- **Spawn:** gemi, varil, balık ve **nadirlik seçilebilir hazine** (Sıradan/Nadir/Efsanevi/Mitik); «Sahneyi Temizle» doğan modelleri kaldırır (`sbSpawn`, `sbSpawnFish`, `sbSpawnChest`, `sbClear`).
## v31 — Çok Oyunculu (Multiplayer)

Aynı odadaki kaptanlar birbirinin gemisini gerçek zamanlı görür. Oyun fiziği/ekonomi her istemcide çalışır; küçük bir **WebSocket relay sunucusu** (`server.js`) yalnız gemi durumlarını (konum / yön / hız / gemi tipi) aktarır.

- **İstemci:** `multiplayer.js` — diğer oyuncuların gemilerini `cloneNoLights(getModel(idx).group)` ile sahneye **hayalet gemi** olarak ekler, 12 Hz'de kendi durumunu yollar, gelen durumları yumuşak interpolasyonla çizer ve dalgaya oturtur. Gemilerin üstünde **isim etiketi** (`THREE.Sprite`, Canvas doku) bulunur.
- **Sunucu:** `server.js` — oda tabanlı relay. `join`, `state`, `ship`, `chat`, `horn` mesajlarını işler; `welcome` / `join` / `leave` / `state` yayınlar. Ölü bağlantılar 30 sn'de bir ping ile temizlenir.

### Kurulum & çalıştırma
1. `npm install` — yalnızca `ws` bağımlılığını kurar.
2. `npm start` — sunucu `ws://localhost:8080` üzerinde açılır (`PORT` ortam değişkeniyle değiştirilebilir).
3. Oyunu ayrı bir statik sunucuyla aç (VS Code Live Server vb.).
4. Menü → **🌐 Çok Oyunculu** → kaptan adı + oda adı + sunucu adresi → **Bağlan**.

### Aynı dünyada oynamak
- Herkes **aynı dünya tohumunda** olmalıdır. Oda tohumunu **odaya ilk katılan** belirler ve sunucu bunu yeni gelenlere bildirir.
- Tohumlar farklıysa panelde uyarı ve **🌍 Oda Dünyasını Yükle** düğmesi görünür; düğme senin dünyanı oda tohumuna göre yeniden kurar (adalar/hazineler yeni tohuma göre dağıtılır, gemi güvenli açık suya alınır).
- **LAN:** arkadaşların `ws://<BILGISAYAR_IP>:8080` yazmalı (örn. `ws://192.168.1.10:8080`). İşletim sistemi güvenlik duvarında 8080 portunu açmayı unutma.

### Protokol (JSON)
- İstemci → Sunucu: `{t:'join', room, name, seed, ship}`, `{t:'state', x, z, th, v, hull, ship}`, `{t:'ship', ship}`, `{t:'chat', msg}`, `{t:'horn'}`.
- Sunucu → İstemci: `{t:'welcome', id, seed, players}`, `{t:'join', id, name, ship}`, `{t:'leave', id}`, `{t:'state', id, name, x, z, th, v, hull, ship}`, `{t:'chat', id, name, msg}`, `{t:'horn', id}`.

### Özellikler & sınırlamalar
- Diğer gemiler **hayalet**tir: içinden geçilir, fiziksel çarpışma / ortak ekonomi / ticaret yoktur.
- Gemi **tipi** senkronize edilir; boya/yükseltmeler senkronize edilmez.
- Uzun süre veri gelmeyen (sekme arka plandayken vb.) gemiler gizlenir, veri gelince tekrar görünür; odadan çıkış sunucunun `leave` mesajıyla temizlenir.
- Sohbet ve **korna** (`H`) odadaki herkese iletilir.
- **Kontrol:** Değişiklikten sonra `node --check multiplayer.js`, `node --check server.js` ve `node --check script.js` ile sözdizimi doğrulanabilir.
## v32 — Multiplayer v2: Dünya tabanlı paylaşım + şifre + oyun içi sohbet

Önceki "oda adı" modeli yerine **dünya tabanlı** akış:

- **Paylaş (host):** Dünya kartındaki **🌐** butonu ya da oluşturma ekranındaki **🌐 Oluştur & Paylaş** → o dünya açılır, Çok Oyunculu paneli gelir. "📤 Bu Dünyayı Paylaş ve Bekle" ile dünya sunucuda bir oda olarak açılır (şifre alanı boşsa şifresiz). Host oyuncu bekler; katılanlar gemileriyle görünür.
- **Katıl:** Menü → 🌐 Çok Oyunculu → **Sunucu Adresi** (ör. `wss://gemi-simulator.onrender.com`) → **Bağlan**. Sunucudaki **paylaşılan dünyalar listelenir** (ad, kaptan sayısı, 🔒/🔓). Bir dünya seç, **Oyuncu İsmi + Şifre** gir, **🎮 Dünyaya Bağlan**.
- **Dünya hizası:** Katılınca yerel dünya host'un tohumuna göre hizalanır: aynı tohumlu yerel dünya varsa ona geçilir, yoksa `(MP)` adlı yeni dünya oluşturulur. (Dünya sayısı sınırı v1.51.02'de kaldırıldı; kayıtlar localStorage bütçesiyle budanır.)
- **Şifre:** Oda şifresi sunucuda tutulur; yanlış şifre reddedilir (`badpass`). Host ayrılırsa oda kapanır ve konuklara `hostgone` gider.
- **Oyun içi sohbet:** Bağlıyken ekranın **sol ortasında** sohbet paneli (`#mpChatHud`) çıkar; Enter ile gönderilir, boşlukta tıklayıp yazılır. Panel içinde de bir sohbet kutusu vardır. `H` kornası odadaki herkese iletilir.
- **Sunucu protokolü:**
  - İstemci → Sunucu: `{t:'list'}`, `{t:'hostworld', worldId, worldName, seed, password, name, ship}`, `{t:'joinworld', worldId, password, name, ship}`, `{t:'state'|'ship'|'chat'|'horn'|'leave'}`
  - Sunucu → İstemci: `{t:'worlds', worlds[]}`, `{t:'welcome', id, worldId, worldName, seed, youAreHost, players[]}`, `{t:'join'|'leave'|'hostgone'|'error'|'state'|'chat'|'horn'}`
- **Not:** `server.js` değişti → Render'da **yeniden deploy** gerekir (GitHub push + Render auto-deploy). Oyun Netlify'da, relay Render'da kalır; panelde sadece `wss://` adresini bir kez girmen yeter.
## v35 — Köpek balığı mücadelesi (yeni mini oyun) + envanter görseli düzeltmesi

- **Hata düzeltmesi (envanter çökmesi):** Köpek balığı ödülü envantere `{t:'fish', name:'Köpek Balığı'}` olarak ekleniyordu ama tür `FISH` tablosunda yoktu → envanter kartı görseli üretilirken `buildFishModel(undefined)` çağrılıp **`Cannot read properties of undefined (reading 'len')`** hatası veriyordu. Çözüm:
  - `FISH` tablosuna **Köpek Balığı** eklendi (`value:2600`, `r:3`) ve `special:'shark'` ile işaretlendi. `special` türler normal olta rulosunda (`rollFish`) ve sandbox'ta rastgele çıkmaz — yalnız mücadele kazanılınca gelir; buna karşılık **balık defteri, envanter kartı ve limanda satış** bu tabloyu kullandığı için artık sorunsuz çalışır.
  - `buildFishModel(f)` artık `f` yoksa **jenerik balık** üretir, `buildOreModel(o)` da `ORES[0]`a düşer; `getPhoto()` model kurulumu hata verirse kartta **yer tutucu görsel** gösterir (kart boş kalmaz, konsol `console.warn` ile uyarır).
- **Köpek balığı 3D modeli (`makeSharkModel`):** torpido gövde + basık baş/burun, büyük üçgen sırt yüzgeci, ikinci sırt yüzgeci, heteroserkal (üst lop büyük) çatal kuyruk, geriye süpürülmüş göğüs yüzgeçleri, 4 solungaç yarığı, dişli ağız ve gözler. Envanter kartı, balık defteri ve 3D önizlemede kullanılır.
- **Mini oyun (`startSharkGame`) — “DIRECTION CHALLENGE” (v36):** eski “hızlı tıkla / yeşil bara bas” mekaniği tamamen kaldırıldı, yerine **yön mücadelesi** geldi. Ödül, ekonomi, olta dayanıklılığı ve kırılma sistemi **aynı** bırakıldı; yalnızca oynanış değişti.
  - Ekranın ortasında **büyük yön tuşları** (W üstte; A · S · D altta) ve üstünde **kombinasyon rozetleri** vardır. Girdi: `WASD` **veya** `↑ ← ↓ →` ya da ekrandaki tuşlara dokunma.
  - **20 tur:** tuş sayısı tur ilerledikçe artar → `SK_LEN = [1,2,2,3,3,3,4,4,4,5,5,5,6,6,6,7,7,7,8,8]`. **20. tur FİNAL’dir:** dört yönün tamamını içeren **8 tuşluk** özel kombinasyon (altın rozetler + “🔥 FİNAL TUR” mesajı). Kombinasyonlar her mücadelede rastgele üretilir; üst üste aynı yön gelmez.
  - **Görsel geri bildirim:** doğru basışta tuş **yeşil** parlar ve rozet dolar, yanlış basışta **kırmızı** efekt + tuş takımı sarsılır. Sıradaki tuş **nabız animasyonuyla** parlar; kombinasyon ilerlemesi rozetlerde `done / now` sınıflarıyla gösterilir.
  - **Zorluk:** `tLimit = max(1.7, (1.7 + 0.85·tuşSayısı) · (1 − 0.035·(tur−1)) · (1 − 0.04·kalite))` → tuş sayısı artar, süre kısalır. Tur başında 0.62 sn “HAZIR” beklemesi vardır (sayaç o an durur).
  - **Ceza / kırılma:** yanlış tuş veya süre dolması olta dayanıklılığını `ceil(başlangıç / 4)` kadar düşürür (4 hatalı hamlede olta gider) ve aynı tur **yeni rastgele kombinasyonla** tekrar başlar; dayanıklılık kaybı anında kaydedilir. Dayanıklılık **0** olunca mevcut kırılma sistemi çalışır (`rodDur[rod]=0` → “olta KIRILDI” bildirimi + mağaza yenileme). **20 turun tamamı** geçilirse mevcut ödül sistemi işler (`2600 + kalite·700 ₺`, `caught` defteri, başarımlar, kayıt).
  - HUD: `TUR x/20`, 20 aşamalı ilerleme göstergesi, **OLTA dayanıklılık çubuğu** (`kalan/başlangıç`), geri sayım çubuğu + saniye, mesaj satırı ve “Bırak (olta kırılır)” düğmesi. Mücadele açıkken oyun tuşları devre dışıdır (`if (sharkG) return;`); mini oyunun `keydown` dinleyicisi **capture** fazında çalışır.

---

## Geliştirici Araçları (`tools/`)

| Araç | Komut | Ne yapar |
| --- | --- | --- |
| **Kart/model fotoğrafları** | `node tools/generate-photos.mjs` | Tüm PNG'leri üretir: gemi (`ship*`), Astra nesne (`astra.*`), eski nesne (`legacy.*`) + `assets/photos/manifest.json`. Her fotoğraf terminale yazılır. |
| **Sadece gemi fotoğrafları** | `node tools/regen-ship-photos.mjs` | `ship*` + `shipLegacy*` PNG'lerini yeniler. |
| **Filo GLB derleyici** | `node tools/build-fleet-glb.mjs [id ...]` | `tools/fleet-forge.js` (gemilerin tek kaynağı) → 23 gemi GLB'si + manifest istatistikleri. Tarayıcı sayfası betiğin içindedir, ayrı HTML yok. |
| **GLB araç kutusu (tek dosya)** | `node tools/glb-preview.mjs serve`<br>`node tools/glb-preview.mjs shot cikti.png "a.glb,b.glb" [view] [kolon] [hucre]`<br>`node tools/glb-preview.mjs inspect a.glb` | Modeli tarayıcıda önizler / PNG çeker / içerik (ölçü, mesh, materyal, animasyon, düğümler) döker. |
| **Statik dev sunucusu** | `node tools/serve.mjs 8080` | Projeyi `.glb` MIME desteğiyle yayınlar. |
| **Arayüz smoke testi** | `node tools/gui-test.mjs [--shots]` | Menü/panelleri başsız tarayıcıda gezer, OK/FAIL raporlar. |
| **Menü ekran görüntüsü** | `node tools/menu-shot.mjs` | Ana menünün ekran görüntüsünü alır. |
| **Favicon üretici** | `node tools/make-favicon.mjs` | `favicon.svg` → `favicon.png` (180×180). |
| **GLB dekor tanılama** | `node tools/glb-inspect.mjs` | Çalışan oyunun GLB dekor geometrisini raporlar (önce `serve.mjs`). |
| *(eski, kullanılmıyor)* | `tools/build-glb-assets.mjs`, `tools/build-glb-assets2.mjs` | Kenney kit builder'ları: manifesti sıfırlar → **çalıştırmayın** (dosya başındaki uyarıya bakın). |

Ortak gereksinim: `npm install` + `npx playwright install chromium` (fotoğraf, filo derleme, GLB önizleme/ekran görüntüsü ve test araçları için).

