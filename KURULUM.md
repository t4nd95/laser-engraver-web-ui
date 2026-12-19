# Kurulum ve sunum rehberi (Windows)

Bu klasör taşınabilirdir: kurulum, yönetici izni veya internet gerektirmez. Aynı klasörü kopyalayan her bilgisayarda uygulama aynı ayarlarla açılır.

## Kendi bilgisayarınızda
1. `LazerKazima.zip` dosyasını bir klasöre çıkarın (ör. `Belgeler\LazerKazima`). Zip'in içinden doğrudan çalıştırmayın.
2. `baslat.bat` dosyasına çift tıklayın.
3. Siyah bir sunucu penceresi açılır ve uygulama Chrome (yoksa Edge) içinde kendi penceresinde başlar.
4. Çalışırken siyah pencereyi **kapatmayın**. İşiniz bitince kapatmanız yeterlidir.

## Hocanın bilgisayarında (sunum sırasında)
1. Aynı `LazerKazima.zip` dosyasını USB bellekle kopyalayın ve bir klasöre çıkarın.
2. `baslat.bat` dosyasına çift tıklayın. Ayarlar `js/ayarlar.js` dosyasından geldiği için sizin bilgisayarınızdakiyle aynıdır.
3. Lazer makinesinin USB kablosunu takın, üstteki **Bağlan** düğmesine basın ve listeden portu seçin (genellikle "USB-SERIAL CH340" ya da "Arduino").
4. Makine yoksa veya bağlantı kurulamazsa, bağlantı türünden **Simülatör**'ü seçerek bütün arayüzü gösterebilirsiniz.

## Ayarları herkes için değiştirmek
`js/ayarlar.js` dosyasını Not Defteri ile açın, değerleri düzenleyip kaydedin ve klasörü yeniden kopyalayın. Bir bilgisayarda Ayarlar penceresinden yapılan değişiklikler yalnızca o bilgisayarda kalır. "Varsayılanlara dön" düğmesi `ayarlar.js` değerlerine geri döndürür.

## Sorun giderme
| Belirti | Çözüm |
|---|---|
| "Windows bilgisayarınızı korudu" uyarısı | **Ek bilgi → Yine de çalıştır**'a tıklayın (dosya imzasız olduğu için çıkar). |
| Port listesinde makine görünmüyor | Kabloyu değiştirin. CH340 kartlarda sürücü gerekebilir: üreticinin "CH341SER" sürücüsünü kurun. Port LaserGRBL gibi başka bir programda açıksa o programı kapatın. |
| Bağlandı ama "Bekleniyor…" yazıyor | Baud hızını Ayarlar'dan kontrol edin (GRBL için genellikle 115200). |
| Uygulama Chrome/Edge yerine başka tarayıcıda açıldı | USB bağlantısı yalnızca Chrome/Edge'de çalışır. Adresi (`http://localhost:8765`) Chrome veya Edge'e yapıştırın. |
| Yazı tipleri farklı görünüyor | İnternet yoksa sistem yazı tipi kullanılır, işlev etkilenmez. |

> Yazılımsal acil durdurma, makinedeki donanım acil stop butonunun yerine geçmez.
