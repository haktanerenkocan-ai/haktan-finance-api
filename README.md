# HEK PYS // Finans API Merkezi

![Version](https://img.shields.io/badge/version-v5.6.0-10b981?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.11+-3776ab?style=flat-square&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-REST%20API-111827?style=flat-square&logo=flask&logoColor=white)
![Render](https://img.shields.io/badge/Deploy-Render-46e3b7?style=flat-square&logo=render&logoColor=black)

**HEK Portföy Yönetim Sistemi (Google Sheets)** için geliştirilmiş; TEFAS yatırım fonu verilerini düşük bellek ayak izi, fon bazlı akıllı önbellekleme ve web tabanlı canlı izleme paneli ile sunan Python/Flask mikro servisi.

> **Canlı Kontrol Paneli:** [https://haktan-finance-api.onrender.com](https://haktan-finance-api.onrender.com)

---

## Sistem Mimarisi

```mermaid
flowchart LR
    GS["Google Sheets<br/>(HEK PYS v4.2)"] -->|"/toplu_fiyat<br/>/toplu_degisim"| API["Flask REST API<br/>(Render Web Service)"]
    GS -.->|"10 dk Keep-Alive<br/>(apiUyandir)"| API
    WEB["Tarayıcı / Web Panel<br/>(/)"] -->|"Canlı Test & Log"| API
    API --> CACHE{"Fon Bazlı RAM Cache<br/>(TTL: 15 Dk)"}
    CACHE -->|"Cache Hit (~1 ms)"| API
    CACHE -->|"Cache Miss"| TEFAS["TEFAS Resmi API<br/>(pytefas)"]
```

---

## Öne Çıkan Özellikler

* **Fon Bazlı Akıllı Önbellek (TTL: 15 Dakika):** Her fon kodu (`GTL`, `KZL`, `AFT`, `AK3` vb.) bellekte bağımsız anahtarlarla tutulur. Google Sheets veya web panelinden gelen ardışık istekler TEFAS sunucularını yormadan milisaniyeler içinde RAM üzerinden yanıtlanır.
* **Gömülü Canlı Kontrol Merkezi (`/`):** Harici HTML/CSS/JS dosyası gerektirmeden doğrudan sunucu üzerinden servis edilen karanlık temalı izleme arayüzü:
  * **TEFAS Sağlık & Bakım Kontrolü:** TEFAS API erişilebilirliğini anlık doğrular.
  * **Piyasa Saati Göstergesi:** İstanbul (`GMT+3`) saatine göre işlem saatleri, seans dışı ve hafta sonu durumlarını gösterir.
  * **Telemetri Kartları:** Kesintisiz çalışma süresi (Uptime), anlık RAM tüketimi (`VmRSS / 512 MB`) ve önbellekteki aktif fon rozetlerini canlı geri sayımla takip eder.
  * **Canlı Sorgu Laboratuvarı:** Hazır sepet butonları, zorla canlı yenileme (`force=1`) ve tek tıkla önbellek temizleme araçları içerir.
  * **İstek Geçmişi (Live Log):** Son 12 API çağrısının istemci kaynağını, modunu ve milisaniye bazlı süresini kaydeder.
* **512 MB RAM Dostu Mimari:** Render ücretsiz plan bellek sınırını aşmamak için tek Gunicorn worker (`--workers 1 --threads 2`) ve Pandas DataFrame temizliği (`del df` + `gc.collect()`) kullanır.

---

## API Uç Noktaları (Endpoints)

| Metod | Uç Nokta | Parametreler | Açıklama |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | — | Canlı Kontrol Merkezi ve Fon Test Laboratuvarı (HTML) |
| `GET` | `/toplu_fiyat` | `kodlar` (virgülle ayrılmış) | İstenen fonların en güncel birim fiyatlarını JSON döner |
| `GET` | `/toplu_degisim` | `kodlar` (virgülle ayrılmış) | İstenen fonların son iki iş günü arasındaki değişim oranını döner |
| `GET` | `/api/panel_test` | `kodlar`, `force` (`0` veya `1`) | Panel arayüzü için fiyat, değişim, bülten tarihi ve cache süresini döner |
| `GET` | `/api/sistem_durumu` | — | Uptime, RAM kullanımı, önbellek havuzu ve son 12 log kaydını döner |
| `POST` | `/api/cache_temizle` | — | Sunucu RAM önbelleğini sıfırlar |

### Örnek İstek ve Yanıtlar

**İstek:**
```http
GET /toplu_fiyat?kodlar=GTL,KZL,AFT,AK3
```

**Yanıt (`200 OK`):**
```json
{
  "AFT": 0.892415,
  "AK3": 2.110480,
  "GTL": 1.245190,
  "KZL": 3.412055
}
```

---

## Google Sheets (Apps Script) Entegrasyonu

Tablo tarafındaki `FON_TOPLU_CEK` özel fonksiyonu, Render sunucusunun olası yoğunluk yanıtlarını karşılayacak ve uyku modunu engelleyecek şekilde yapılandırılmıştır:

* **Zaman Aşımı (`TIMEOUT_MS`):** `25000` ms (25 saniye)
* **Çift Katmanlı Önbellek (`CacheService`):** 15 dakika taze önbellek + 24 saat yedek kalkan önbellek
* **Keep-Alive Tetikleyicisi (`apiUyandir`):** `08:00 – 02:00` (`GMT+3`) saatleri arasında **10 dakikada bir** ana dizine ping atarak Render'ın 15 dakikalık uyku zamanlayıcısını sıfırlar.

---

## Kurulum ve Sunucu Yapılandırması

### 1. Yerel Ortamda Çalıştırma
```bash
git clone [https://github.com/haktanerenkocan-ai/haktan-finance-api.git](https://github.com/haktanerenkocan-ai/haktan-finance-api.git)
cd haktan-finance-api
pip install -r requirements.txt
python app.py
```

### 2. Render Production Ayarları
* **Build Command:** `pip install -r requirements.txt`
* **Start Command:**
  ```bash
  gunicorn app:app --workers 1 --threads 2 --timeout 120
  ```

---

## Sürüm Geçmişi

* **v5.6.0:** `HEK PYS // Finans API Merkezi` kurumsal arayüzü, `GMT+3` piyasa saati göstergesi, aktif sepet özet istatistikleri ve 30 sn otomatik log izleme eklendi.
* **v5.5.0:** Gömülü karanlık tema kontrol paneli, canlı TEFAS sağlık kontrolü ve istek log kuyruğu (`deque`) eklendi.
* **v5.1.0:** Fon bazlı önbellekleme (`FUND_CACHE`), bellek temizliği (`gc.collect`) ve tek worker Gunicorn yapılandırmasına geçildi.
