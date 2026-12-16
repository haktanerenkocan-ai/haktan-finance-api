# TEFAS Sheets Bridge & Portföy Yönetim Sistemi (PYS) — `v7.1.0`

[![Version](https://img.shields.io/badge/version-v7.1.0-blue)](https://github.com/haktanerenkocan-ai/tefas-sheets-bridge/releases)
[![Data Source: pytefas](https://img.shields.io/badge/data%20source-pytefas-009688?logo=python&logoColor=white)](https://github.com/mirzazad/pytefas)
[![Python](https://img.shields.io/badge/python-3.10%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-orange)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Google%20Sheets%20%7C%20Flask%20%7C%20Gunicorn-lightgrey)](#sistem-mimarisi)

**TEFAS Sheets Bridge**, Türkiye Elektronik Fon Alım Satım Platformu (TEFAS) fon verilerini açık kaynaklı **[pytefas](https://github.com/mirzazad/pytefas)** kütüphanesi ve **Python (Flask / Gunicorn)** tabanlı hafif bir ara katman API üzerinden **Google E-Tablolar (Google Sheets)** çalışma kitabına aktaran; çift katmanlı önbellek, 20 saniyelik yürütme bütçesi, FIFO maliyet motoru ve otomatik arşivleme özelliklerine sahip açık kaynaklı portföy yönetim sistemidir.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/haktanerenkocan-ai/tefas-sheets-bridge)

---

## İçindekiler

1. [Sistem Mimarisi](#sistem-mimarisi)
2. [Depo Yapısı](#depo-yapısı)
3. [Hızlı Başlangıç (5 Dakikada Hazır Şablon ile Kurulum)](#hızlı-başlangıç-5-dakikada-hazır-şablon-ile-kurulum)
4. [Farklı Ortamlarda Çalıştırma Seçenekleri](#farklı-ortamlarda-çalıştırma-seçenekleri)
   - [Seçenek A: Render (Önerilen Ücretsiz Bulut)](#seçenek-a-render-önerilen-ücretsiz-bulut)
   - [Seçenek B: Yerel Bilgisayar (Windows / Linux / macOS)](#seçenek-b-yerel-bilgisayar-windows--linux--macos)
   - [Seçenek C: Docker ile Çalıştırma](#seçenek-c-docker-ile-çalıştırma)
   - [Seçenek D: VPS (Ubuntu/Debian + systemd) veya Railway / Fly.io](#seçenek-d-vps-ubuntudebian--systemd-veya-railway--flyio)
5. [Ortam Değişkenleri (Environment Variables)](#ortam-değişkenleri-environment-variables)
6. [Web Kontrol Paneli ve Canlı Teşhis](#web-kontrol-paneli-ve-canlı-teşhis)
7. [Google E-Tablo Yapılandırması ve Zamanlayıcılar](#google-e-tablo-yapılandırması-ve-zamanlayıcılar)
8. [Özel E-Tablo Formülleri ve Menü Araçları](#özel-e-tablo-formülleri-ve-menü-araçları)
9. [API Uç Noktaları ve Örnek Yanıtlar](#api-uç-noktaları-ve-örnek-yanıtlar)
10. [Stopaj, Vergi ve İstisnai Fon Tasfiyesi Rehberi](#stopaj-vergi-ve-istisnai-fon-tasfiyesi-rehberi)
11. [Periyodik Tablo Bakım Takvimi](#periyodik-tablo-bakım-takvimi)
12. [Sorun Giderme ve Sıkça Sorulan Sorular (SSS)](#sorun-giderme-ve-sıkça-sorulan-sorular-sss)
13. [Teşekkürler, Güvenlik ve Lisans](#teşekkürler-güvenlik-ve-lisans)

---

## Sistem Mimarisi

```text
┌───────────────────────────┐      HTTPS (X-Api-Key)      ┌──────────────────────────────┐
│   Google E-Tablolar       │ ──────────────────────────► │   Python API (Flask/Gunicorn)│
│  (ANA_SAYFA, DATA, ARSIV) │                             │  • Bellek İçi Önbellek (TTL) │
└─────────────┬─────────────┘                             │  • Rate Limit & Token Koruma │
              │                                           │  • Web Kontrol & Test Paneli │
              ▼                                           └──────────────┬───────────────┘
┌───────────────────────────┐                                            │
│   Google Apps Script      │                                            ▼
│  • 15 dk Taze Cache       │                             ┌──────────────────────────────┐
│  • 6 sa Fon Bazlı Kalkan  │                             │       pytefas Crawler        │
│  • 20 sn Süre Bütçesi     │                             │    (Resmi TEFAS Veri Akışı)  │
│  • FIFO & Arşiv Motoru    │                             └──────────────────────────────┘
└───────────────────────────┘
```

### Temel Tasarım Prensipleri
* **Çift Katmanlı Dayanıklılık (Kalkan Cache):** Sunucu tarafında bellek içi önbellek, Google Apps Script tarafında ise **15 dakikalık taze önbellek** ve **6 saatlik (`21.600 sn`) fon bazlı yedek önbellek** bulunur. TEFAS erişim kesintilerinde veya kısmi veri hatalarında portföy tablosunda `#ERROR!` ya da `Hata!` görünmesi engellenir.
* **Google 30 Saniye Limitine Uygun Bütçe Yönetimi:** Google E-Tablolar özel formülleri 30 saniyede zaman aşımına uğrar. `FON_TOPLU_CEK` fonksiyonu tekil istekleri `7.5 sn`, toplam yürütme süresini `20 sn` ile sınırlar; süre dolmak üzereyken güvenli biçimde yedek önbelleğe düşer.
* **Esnek Aralık Desteği (`2B / Yatay / Dikey`):** Fon kodları ister `B1:E1` gibi yatay, ister `A2:A10` gibi dikey aralıkta tutulsun; hücre düzenini bozmadan toplu sonuç döndürür.

---

## Depo Yapısı

```text
tefas-sheets-bridge/
├── app.py                  # Ana Flask API sunucusu, pytefas köprüsü, önbellek ve web test paneli
├── apps_script.js          # Google E-Tablolar özel formülleri, FIFO motoru ve otomasyonlar
├── requirements.txt        # Python bağımlılıkları (Flask, Gunicorn, pytefas vb.)
├── tests/                  # Otomatik birim ve uç nokta testleri (CI)
├── LICENSE                 # GNU Affero General Public License v3.0 (AGPL-3.0)
└── README.md               # Kurulum, kullanım ve teknik dokümantasyon
```

---

## Hızlı Başlangıç (5 Dakikada Hazır Şablon ile Kurulum)

Kod yazmadan veya sıfırdan sayfa tasarlamadan sistemi kullanmak için hazır şablonu kopyalayabilirsiniz:

1. **API Sunucusunu Başlatın:** Sayfanın üstündeki **Deploy to Render** butonunu kullanın veya depoyu GitHub hesabınıza **Fork** edip [Render](https://render.com/) üzerinde ücretsiz bir **Web Service** açarak dağıtın *(detaylar aşağıda [Seçenek A](#seçenek-a-render-önerilen-ücretsiz-bulut) adımında)*.
2. **Hazır E-Tablo Şablonunu Kopyalayın:**
   👉 **[Google E-Tablo Şablonunu Kopyala (Make a Copy)](https://docs.google.com/spreadsheets/d/1C_ncQ3jX0vyX1AjQeAC0JTJuCT4a6Xe8QDagC3TXJLg/copy)**
3. **API Bilgilerini Bağlayın:** Kopyaladığınız tabloda **Uzantılar > Apps Script** menüsünü açın, en üstteki `CONFIG` bölümüne kendi sunucu adresinizi ve şifrenizi girip kaydedin:
   ```javascript
   var CONFIG = {
     API_URL: "[https://SIZIN-SERVIS-ADINIZ.onrender.com/](https://SIZIN-SERVIS-ADINIZ.onrender.com/)",
     API_KEY: "BELIRLEDIGINIZ_ADMIN_TOKEN",
     ...
   };
   ```
4. **Sayfayı Yenileyin:** E-Tablo sekmesini yenilediğinizde üst menüde **📊 Portföy Yöneticisi** menüsü görünecek ve örnek fonların fiyatları otomatik çekilecektir.

---

## Farklı Ortamlarda Çalıştırma Seçenekleri

API katmanı standart bir Python WSGI uygulamasıdır (`app:app`). Bulut servislerinde, yerel bilgisayarınızda, Docker konteynerinde veya kendi VPS sunucunuzda çalıştırabilirsiniz.

### Seçenek A: Render (Önerilen Ücretsiz Bulut)
1. Sayfanın üstündeki **Deploy to Render** butonuna tıklayın veya repoyu kendi GitHub hesabınıza **Fork** edip Render panelinden **New + > Web Service** seçerek bağlayın:
   * **Runtime:** `Python 3`
   * **Build Command:** `pip install -r requirements.txt`
   * **Start Command:** `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 60`
2. **Environment Variables** sekmesine `ADMIN_TOKEN` değişkenini ekleyin ve güçlü bir parola tanımlayın.
3. Dağıtım tamamlandığında verilen `https://....onrender.com` adresini Google Sheets Apps Script içindeki `CONFIG.API_URL` alanına yapıştırın.

### Seçenek B: Yerel Bilgisayar (Windows / Linux / macOS)
Geliştirme yapmak, test çalıştırmak veya kendi makinenizden yayınlamak için:

```bash
# 1. Depoyu klonlayın
git clone [https://github.com/haktanerenkocan-ai/tefas-sheets-bridge.git](https://github.com/haktanerenkocan-ai/tefas-sheets-bridge.git)
cd tefas-sheets-bridge

# 2. Sanal ortam (venv) oluşturun ve etkinleştirin
python -m venv .venv
# Linux / macOS:
source .venv/bin/activate
# Windows (PowerShell):
.venv\Scripts\Activate.ps1

# 3. Bağımlılıkları yükleyin
pip install -r requirements.txt

# 4. Ortam değişkenlerini tanımlayın
export ADMIN_TOKEN="yerel_gizli_anahtar"   # Windows PowerShell: $env:ADMIN_TOKEN="yerel_gizli_anahtar"
export PORT=5000

# 5. Sunucuyu başlatın
# Geliştirme modu:
python app.py
# Prodüksiyon modu (Linux/macOS):
gunicorn app:app --bind 0.0.0.0:5000 --workers 2 --threads 4 --timeout 60
```

> **Yerel Makineyi Google Sheets'e Bağlama Notu:** Google Apps Script `localhost` / `127.0.0.1` adreslerine erişemez. Uygulamayı yerel makinenizde çalıştırıp Google E-Tablolar'dan veri çekmek isterseniz **Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:5000`)** veya **ngrok (`ngrok http 5000`)** ile oluşan HTTPS adresini `CONFIG.API_URL` alanına yazabilirsiniz.

### Seçenek C: Docker ile Çalıştırma
Kendi sunucunuzda veya konteyner destekli bir platformda çalıştırmak için proje kök dizinine aşağıdaki `Dockerfile` dosyasını ekleyip imaj oluşturabilirsiniz:

```dockerfile
FROM python:3.11-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "gunicorn app:app --bind 0.0.0.0:${PORT} --workers 2 --threads 4 --timeout 60"]
```

İmajı derlemek ve çalıştırmak için:
```bash
docker build -t tefas-sheets-bridge .
docker run -d \
  --name tefas-bridge \
  --restart unless-stopped \
  -p 8000:8000 \
  -e ADMIN_TOKEN="guclu_gizli_anahtar" \
  tefas-sheets-bridge
```

### Seçenek D: VPS (Ubuntu/Debian + systemd) veya Railway / Fly.io
* **Railway / Fly.io / Koyeb:** GitHub reponuzu bağlayın, başlatma komutu olarak `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 60` girin ve `ADMIN_TOKEN` ortam değişkenini tanımlayın.
* **Linux VPS (`systemd` Servisi):** Uygulamayı arka planda kesintisiz çalıştırmak için `/etc/systemd/system/tefas-bridge.service` dosyası oluşturabilirsiniz:

```ini
[Unit]
Description=TEFAS Sheets Bridge API
After=network.target

[Service]
User=www-data
WorkingDirectory=/opt/tefas-sheets-bridge
Environment="ADMIN_TOKEN=guclu_gizli_anahtar"
Environment="PORT=8000"
ExecStart=/opt/tefas-sheets-bridge/.venv/bin/gunicorn app:app --bind 127.0.0.1:8000 --workers 2 --threads 4 --timeout 60
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```
Ardından Nginx veya Caddy ile SSL (HTTPS) ters vekili (reverse proxy) tanımlayarak alan adınızı `CONFIG.API_URL` alanına bağlayabilirsiniz.

---

## Ortam Değişkenleri (Environment Variables)

| Değişken | Zorunlu mu? | Varsayılan | Açıklama |
| :--- | :--- | :--- | :--- |
| `ADMIN_TOKEN` | Önerilen | `""` (Boş) | API uç noktalarını ve web yönetim panelini koruyan gizli anahtar. Boş bırakılırsa kimlik doğrulama devre dışı kalır. |
| `PORT` | Hayır | `5000` | Uygulamanın dinleyeceği HTTP port numarası (bulut sağlayıcılar otomatik atar). |
| `CACHE_TTL` | Hayır | `900` | Sunucu tarafı bellek önbelleğinin saniye cinsinden geçerlilik süresi (`900` sn = 15 dakika). |
| `MAX_FUNDS_PER_REQ` | Hayır | `50` | Tek bir toplu istekte sorgulanabilecek maksimum fon kodu sayısı. |

---

## Web Kontrol Paneli ve Canlı Teşhis

Sunucu kök adresine (`https://SIZIN-SERVIS-ADINIZ.onrender.com/`) tarayıcıdan girdiğinizde yerleşik **Web Kontrol Paneli** açılır:
* **Sistem Telemetrisi:** Sunucunun anlık bellek (RAM) tüketimini, kesintisiz çalışma süresini (uptime) ve bellek içi önbellekteki kayıt sayısını gösterir.
* **Canlı Log Akışı:** Son API isteklerini, önbellek isabetlerini ve TEFAS bağlantı durumunu gerçek zamanlı izlemenizi sağlar.
* **Canlı Fon Test Laboratuvarı:** `ADMIN_TOKEN` anahtarınızı girerek Google E-Tablolar'a geçmeden önce herhangi bir fon kodunu (`GTL`, `KZL`, `AFT` vb.) doğrudan tarayıcı üzerinden test edebilirsiniz.

---

## Google E-Tablo Yapılandırması ve Zamanlayıcılar

### `CONFIG` Parametreleri (`apps_script.js`)
* `API_URL`: Dağıttığınız API sunucusunun kök adresi.
* `API_KEY`: Sunucudaki `ADMIN_TOKEN` ile birebir aynı değer.
* `TIMEOUT_MS` (`7500`) & `MAX_TOTAL_BUDGET_MS` (`20000`): Google'ın 30 saniyelik özel fonksiyon zaman aşımına takılmadan yedek önbelleğe geçiş süresi.
* `FRESH_CACHE_SEC` (`900`) & `BACKUP_CACHE_SEC` (`21600`): 15 dakikalık taze önbellek ve Google `CacheService` üst sınırı olan 6 saatlik fon bazlı kalkan önbellek.
* `SLEEP_START_HOUR` (`2`) & `SLEEP_END_HOUR` (`8`): Gece `02:00–08:00` saatleri arasında zamanlanmış tetikleyicileri duraklatarak bulut kullanım kotasını korur.

### Önerilen Zamanlayıcılar (Apps Script Triggers)
Apps Script sol menüsündeki **Tetikleyiciler (Triggers)** ekranından aşağıdaki görevleri ekleyebilirsiniz:

| Fonksiyon | Tetikleyici Türü | Önerilen Sıklık | Görevi |
| :--- | :--- | :--- | :--- |
| `apiUyandir` | Zamana dayalı | Her 10 veya 15 dakikada bir | Ücretsiz bulut sunucularının (Render vb.) uyku moduna geçmesini önler. |
| `otomatikYenile` | Zamana dayalı | Saatlik | `ANA_SAYFA!Y1` hücresini güncelleyerek canlı fiyatları yeniler. |
| `gunlukKayit` | Zamana dayalı | Günlük (`18:00 - 19:00`) | Gün sonu brüt/net varlık ve USD karşılığını `ARSIV` sekmesine kaydeder. |
| `otomatikYedekAlVeTemizle` | Zamana dayalı | Haftalık | Dosyanın kopyasını `PYS Yedek Arşivi` klasörüne alır ve 7 günden eski yedekleri temizler. |

---

## Özel E-Tablo Formülleri ve Menü Araçları

### Özel Hücre Formülleri

| Formül | Parametreler | Açıklama ve Örnek |
| :--- | :--- | :--- |
| `=FON_TOPLU_CEK(aralik; tip; yenile)` | `aralik`: Fon kodları aralığı (`B1:E1` veya `A2:A10`)<br>`tip`: `"fiyat"` veya `"degisim"`<br>`yenile`: Tetikleyici hücre (`$Y$1`) | Belirtilen aralıktaki tüm fonların son birim fiyatını veya günlük yüzde değişimini tek HTTP isteğiyle çeker.<br>**Örnek:** `=FON_TOPLU_CEK(B1:E1; "fiyat"; $Y$1)` |
| `=VERI_ZAMANI(aralik; yenile)` | `aralik`: Fon kodları aralığı<br>`yenile`: Tetikleyici hücre (`$Y$1`) | Gösterilen verilerin en son ne zaman canlı olarak çekildiğini (`gg.aa.yyyy ss:dd`) döndürür.<br>**Örnek:** `=VERI_ZAMANI(B1:E1; $Y$1)` |
| `=FIFO_MALIYET(kod; data; biten)` | `kod`: Fon kodu (`B1`)<br>`data`: Aktif işlemler (`DATA!$A$2:$G`)<br>`biten`: Kapanan işlemler (`BITEN_ISLEMLER!$A$2:$G`) | İlk Giren İlk Çıkar (FIFO) kuralına göre elde kalan lotların ağırlıklı ortalama maliyetini hesaplar. Nakit temettüde lot değiştirmeden maliyeti düşürür, bedelsiz payda sıfır maliyetli lot ekler. |

### Üst Menü Araçları (`📊 Portföy Yöneticisi`)
* **🧹 Bitenleri Arşivle:** Bakiyesi sıfırlanan (`< 0.0001` lot) veya tasfiyesi tamamlanan fonların tüm geçmiş satırlarını `DATA` sekmesinden `BITEN_ISLEMLER` sekmesine taşır.
* **📈 Günlük Kayıt Al:** Aynı gün içinde mükerrer kayıt oluşturmadan brüt varlık, aktif borç, net varlık ve USD değerini `ARSIV` sekmesine işler.
* **📆 Aylık Performans Mühürle:** Ay sonu saf getiri, brüt XIRR ve net XIRR oranlarını `ARSIV` sekmesinin performans tablosuna kalıcı olarak kaydeder.
* **🔄 Fiyatları Yenile (Canlı):** Önbelleği atlayarak (`FORCE_`) TEFAS'tan anlık veri çekimini tetikler.
* **⚡ Sunucuyu Uyandır & 💾 Drive Yedeği Al:** Sunucu bağlantısını elle test eder ve anlık Drive yedeği alır.

---

## API Uç Noktaları ve Örnek Yanıtlar

Kimlik doğrulama aktifken (`ADMIN_TOKEN` doluysa) tüm veri uç noktalarına `X-Api-Key: <TOKEN>` HTTP başlığı veya `?token=<TOKEN>` sorgu parametresi gönderilmelidir.

| Uç Nokta | Metod | Yetki | Açıklama |
| :--- | :--- | :--- | :--- |
| `/` | `GET` | Herkese Açık (İşlem için Token) | Yerleşik Web Kontrol Paneli ve canlı fon test arayüzü. |
| `/health` | `GET` | Herkese Açık | Sunucu sağlık ve ayakta kalma (Keep-Alive) kontrolü. |
| `/toplu_fiyat?kodlar=GTL,KZL` | `GET` | `X-Api-Key` | Virgülle ayrılmış fon kodlarının son birim fiyatlarını döndürür. `&force=1` ile önbellek yenilenir. |
| `/toplu_degisim?kodlar=GTL,KZL` | `GET` | `X-Api-Key` | Virgülle ayrılmış fon kodlarının günlük yüzde değişim oranlarını döndürür. |
| `/api/sistem_durumu` | `GET` | `X-Api-Key` | Önbellekteki kayıt sayısı, çalışma süresi (uptime), RAM kullanımı ve yapılandırma özeti. |
| `/api/panel_test` | `POST` | `X-Api-Key` | Web yönetim paneli üzerinden canlı fon sorgulama testi. |

### Örnek İstek ve Yanıtlar

**İstek:**
```bash
curl -H "X-Api-Key: GIZLI_ANAHTAR" \
  "[https://SIZIN-SERVIS-ADINIZ.onrender.com/toplu_fiyat?kodlar=GTL,KZL,AFT](https://SIZIN-SERVIS-ADINIZ.onrender.com/toplu_fiyat?kodlar=GTL,KZL,AFT)"
```

**Başarılı Yanıt (`HTTP 200`):**
```json
{
  "GTL": 0.150563,
  "KZL": 25.595819,
  "AFT": 0.794417
}
```

**Kısmi Hata Yanıtı (`HTTP 200` — Apps Script bu fonu 6 saatlik yedekten kurtarır):**
```json
{
  "GTL": 0.150563,
  "KZL": "HATA"
}
```

**Yetkilendirme Hatası (`HTTP 403`):**
```json
{
  "error": "Yetkisiz erisim"
}
```

---

## Stopaj, Vergi ve İstisnai Fon Tasfiyesi Rehberi

Yatırım fonlarında stopaj oranları fon türüne ve iktisap tarihine göre değişebildiği için sistem, karmaşık ve hatalı otomatik kesinti varsayımları yerine **gerçekleşen nakit akışı** modelini uygular:

1. **Gerçekleşen Satışlar (`DATA` ve `BITEN_ISLEMLER`):**
   * Satış satırındaki **`TUTAR` (`F` sütunu)** alanına banka/aracı kurum hesabınıza **net yatan parayı** işleyin (stopaj satış anında zaten kesilmiştir).
   * Kesilen vergi tutarını yalnızca raporlama amaçlı olan **`STOPAJ` (`H` sütunu)** alanına yazın. Bu alan net kâr formüllerinden ikinci kez düşülmez.
2. **Açık Pozisyonlar İçin Tahmini Vergi (Opsiyonel):**
   * Henüz satılmamış fonların olası çıkış vergisini görmek için yalnızca kârda olan (`Güncel Değer - Maliyet > 0`) açık fonların kârını ilgili kategori stopaj oranıyla çarpan bir bilgi hücresi (`ANA_SAYFA!J15`) kullanabilirsiniz.
3. **İstisnai Fon Tasfiyesi (Lot/Fiyat Olmadan Nakit Ödeme):**
   * Tasfiye sürecine giren bir fonda `ADET` ve `FİYAT` alanlarını boş bırakıp tahsil edilen nakit tutarını **`MANUEL` (`I` sütunu)** alanına girin.
   * Tasfiye ödemeleri tamamlandığında fon kodunu `ANA_SAYFA` üst satırından silip **📊 Portföy Yöneticisi > 🧹 Bitenleri Arşivle** çalıştırarak tüm geçmiş satırları `BITEN_ISLEMLER` sekmesine arşivleyin.

---

## Periyodik Tablo Bakım Takvimi

Tablo içindeki **`SİSTEM_NOTLARI`** sekmesinde tüm hücre koordinatlarıyla kayıtlı olan bakım adımları:

* **Her Ayın 1'inde:** `PORTFÖY_DETAY` sağ üst tablosunda (`AC2`, `AE2:AE6`, `AF2`) önceki ayın kapanış değerlerini **Değer Olarak (`Ctrl+Shift+V`)** yeni ayın başlangıç tabanına devredin.
* **Her Ayın 3'ünde:** `ANA_SAYFA!B27:C27` hücrelerine güncel TÜİK ve ENAG aylık enflasyon oranlarını girin.
* **Ay Sonu Kapanışta:** Menüden **📆 Aylık Performans Mühürle** çalıştırarak `ARSIV!J:M` tablosuna aylık getiriyi mühürleyin.
* **Yılbaşı Devrinde (1 Ocak):** `PORTFÖY_DETAY!B2:B6` kategori milatlarını ve `ANA_SAYFA!G16` / `AB2` yılbaşı sermaye değerlerini sabit rakam olarak güncelleyip en son `ANA_SAYFA!AB1` tarihini yeni yıla çevirin.

---

## Sorun Giderme ve Sıkça Sorulan Sorular (SSS)

* **Hücrede `YETKİSİZ (403)` yazıyor:**
  Render ortam değişkenlerindeki `ADMIN_TOKEN` değeri ile Apps Script içindeki `CONFIG.API_KEY` değeri uyuşmuyor. Boşluk kalmadığından emin olup eşitleyin.
* **İlk açılışta fiyatlar 10–15 saniye gecikmeli geliyor:**
  Render ücretsiz katman servisleri 15 dakika trafik almazsa uyku moduna geçer. `apiUyandir` tetikleyicisini 10–15 dakikada bir çalışacak şekilde kurarak sunucuyu uyanık tutabilirsiniz.
* **Hücrede `Hata!` veya `#ERROR!` görünüyor:**
  TEFAS kaynağı geçici olarak yanıt vermiyor olabilir veya ilk kurulumda henüz yedek önbellek oluşmamıştır. Üst menüden **⚡ Sunucuyu Uyandır** ve ardından **🔄 Fiyatları Yenile (Canlı)** çalıştırın.
* **`DATA` sayfasında fon kodu yazınca kategori `Bilinmiyor` çıkıyor:**
  Yeni aldığınız fon kodunu önce `ANA_SAYFA` üst satırına (`B1:E1` devamına) ve `W` sütunundaki kategori eşleştirme listesine ekleyin.
* **Yedek önbellek neden en fazla 6 saat tutuluyor?**
  Google Apps Script `CacheService` altyapısının tekil anahtar başına izin verdiği maksimum saklama süresi `21.600 saniye` (6 saat) ile sınırlıdır.

---

## Teşekkürler, Güvenlik ve Lisans

* **Veri Sağlayıcı Kütüphane:** Bu projenin TEFAS veri çekme katmanı, açık kaynaklı **[pytefas](https://github.com/mirzazad/pytefas)** kütüphanesi üzerine inşa edilmiştir. Projeye katkılarından dolayı `pytefas` geliştiricilerine teşekkür ederiz.
* **Geliştirme Şeffaflığı:** Bu yazılımın mimari tasarımı, hata ayıklama süreçleri ve dokümantasyonu yapay zeka araçlarından destek alınarak geliştirilmiştir.
* **Gizlilik:** Kişisel portföy verileriniz yalnızca kendi Google Drive hesabınızdaki E-Tablo içinde tutulur; API sunucusu hiçbir kullanıcı işlemi veya bakiye verisi kaydetmez, yalnızca anlık fon fiyatı sorgularına aracılık eder.
* **Lisans:** Bu yazılım **GNU Affero General Public License v3.0 (`AGPL-3.0`)** ile lisanslanmıştır. Kaynak kodunu değiştiren veya ağ üzerinden hizmet olarak sunan türev çalışmaların da aynı lisans altında açık kaynak paylaşılması zorunludur.
