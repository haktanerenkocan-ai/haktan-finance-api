# HEK PYS // Finans API Merkezi (v5.6)

**HEK Portföy Yönetim Sistemi (Google Sheets)** için geliştirilmiş; TEFAS fon verilerini düşük bellek tüketimi ve akıllı önbellek (cache) mimarisiyle sunan Python/Flask tabanlı REST API ve canlı kontrol paneli.

---

## Özellikler
* **Fon Bazlı Akıllı Önbellek (TTL: 15 Dk):** Aynı fon için gelen ardışık istekleri TEFAS sunucularını yormadan milisaniyeler içinde RAM üzerinden yanıtlar.
* **Canlı Kontrol Merkezi (`/`):** TEFAS aktiflik/bakım durumu, kesintisiz çalışma süresi (Uptime), anlık RAM kullanımı, canlı fon test laboratuvarı ve son API istek loglarını tek ekranda sunar.
* **Düşük Bellek Ayak İzi:** 512 MB RAM sınırına uyumlu tek worker (`--workers 1 --threads 2`) ve otomatik bellek temizliği (`gc.collect`) ile kararlı çalışır.
* **Google Apps Script Uyumlu:** Tablodaki `FON_TOPLU_CEK` formülleriyle doğrudan haberleşen hafif JSON çıktıları üretir.

---

## API Uçları (Endpoints)

| Metod | Uç Nokta (Endpoint) | Açıklama | Örnek Yanıt |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Web tabanlı Canlı Kontrol ve Test Paneli | HTML Arayüz |
| `GET` | `/toplu_fiyat?kodlar=GTL,KZL,AFT,AK3` | Seçili fonların son güncel fiyatlarını döner | `{"GTL": 1.245, "KZL": 3.412}` |
| `GET` | `/toplu_degisim?kodlar=GTL,KZL,AFT,AK3` | Seçili fonların günlük yüzdesel değişimini döner | `{"GTL": 0.0014, "KZL": -0.0021}` |
| `GET` | `/api/sistem_durumu` | Uptime, RAM, önbellek ve log verilerini döner | JSON Telemetri |

---

## Kurulum ve Çalıştırma (Render)

* **Bağımlılıklar:** `flask`, `pytefas`, `gunicorn` (`requirements.txt`)
* **Start Command:**
  ```bash
  gunicorn app:app --workers 1 --threads 2 --timeout 120
