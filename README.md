# Lazer kazıma kontrol paneli (web arayüzü) · v0.3

GRBL 1.1 tabanlı CNC lazer kazıma makinesi için tarayıcıda çalışan kontrol arayüzü. Kurulum gerektirmez; saf HTML/CSS/JavaScript.

## Çalıştırma
- **Windows (önerilen):** Klasördeki `baslat.bat` dosyasına çift tıklayın. Yerel bir sunucu açılır (`http://localhost:8765`) ve uygulama Chrome ya da Edge'de kendi penceresinde başlar. Kurulum gerekmez. Ayrıntılar: `KURULUM.md`.
- **Elle:** `npx serve .` veya `python -m http.server` ile `http://localhost` üzerinden açın. Web Serial yalnızca Chrome/Edge'de ve güvenli adreste (`localhost`, `https`) çalışır.
- **Donanımsız test:** Bağlantı türü "Simülatör".
- **Ortak ayarlar:** `js/ayarlar.js` dosyasındaki değerler her bilgisayarda varsayılan olarak gelir. Ayarlar penceresindeki "Varsayılanlara dön" bu değerlere döndürür.

## Özellikler
| Alan | İçerik |
|---|---|
| Bağlantı | Web Serial, baud seçimi, karşılama mesajı gelmezse otomatik soft reset, `$$` ile ayarları okuma ($130/$131 çalışma alanı, $30 maks güç) |
| Hareket | X/Y 8 yönlü jog (Z ekseni yok), adım 0.1/1/10/50 mm, klavye ok tuşları, `$H`, `$X`, iş sıfırı (`G10 L20 P1`), sıfıra git |
| Override | İlerleme ve lazer gücü %10 adımlı anlık ayar (0x90–0x9B) |
| G-code üretimi | Görsel → raster (dithering / eşikleme / gri tonlama, çift yönlü tarama, M4 dinamik güç); SVG → vektör kontur (dönüşümler dahil, RDP sadeleştirme, en yakın komşu sıralama, çoklu geçiş); hazır G-code yükleme |
| Görsel hazırlama | Yüklenen görsel için ayrı pencere: otomatik seviye ve keskinleştirme (fotoğraflar için), Jarvis / Floyd–Steinberg / Atkinson dithering (serpantin tarama), kenardan taşma doldurma ile arka plan kaldırma (hassasiyet ayarlı), boş kenarları kırpma, parlaklık/kontrast, siyah-beyaz / dithering / gri tonlama, eşik, ters çevirme, canlı lazer önizlemesi ve orijinal karşılaştırma. Logo ya da fotoğraf otomatik algılanıp uygun ayar seçilir. Görselin oranına göre 3 boyut önerisi (Küçük/Orta/Büyük, uzun kenar ~40/80/150 mm, çalışma alanına sığdırılır, tahmini süreyle) veya elle X/Y girişi (oran kilidi) |
| Önizleme | Kesim yolları güce göre koyuluk, boş geçişler kesikli, tamamlanan kısım mavi, canlı lazer kafası, yakınlaştırma/kaydırma, imleç koordinatı |
| İş akışı | Karakter sayma protokolü (128 bayt RX tamponu), başlat/duraklat (`!`)/devam (`~`)/iptal (0x18), ilerleme, geçen ve kalan süre |
| Güvenlik | Acil durdur düğmesi + Esc, başlamadan önce kontrol listesi, alarm bandı (Türkçe açıklamalı), kapı/limit/lazer/yanıt göstergeleri, çalışma alanı dışı uyarısı |
| Konsol | Gönderilen/alınan satırlar, hata kodlarının Türkçe açıklaması, komut geçmişi (↑/↓) |

## Dosya yapısı
```
index.html          Arayüz iskeleti
css/style.css       Tasarım (açık/koyu tema)
js/serial.js        Web Serial taşıyıcı
js/simulator.js     GRBL simülatörü (aynı arayüz)
js/grbl.js          Denetleyici sürücüsü: akış, durum ayrıştırma, hata/alarm tabloları
js/gcode-gen.js     Raster ve vektör G-code üreticileri
js/preview.js       G-code ayrıştırıcı + canvas önizleme
js/prep.js          Görsel hazırlama penceresi (arka plan, ton, boyut önerileri)
js/app.js           Arayüz bağlama, iş akışı, güvenlik
```
Modüller `window.LE` ad alanında klasik script olarak yüklenir (file:// üzerinden ES modülleri engellendiği için).

## Varsayımlar (kontrol edilmeli)
- Denetleyici GRBL 1.1 (ör. Arduino + CNC shield) ve **lazer modu açık ($32=1)**; kapalıysa konsol uyarı verir.
- Maks güç S=1000 ($30), çalışma alanı 400×400 mm; bağlanınca denetleyiciden okunur.
- Lazer "açık" göstergesi durum raporundan tahmin edilir (Run + S>0); gerçek ışın durumunu ölçmez.
- Raster işlerde overscan yok; hızlı makinelerde satır kenarlarında koyulaşma olabilir.
- SVG'de yalnızca kontur (outline) kazılır; dolgu (hatch) yok, metinler önce yola dönüştürülmeli.

## Sonraki adımlar (öneri)
- Backend: iş kuyruğu/geçmişi, kullanıcı ve makine profilleri, uzaktan izleme (WebSocket köprüsü).
- Dolgu (hatch) üretimi, overscan, malzeme kütüphanesi (hız/güç ön ayarları).
- Kamera ile malzeme hizalama, gerçek E-stop/kapı sinyallerinin `Pn:` üzerinden testi.
- Birim testleri (üreticiler ve akış protokolü için).

> Yazılımsal durdurma, makinedeki donanım acil stop butonunun yerine geçmez.
