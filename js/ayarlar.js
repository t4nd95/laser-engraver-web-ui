/* ORTAK VARSAYILAN AYARLAR
   Bu dosya, uygulamanın her bilgisayarda aynı ayarlarla açılmasını sağlar.
   Ekip bu değerleri bir kez düzenler, klasörü/zip'i kopyalar: hocanın bilgisayarında da aynı değerler gelir.
   Arayüzde "Ayarlar" penceresinden yapılan değişiklikler yalnızca o tarayıcıda saklanır;
   "Varsayılanlara dön" düğmesi bu dosyadaki değerlere geri döndürür. */
window.LE_AYAR = {
  transport: 'serial',   // 'serial' (USB) veya 'sim' (simülatör)
  baud: 115200,          // GRBL varsayılanı
  areaW: 400,            // çalışma alanı X (mm) — bağlanınca $130'dan okunur
  areaH: 400,            // çalışma alanı Y (mm) — bağlanınca $131'den okunur
  smax: 1000,            // maksimum lazer gücü S ($30)
  jogFeed: 2000,         // jog hızı (mm/dk)
  step: 10,              // jog adımı (mm): 0.1, 1, 10 veya 50
  simSpeed: 20,          // simülatör hızı
  iSmax: 600, iF: 2000,  // görsel: güç (S) ve hız (mm/dk)
  sS: 800, sF: 1000      // SVG: güç (S) ve hız (mm/dk)
};
