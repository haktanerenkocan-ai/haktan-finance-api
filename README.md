# TEFAS Sheets Bridge & Portföy Yönetim Sistemi (PYS) — `v7.1.0`

**TEFAS Sheets Bridge**, Türkiye Elektronik Fon Alım Satım Platformu (TEFAS) verilerini **Python (Flask / Gunicorn)** tabanlı hafif bir ara katman üzerinden **Google E-Tablolar (Google Sheets)** çalışma kitabına aktaran, çift katmanlı önbellek ve FIFO maliyet motoruna sahip açık kaynaklı portföy takip altyapısıdır.

---

## Tek Tıkla Başlangıç: Hazır E-Tablo Şablonu

Sıfırdan sayfa, formül ve Apps Script kurmakla uğraşmadan tüm panelleri, FIFO motorunu, kategori analizlerini ve `SİSTEM_NOTLARI` rehberini kendi Google Drive hesabınıza klonlamak için aşağıdaki bağlantıyı kullanın:

👉 **[Google E-Tablo Şablonunu Kopyala (Make a Copy)](https://docs.google.com/spreadsheets/d/1C_ncQ3jX0vyX1AjQeAC0JTJuCT4a6Xe8QDagC3TXJLg/copy)**

> **Not:** Şablonu kendi Drive'ınıza kopyaladıktan sonra **Uzantılar > Apps Script** menüsünü açıp `CONFIG` bölümüne kendi Render sunucu adresinizi (`API_URL`) ve `ADMIN_TOKEN` anahtarınızı (`API_KEY`) girmeniz yeterlidir.

---

## Mimari ve Öne Çıkan Özellikler (`v7.1.0`)

* **İki Katmanlı Akıllı Önbellek (Kalkan Cache):** Sunucu tarafında bellek içi önbellek; Google Apps Script tarafında ise **15 dakikalık taze önbellek** + **6 saatlik (`21.600 sn`) fon bazlı yedek önbellek** çalışır. TEFAS erişim kesintilerinde veya kısmi veri hatalarında portföy tablosunda `#ERROR!` / `Hata!` görünmesi engellenir.
* **Google 30 Saniye Limitine Uygun Süre Bütçesi:** Tekil HTTP istekleri `7.5 sn`, toplam özel fonksiyon yürütmesi `20 sn` bütçe ile sınırlandırılmıştır.
* **Esnek Aralık Desteği (`2B / Yatay / Dikey`):** `=FON_TOPLU_CEK(...)` formülü hem `B1:E1` gibi yatay dizilimleri hem de `A2:A10` gibi dikey dizilimleri hücre düzenini bozmadan işler.
* **Veri Tazeliği Zaman Damgası (`=VERI_ZAMANI(...)`):** Gösterilen fiyatların en son ne zaman canlı çekildiğini takip eder.
* **Gelişmiş FIFO Maliyet Motoru (`=FIFO_MALIYET(...)`):** Alış, kısmi/tam satış, nakit temettü/kupon (lot değiştirmeden maliyet düşürme) ve bedelsiz pay temettüsü işlemlerini tarih sırasıyla hesaplar.
* **İstisnai Fon Tasfiyesi Desteği:** Tasfiye sürecine giren ve lot/birim fiyat olmaksızın yalnızca nakit ödemesi yapılan fonların `BITEN_ISLEMLER` sekmesine temiz biçimde arşivlenmesini sağlar.
* **Yerleşik Yönetim Paneli ve Otomasyonlar:** `ADMIN_TOKEN` korumalı canlı test/durum paneli, `onEdit` otomatik kategori eşleştirme, günlük varlık arşivi, aylık performans mühürleme ve otomatik Google Drive yedekleme.

---

## Kurulum Adımları

### 1. API Sunucusunu Dağıtma (Render)
1. Bu depoyu kendi GitHub hesabınıza **Fork** edin.
2. [Render](https://render.com/) üzerinde yeni bir **Web Service** oluşturup repoyu bağlayın:
   * **Build Command:** `pip install -r requirements.txt`
   * **Start Command:** `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 60`
3. **Environment Variables** sekmesinden aşağıdaki değişkeni ekleyin:
   * `ADMIN_TOKEN`: API ve yönetim paneli erişimi için güçlü bir gizli anahtar belirleyin.

### 2. Google E-Tablo Şablonunu Bağlama
1. **[Google E-Tablo Şablonunu Kopyala](https://docs.google.com/spreadsheets/d/1C_ncQ3jX0vyX1AjQeAC0JTJuCT4a6Xe8QDagC3TXJLg/copy)** bağlantısına tıklayarak tabloyu kendi Drive hesabınıza kopyalayın.
2. Tabloda **Uzantılar > Apps Script** ekranını açın ve `apps_script.js` dosyasındaki `CONFIG` bloğunu düzenleyin:
   ```javascript
   var CONFIG = {
     API_URL: "[https://SIZIN-SERVIS-ADINIZ.onrender.com/](https://SIZIN-SERVIS-ADINIZ.onrender.com/)",
     API_KEY: "RENDER_ADMIN_TOKEN_DEGERINIZ",
     ...
   };
   ```
3. Kaydedip tabloyu yenileyin; üst menüde **📊 Portföy Yöneticisi** menüsü aktif olacaktır.

### 3. Önerilen Zamanlayıcılar (Apps Script Triggers)
Apps Script sol menüsündeki **Tetikleyiciler (Triggers)** bölümünden aşağıdaki zamanlanmış görevleri ekleyebilirsiniz *(gece `02:00–08:00` arası otomatik uyku tasarrufu dahildir)*:
* `apiUyandir`: Her 10 veya 15 dakikada bir (Render ücretsiz katman uyku modunu önlemek için)
* `otomatikYenile`: Saatlik (fiyatları canlı güncellemek için)
* `gunlukKayit`: Günlük `18:00–19:00` arası (`ARSIV` sekmesine günlük kapanış kaydı)
* `otomatikYedekAlVeTemizle`: Haftalık (Drive'da son 7 günün kopyasını tutar)

---

## Özel E-Tablo Formülleri

| Formül | Açıklama | Örnek Kullanım |
| :--- | :--- | :--- |
| `=FON_TOPLU_CEK(aralik; tip; yenile)` | Fon kodları aralığı için toplu canlı fiyat (`"fiyat"`) veya günlük yüzde değişim (`"degisim"`) çeker. | `=FON_TOPLU_CEK(B1:E1; "fiyat"; $Y$1)` |
| `=VERI_ZAMANI(aralik; yenile)` | Fonların en son canlı güncellendiği tarih ve saati döndürür. | `=VERI_ZAMANI(B1:E1; $Y$1)` |
| `=FIFO_MALIYET(kod; data; biten)` | FIFO yöntemiyle elde kalan lotların ağırlıklı ortalama birim maliyetini hesaplar. | `=FIFO_MALIYET(B1; DATA!$A$2:$G; BITEN_ISLEMLER!$A$2:$G)` |

---

## Önerilen Stopaj & Vergi Takip Rehberi

Yatırım fonlarında stopaj oranları fon türüne ve iktisap tarihine göre mevzuatla değişebildiği için sistem, karmaşık ve hatalı otomatik kesinti varsayımları yerine **gerçekleşen nakit akışı** prensibini uygular:

1. **Gerçekleşen Satışlar (`DATA` ve `BITEN_ISLEMLER`):**
   * Satış satırında **`TUTAR` (`F` sütunu)** alanına aracı kurum/banka hesabınıza **net yatan tutarı** girin (stopaj zaten satış anında kesilmiştir).
   * Kesilen vergi tutarını ayrı bir bilgi sütunu olan **`STOPAJ` (`H` sütunu)** alanına yazın. Bu sütun yalnızca toplam ödenen vergiyi raporlamak içindir; net kâr formüllerinden ikinci kez düşülmez.
2. **Açık Pozisyonlar İçin Tahmini Vergi (Opsiyonel):**
   * Henüz satılmamış fonların olası çıkış vergisini görmek isterseniz, yalnızca pozitif kâr (`Güncel Değer - Maliyet > 0`) üreten açık fonlar için ilgili kategori oranıyla çarpan bir bilgi hücresi (`ANA_SAYFA!J15`) kullanabilirsiniz.
3. **İstisnai Tasfiye İşlemleri:**
   * Tasfiye sürecine giren fonlarda `ADET` ve `FİYAT` alanlarını boş bırakıp tahsil edilen nakit tutarı **`MANUEL` (`I` sütunu)** alanına girin. Tasfiye tamamlandığında fon kodunu `ANA_SAYFA` üst satırından kaldırıp **📊 Portföy Yöneticisi > 🧹 Bitenleri Arşivle** çalıştırın.

---

## Periyodik Tablo Bakımı

Tablo içindeki **`SİSTEM_NOTLARI`** sekmesinde tüm hücre koordinatlarıyla birlikte periyodik bakım adımları yer alır:
* **Her Ayın 1'inde:** `PORTFÖY_DETAY` sağ üst tablosunda (`AC2`, `AE2:AE6`, `AF2`) önceki ayın kapanış değerlerini **Değer Olarak (`Ctrl+Shift+V`)** yeni ayın başlangıç tabanına devredin.
* **Her Ayın 3'ünde:** `ANA_SAYFA!B27:C27` hücrelerine güncel TÜİK ve ENAG aylık enflasyon oranlarını girin.
* **Ay Sonu Kapanışta:** Menüden **📆 Aylık Performans Mühürle** çalıştırın.
* **Yılbaşı Devrinde (1 Ocak):** `PORTFÖY_DETAY!B2:B6` kategori milatlarını ve `ANA_SAYFA!G16` / `AB2` yılbaşı sermaye değerlerini güncelleyip en son `ANA_SAYFA!AB1` tarihini yeni yıla çevirin.

---

## API Uç Noktaları

Tüm veri ve yönetim uç noktaları `X-Api-Key` başlığı veya `?token=` parametresi ile korunur (yalnızca `/health` genel durum kontrolüne açıktır):

| Uç Nokta | Yöntem | Açıklama |
| :--- | :--- | :--- |
| `/health` | `GET` | Sunucu ayakta kalma (Keep-Alive) ve temel sağlık kontrolü |
| `/toplu_fiyat?kodlar=GTL,KZL` | `GET` | Virgülle ayrılmış fon kodları için son birim fiyatları döndürür (`&force=1` önbelleği yeniler) |
| `/toplu_degisim?kodlar=GTL,KZL` | `GET` | Virgülle ayrılmış fon kodları için günlük getiri oranlarını döndürür |
| `/api/sistem_durumu` | `GET` | Önbellek istatistikleri, çalışma süresi ve yapılandırma özeti |
| `/api/panel_test` | `POST` | Yönetim paneli üzerinden canlı fon sorgulama testi |

---

## Lisans

Bu proje **GNU Affero General Public License v3.0 (`AGPL-3.0`)** ile lisanslanmıştır. Ayrıntılar için `LICENSE` dosyasına bakabilirsiniz.
