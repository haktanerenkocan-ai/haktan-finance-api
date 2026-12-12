# TEFAS Sheets Bridge

![Version](https://img.shields.io/badge/version-v6.0.0-10b981?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.11+-3776ab?style=flat-square&logo=python&logoColor=white)
![pytefas](https://img.shields.io/badge/Data-pytefas-f59e0b?style=flat-square)
![Flask](https://img.shields.io/badge/Flask-REST%20API-111827?style=flat-square&logo=flask&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

**Google E-Tablolar (Google Sheets)** üzerinde yatırım fonu portföy takibi yapan kullanıcılar için geliştirilmiş; **pytefas** altyapısını kullanarak TEFAS verilerini düşük bellek tüketimi, fon bazlı akıllı önbellek (cache) ve gömülü canlı izleme paneliyle sunan açık kaynak Python/Flask veri köprüsü.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/haktanerenkocan-ai/haktan-finance-api)

---

## Teknoloji Yığını ve Çalışma Mantığı

* **[pytefas](https://pypi.org/project/pytefas/):** TEFAS'ın resmi JSON API uçlarına doğrudan bağlanarak yatırım fonlarının (`YAT`) güncel birim fiyatlarını ve geçmiş iş günü verilerini çeken temel veri istemcisidir.
* **Flask & Gunicorn:** `pytefas` üzerinden alınan verileri hafif JSON formatına dönüştüren REST API katmanıdır. Ücretsiz bulut sunucuların 512 MB RAM sınırına takılmamak için tek worker (`--workers 1 --threads 2`) ve zorunlu bellek temizliği (`gc.collect()`) ile çalışır.
* **Fon Bazlı Akıllı Önbellek (`FUND_CACHE`):** Her fon kodu bellekte 15 dakika (900 sn) boyunca bağımsız olarak saklanır; TEFAS'ın dakikalık istek limitine takılmadan ardışık sorguları milisaniyeler içinde yanıtlar.
* **Google Apps Script (`apps_script.js`):** Google Sheets hücrelerinden gelen toplu fon sorgularını API'ye iletir, çift katmanlı önbellek (`CacheService`) tutar ve 10 dakikalık tetikleyici ile sunucuyu uyanık tutar.

---

## Sistem Mimarisi

```mermaid
flowchart LR
    GS["Google Sheets<br/>(apps_script.js)"] -->|"/toplu_fiyat<br/>/toplu_degisim"| API["TEFAS Sheets Bridge<br/>(Flask REST API)"]
    GS -.->|"10 dk Keep-Alive<br/>(apiUyandir)"| API
    WEB["Tarayıcı / Web Panel<br/>(/)"] -->|"Canlı Test & Log"| API
    API --> CACHE{"Fon Bazlı RAM Cache<br/>(TTL: 15 Dk)"}
    CACHE -->|"Cache Hit (~1 ms)"| API
    CACHE -->|"Cache Miss"| PYTEFAS["pytefas Crawler"]
    PYTEFAS --> TEFAS["TEFAS Resmi API"]
```

---

## Kullanım Örnekleri

### 1. Google Sheets Portföy Tablosu Örneği

Tablonuzda fon kodlarını tek bir sütuna alt alta yazıp, yan sütuna tek bir formül girerek tüm portföyünüzün fiyatlarını ve günlük değişim oranlarını tek seferde çekebilirsiniz:

| Hücre | A (Fon Kodu) | B (Adet / Lot) | C (Güncel Fiyat ₺) | D (Günlük Değişim) | E (Toplam Değer ₺) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 (Başlık)** | `Fon Kodu` | `Adet` | `Güncel Fiyat` | `Günlük Değişim` | `Toplam Değer` |
| **2** | `AFT` | `1500` | `=FON_TOPLU_CEK(A2:A5; "fiyat"; $Y$1)` | `=FON_TOPLU_CEK(A2:A5; "degisim"; $Y$1)` | `=B2*C2` |
| **3** | `GUH` | `800` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B3*C3` |
| **4** | `KZL` | `2200` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B4*C4` |
| **5** | `GTL` | `5000` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B5*C5` |

> **İpucu:** `C2` ve `D2` hücrelerine yazdığınız formüller dizi (array) olarak çalışır ve `A2:A5` aralığındaki tüm fonların verisini **tek bir API isteğiyle** aşağıya doğru otomatik doldurur. Sağ üst köşedeki **`📊 TEFAS Köprüsü > 🔄 Fiyatları Yenile`** menüsüne bastığınızda `$Y$1` hücresi güncellenir ve tüm tablo tazelenir.

---

### 2. Kendi Kodunuzda / Projelerinizde Kullanım

Kurduğunuz sunucuyu Google Sheets dışında kendi Python scriptlerinizde, web sitenizde veya mobil uygulamalarınızda da doğrudan JSON API olarak kullanabilirsiniz:

**Tarayıcı veya Terminal (cURL) ile Test:**
```bash
curl "[https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat?kodlar=AFT,GUH,KZL](https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat?kodlar=AFT,GUH,KZL)"
```

**Python ile Veri Çekme:**
```python
import requests

url = "[https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat](https://SENIN-RENDER-SERVISIN.onrender.com/toplu_fiyat)"
yanit = requests.get(url, params={"kodlar": "AFT,GUH,KZL,GTL"})
fiyatlar = yanit.json()

print("AFT Güncel Fiyat:", fiyatlar.get("AFT"))
```

**JavaScript (Fetch API) ile Veri Çekme:**
```javascript
fetch("[https://SENIN-RENDER-SERVISIN.onrender.com/toplu_degisim?kodlar=AFT,KZL](https://SENIN-RENDER-SERVISIN.onrender.com/toplu_degisim?kodlar=AFT,KZL)")
  .then(res => res.json())
  .then(degisimler => console.log("Günlük Değişimler:", degisimler));
```

---

## Adım Adım Kurulum Rehberi

1. **Kendi API Sunucunuzu Başlatın:** Sayfanın başındaki **Deploy to Render** butonuna tıklayarak ücretsiz Render hesabınızda saniyeler içinde bağımsız bir servis oluşturun ve size verilen `https://....onrender.com` adresini kopyalayın.
2. **Apps Script Kodunu Ekleyin:** Google E-Tablonuzda **Uzantılar > Apps Komut Dosyası** yolunu izleyin. Bu depodaki [`apps_script.js`](apps_script.js) içeriğini yapıştırın ve `API_URL` satırına kendi Render adresinizi yazıp kaydedin.
3. **Uyku Modunu Engelleyin:** Apps Script sol menüsündeki **Tetikleyiciler (Triggers)** bölümünden `apiUyandir` fonksiyonunu **Zaman Odaklı > 10 dakikada bir** çalışacak şekilde ayarlayın.
4. **Canlı Panelden İzleyin:** Kendi Render adresinizi tarayıcıda açarak TEFAS'ın aktiflik durumunu, sunucu RAM kullanımını, önbellek geri sayımını ve son istek loglarını takip edin.

---

## Ortam Değişkenleri (Environment Variables)

Python koduna dokunmadan Render panelindeki **Environment** sekmesinden şu ayarları özelleştirebilirsiniz:

| Değişken | Varsayılan Değer | Açıklama |
| :--- | :--- | :--- |
| `APP_TITLE` | `TEFAS SHEETS BRIDGE` | Kontrol panelinin ana başlığı |
| `APP_SUBTITLE` | `Açık Kaynak TEFAS Veri Köprüsü...` | Panel alt açıklaması |
| `DEFAULT_FUNDS` | `AFT,GUH,KZL,GTL,AK3` | Panelde tek tıkla test edilecek varsayılan fon sepeti |
| `CACHE_TTL_SEC` | `900` | Önbellek geçerlilik süresi (saniye cinsinden) |
| `ADMIN_TOKEN` | *(Boş)* | Doldurulursa panelden önbellek temizleme işlemi için şifre ister |

---

## API Uç Noktaları (Endpoints)

| Metod | Uç Nokta | Parametreler | Açıklama |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | — | Canlı Kontrol Merkezi ve Fon Test Laboratuvarı (HTML) |
| `GET` | `/toplu_fiyat` | `kodlar` (virgülle ayrılmış) | İstenen fonların en güncel birim fiyatlarını JSON döner |
| `GET` | `/toplu_degisim` | `kodlar` (virgülle ayrılmış) | İstenen fonların son iki iş günü arasındaki değişim oranını döner |
| `GET` | `/api/panel_test` | `kodlar`, `force` (`0` veya `1`) | Panel arayüzü için fiyat, değişim, bülten tarihi ve cache süresini döner |
| `GET` | `/api/sistem_durumu` | — | Uptime, RAM kullanımı, önbellek havuzu ve son 12 log kaydını döner |
| `POST` | `/api/cache_temizle` | `X-Admin-Token` *(İsteğe bağlı)* | Sunucu RAM önbelleğini sıfırlar |

---

## İletişim ve Lisans

* **Geliştirici:** Haktan Eren Koçan
* **E-posta:** [haktanerenkocan@gmail.com](mailto:haktanerenkocan@gmail.com)
* **Lisans:** [MIT License](LICENSE)

> **Yasal Uyarı:** Bu yazılım yalnızca kişisel portföy takibi ve teknik bilgilendirme amaçlıdır; herhangi bir yatırım tavsiyesi niteliği taşımaz.
