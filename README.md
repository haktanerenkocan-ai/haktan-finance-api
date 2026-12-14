# TEFAS Sheets Bridge *(TEFAS E-Tablolar Köprüsü)*

![Version](https://img.shields.io/badge/version-v6.1.2-10b981?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.11+-3776ab?style=flat-square&logo=python&logoColor=white)
![pytefas](https://img.shields.io/badge/Data-pytefas-f59e0b?style=flat-square)
![Flask](https://img.shields.io/badge/Flask-REST%20API-111827?style=flat-square&logo=flask&logoColor=white)
![License](https://img.shields.io/badge/License-AGPL%20v3-blue?style=flat-square)

**Google E-Tablolar (Google Sheets)** üzerinde yatırım fonu portföy takibi yapanlar için geliştirilmiş; **pytefas** altyapısını kullanarak **YAT**, **EMK** ve **BYF** türlerindeki TEFAS verilerini düşük bellek tüketimi, akıllı önbellek (cache) ve gömülü canlı izleme paneliyle sunan açık kaynak Python/Flask veri köprüsü.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/haktanerenkocan-ai/tefas-sheets-bridge)

---

## Nedir ve Neden Çalışır? (Temel Mantık)

Google E-Tablolar, standart `IMPORTXML` veya `IMPORTHTML` formülleriyle TEFAS'ın dinamik JSON altyapısından doğrudan fiyat çekemez. TEFAS sunucularına arka arkaya yapılan doğrudan istekler ise hız sınırına (rate-limit) takılır veya zaman aşımı hatası verir.

**TEFAS Sheets Bridge** bu sorunu üç katmanlı bir yapıyla çözer:
1. **Çok Türlü Veri Çekme (`pytefas`):** TEFAS'ın resmi JSON API uçlarına bağlanarak yatırım fonlarının (`YAT`), emeklilik fonlarının (`EMK`) ve borsa yatırım fonlarının (`BYF`) son 15 günlük bültenlerinden güncel birim fiyatlarını ve son iki iş günü arasındaki değişim oranlarını çeker.
2. **Çift Katmanlı Akıllı Önbellek (`Flask RAM Cache + Apps Script Cache`):** Çekilen her fon fiyatını sunucu belleğinde **15 dakika** boyunca saklar. Aynı fon için gelen ardışık istekleri TEFAS'ı tekrar yormadan **1 milisaniyede** yanıtlar ve ücretsiz sunucuların 512 MB RAM sınırını korur. Google Apps Script tarafında ise **15 dakikalık taze önbellek** ve TEFAS kesintilerine (`HTTP 503`) karşı **6 saatlik yedek kalkan önbellek** bulunur.
3. **Satır Hizalı Google Sheets Entegrasyonu (`apps_script.js`):** Tek bir formülle tablonuzdaki tüm fon kodlarını toplu halde sunucuya gönderir; aradaki boş hücreleri koruyarak satır kayması yaşatmadan fiyatları hücrelerinize dağıtır.

---

## Güvenlik, Gizlilik ve Şeffaflık Garantisi

Finansal takip araçlarında kullanıcı güvenliği en temel önceliktir. Bu proje baştan sona şeffaflık ilkesiyle tasarlanmıştır:

- **%100 Açık Kaynak Kod:** Sunucu tarafı (`app.py`) ve Google E-Tablolar tarafı (`apps_script.js`) dahil tüm kaynak kodları bu depoda satır satır incelemeye açıktır.
- **İndirilebilir Dosya / Virüs Riski Yok:** Bilgisayarınıza veya telefonunuza herhangi bir `.exe`, `.bat` ya da kurulum dosyası indirilmez. Sistem yalnızca kendi bulut hesabınızda çalışan Python ve Google Apps Script metinlerinden oluşur.
- **Sıfır Veri Toplama (Zero Data Collection):** Kurulumu kendi Render hesabınızda yaptığınız için tüm veri trafiği yalnızca **sizin Google E-Tablonuz ile sizin sunucunuz** arasında gerçekleşir. Portföy miktarlarınız, fon dağılımınız veya kişisel bilgileriniz hiçbir veri tabanına kaydedilmez ve geliştiriciye iletilmez.
- **Opsiyonel Tam Erişim Kilidi (`ADMIN_TOKEN`):** Sunucu adresinizi başkalarıyla paylaşıyorsanız, tek bir ortam değişkeniyle hem web kontrol panelini (canlı loglar dahil) hem de tüm veri API uç noktalarını şifre koruması altına alabilirsiniz. *(Ayrıntılar için [`SECURITY.md`](SECURITY.md) dosyasına göz atabilirsiniz.)*

---

## Sistem Mimarisi

```mermaid
flowchart LR
    GS["Google Sheets<br/>(apps_script.js)"] -->|"/toplu_fiyat<br/>/toplu_degisim"| API["TEFAS Sheets Bridge<br/>(Kendi Render Sunucun)"]
    GS -.->|"10 dk Keep-Alive<br/>(apiUyandir)"| API
    WEB["Tarayıcı / Web Panel<br/>(/)"] -->|"Canlı Test & Log"| API
    API --> CACHE{"Fon Bazlı RAM Cache<br/>(TTL: 15 Dk)"}
    CACHE -->|"Cache Hit (~1 ms)"| API
    CACHE -->|"Cache Miss / force=1"| PYTEFAS["pytefas Crawler<br/>(YAT / EMK / BYF)"]
    PYTEFAS --> TEFAS["TEFAS Resmi API"]
```

---

## Sıfırdan Kurulum Rehberi (5 Dakika)

### Adım 1: Kendi Sunucunuzu Oluşturun
1. Sayfanın başındaki mor **Deploy to Render** butonuna tıklayın ve ücretsiz Render hesabınızla giriş yapın.
2. Servisinize bir isim verip kurulumu başlatın. Kurulum tamamlandığında size özel sunucu adresinizi (örneğin `https://SENIN-RENDER-SERVISIN.onrender.com`) kopyalayın.

### Adım 2: Google E-Tablonuza Kodu Ekleyin ve Özelleştirin
1. Google E-Tablonuzu açın ve üst menüden **Uzantılar > Apps Komut Dosyası (Apps Script)** yolunu izleyin.
2. Açılan editördeki mevcut kodları silin ve bu depodaki [`apps_script.js`](apps_script.js) dosyasının içeriğini yapıştırın.
3. Kodun en üstündeki `CONFIG` bölümünden kendi sunucu adresinizi yazın; sunucuda `ADMIN_TOKEN` tanımladıysanız `API_KEY` alanını doldurun:
   ```javascript
   var CONFIG = {
     API_URL: "[https://SENIN-RENDER-SERVISIN.onrender.com/](https://SENIN-RENDER-SERVISIN.onrender.com/)",
     API_KEY: "",                   // Sunucuda ADMIN_TOKEN tanımladıysanız aynı anahtarı buraya yazın
     SHEET_NAME: "",                // Yenilenecek sayfa adı (Örn: "Portföy" - Boş bırakılırsa ilk sayfayı günceller)
     MENU_NAME: "📊 TEFAS Köprüsü", // Üst menüde görünecek isim
     REFRESH_CELL: "Y1",            // Fiyat yenilemeyi tetikleyen boş hücre (Örn: Y1, Z1)
     // ...
   };
   ```
4. Kodu kaydedin (`Ctrl+S`) ve **Google E-Tablonuzun sayfasını yenileyin (`F5`).**
5. Sayfa yüklendikten birkaç saniye sonra üst menü çubuğunda seçtiğiniz isimle (**`📊 TEFAS Köprüsü`**) yeni bir menü oluşacaktır. Bu menünün altında iki komut yer alır:
   - **`🔄 Fiyatları Yenile`:** Hem Google Sheets önbelleğini hem de sunucu önbelleğini atlayarak (`force=1`) TEFAS'tan anlık canlı verileri çeker.
   - **`⚡ Sunucuyu Uyandır`:** Sunucunuzun o an aktif olup olmadığını kontrol eder ve sağ alt köşede durum bildirimi gösterir.

### Adım 3: Tablonuzda Formülü Kullanın
Tablonuzda fon kodlarını tek bir sütuna alt alta yazın (arada boş satır bıraksanız bile satır kayması yaşanmaz) ve yan sütundaki ilk hücreye aşağıdaki formülü girin:

| Hücre | A (Fon Kodu) | B (Adet / Lot) | C (Güncel Fiyat ₺) | D (Günlük Değişim) | E (Toplam Değer ₺) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 (Başlık)** | `Fon Kodu` | `Adet` | `Güncel Fiyat` | `Günlük Değişim` | `Toplam Değer` |
| **2** | `AFT` | `1500` | `=FON_TOPLU_CEK(A2:A5; "fiyat"; $Y$1)` | `=FON_TOPLU_CEK(A2:A5; "degisim"; $Y$1)` | `=B2*C2` |
| **3** | `GUH` | `800` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B3*C3` |
| **4** | `KZL` | `2200` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B4*C4` |
| **5** | `GTL` | `5000` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B5*C5` |

- **Formül Parametreleri:**
  - `A2:A5`: Fon kodlarınızın bulunduğu hücre aralığıdır. Tek formül tüm aralığı otomatik doldurur.
  - `"fiyat"` / `"degisim"`: Birim fiyat için `"fiyat"`, günlük yüzdesel değişim için `"degisim"` yazılır.
  - `$Y$1`: `CONFIG.REFRESH_CELL` ayarında belirttiğiniz boş tetikleyici hücresidir.
  - Hatalı veya TEFAS'ta bulunmayan bir fon kodu girilirse hücrede `0` yerine açıkça **`KOD YOK`** uyarısı görünür.

---

## Önerilen Yapılandırma ve En İyi Kullanım İpuçları

1. **10 Dakikalık Otomatik Uyandırma Tetikleyicisi (`apiUyandir`) — Şiddetle Önerilir:**
   Render'ın ücretsiz sunucuları 15 dakika istek almazsa uyku moduna geçer ve tekrar uyanması 40–50 saniye sürdüğü için Google Sheets ilk istekte zaman aşımı (`Hata!`) verebilir.
   - **Nasıl yapılır?** Apps Script ekranında sol menüden **Tetikleyiciler (Saat ikonu) > Tetikleyici Ekle** yolunu izleyin; fonksiyon olarak **`apiUyandir`**, etkinlik kaynağı olarak **Zamana dayalı**, tür olarak **Dakika sayacı** ve aralık olarak **Her 10 dakikada bir** seçip kaydedin. *(Kod gece 02:00–08:00 arası otomatik uyku tasarrufu yapar).*
2. **Saatlik Otomatik Fiyat Güncelleme (`otomatikYenile`) — İsteğe Bağlı:**
   Fiyatların gün içinde otomatik güncellenmesini istiyorsanız, aynı tetikleyiciler menüsünden **`otomatikYenile`** fonksiyonunu **Saat sayacı > Her saat başı** olarak ekleyebilirsiniz. Birden fazla sekmeniz varsa `CONFIG.SHEET_NAME` alanına hedef sayfa adını yazmanız önerilir.
3. **Tek Formülle Toplu Sorgulama Yapın:**
   Her fon için ayrı ayrı `=FON_TOPLU_CEK(A2; ...)` yazmak yerine tüm listeyi tek aralıkta (`=FON_TOPLU_CEK(A2:A15; ...)`) verin. Tek istekte en fazla **50 fon kodu** sorgulanabilir.
4. **Tam Erişim Kilidi (`ADMIN_TOKEN`):**
   Render panelinizin adresini başkalarıyla paylaşıyorsanız, Render **Environment** sekmesinden `ADMIN_TOKEN` değişkenine güçlü bir şifre tanımlayın ve aynı şifreyi `apps_script.js` içindeki `CONFIG.API_KEY` alanına ekleyin.

---

## Sıkça Sorulan Sorular (SSS)

**1. Google Apps Script çalıştırırken neden "Bu uygulama Google tarafından doğrulanmadı" uyarısı veriyor?**
Çünkü kodu kendi Google hesabınızın içinde özel bir script olarak oluşturuyorsunuz ve harici bir mağazaya yüklemiyorsunuz. Bu standart bir güvenlik adımıdır; **Gelişmiş > Projeye Git (güvenli değil) > İzin Ver** adımlarıyla yalnızca kendi hesabınıza kendi kodunuzu çalıştırma izni vermiş olursunuz.

**2. Hafta sonu veya uzun bayram tatillerinde fiyatlar neden değişmiyor?**
TEFAS yalnızca iş günlerinde yeni bülten fiyatı yayınlar. Sistem son 15 günlük bülten penceresini tarayarak tatil dönüşlerinde dahi en son iki iş günü arasındaki değişimi doğru hesaplar; tatil günlerinde ise son açıklanan bülten fiyatını korur.

**3. TEFAS sitesi bakıma girdiğinde veya kısmi kesinti olduğunda tablomdaki değerler bozulur mu?**
Hayır. TEFAS'ta tam veya kısmi bir kesinti yaşandığında sunucu `HTTP 503` yanıtı döner; Google Apps Script bu durumu geçerli veri sanıp sıfır veya `KOD YOK` yazmak yerine 6 saatlik yedek önbellekteki son sağlam fiyatları göstermeye devam eder.

---

## Harici Projelerde Kullanım (Python / JavaScript / cURL)

*(Sunucuda `ADMIN_TOKEN` aktifse isteklere `X-Api-Key: SIFRENIZ` başlığını ekleyin.)*

**Terminal (cURL):**
```bash
curl "[https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat?kodlar=AFT,GUH,KZL](https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat?kodlar=AFT,GUH,KZL)"
```

**Python:**
```python
import requests

url = "[https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat](https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat)"
fiyatlar = requests.get(url, params={"kodlar": "AFT,GUH,KZL,GTL"}).json()
print("AFT Güncel Fiyat:", fiyatlar.get("AFT"))
```

**JavaScript (Fetch API):**
```javascript
fetch("[https://SENIN-RENDER-SERVISIN.onrender.com/toplu_degisim?kodlar=AFT,KZL](https://SENIN-RENDER-SERVISIN.onrender.com/toplu_degisim?kodlar=AFT,KZL)")
  .then(res => res.json())
  .then(data => console.log("Günlük Değişimler:", data));
```

---

## Ortam Değişkenleri (Environment Variables)

| Değişken | Varsayılan Değer | Açıklama |
| :--- | :--- | :--- |
| `APP_TITLE` | `TEFAS SHEETS BRIDGE` | Canlı izleme panelinin ana başlığı |
| `APP_SUBTITLE` | `Açık Kaynak TEFAS Veri Köprüsü...` | Panel alt açıklaması |
| `DEFAULT_FUNDS` | `AFT,GUH,KZL,GTL,AK3` | Panelde tek tıkla test edilecek örnek fon sepeti |
| `CACHE_TTL_SEC` | `900` | Önbellek geçerlilik süresi (saniye cinsinden) |
| `ADMIN_TOKEN` | *(Boş)* | Doldurulursa paneli ve tüm veri API uç noktalarını şifreler |
| `MAX_FUNDS_PER_REQUEST` | `50` | Tek bir API isteğinde kabul edilen maksimum fon kodu sayısı |
| `RATE_LIMIT_PER_MIN` | `60` | IP adresi başına dakikadaki maksimum istek sınırı |
| `LOOKBACK_DAYS` | `15` | TEFAS bülten geçmişi tarama aralığı (gün cinsinden) |

---

## API Uç Noktaları (Endpoints)

| Metod | Uç Nokta | Parametreler | Açıklama |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | — | Canlı Kontrol Merkezi ve Fon Test Laboratuvarı (HTML) |
| `GET` | `/health` | — | Sunucu çalışma durumu, sürüm ve uptime özeti (JSON) |
| `GET` | `/toplu_fiyat` | `kodlar`, `force` (`0` veya `1`) | İstenen fonların en güncel birim fiyatlarını JSON döner (`503` hata korumalı) |
| `GET` | `/toplu_degisim` | `kodlar`, `force` (`0` veya `1`) | İstenen fonların son iki iş günü arasındaki değişim oranını döner |
| `GET` | `/api/panel_test` | `kodlar`, `force` (`0` veya `1`) | Panel arayüzü için fiyat, değişim, bülten tarihi ve cache süresini döner |
| `GET` | `/api/sistem_durumu` | — | Uptime, RAM kullanımı, önbellek havuzu ve son 12 log kaydını döner |
| `POST` | `/api/cache_temizle` | `X-Api-Key` veya JSON (`token`) | Sunucu RAM önbelleğini sıfırlar |

---

## İletişim, Geliştirme Notu ve Lisans

- **Geliştirici:** Haktan Eren Koçan
- **Geliştirme Notu:** Bu proje, yapay zeka (AI) araçları yardımıyla geliştirilmiş ve optimize edilmiştir.
- **E-posta:** [haktanerenkocan@gmail.com](mailto:haktanerenkocan@gmail.com)
- **Lisans:** [GNU AGPL-3.0 License](LICENSE)

> **Yasal Uyarı:** Bu yazılım yalnızca kişisel portföy takibi ve teknik bilgilendirme amaçlıdır; herhangi bir yatırım tavsiyesi niteliği taşımaz.
