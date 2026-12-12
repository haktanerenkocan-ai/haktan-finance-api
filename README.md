# TEFAS Sheets Bridge

![Version](https://img.shields.io/badge/version-v6.0.0-10b981?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.11+-3776ab?style=flat-square&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-REST%20API-111827?style=flat-square&logo=flask&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

**Google E-Tablolar (Google Sheets)** üzerinde yatırım fonu portföy takibi yapan kullanıcılar için geliştirilmiş; TEFAS verilerini düşük bellek tüketimi, fon bazlı akıllı önbellek (cache) ve gömülü canlı izleme paneliyle sunan açık kaynak Python/Flask veri köprüsü.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/haktanerenkocan-ai/haktan-finance-api)

---

## Sistem Mimarisi

```mermaid
flowchart LR
    GS["Google Sheets<br/>(apps_script.js)"] -->|"/toplu_fiyat<br/>/toplu_degisim"| API["TEFAS Sheets Bridge<br/>(Kendi Render Sunucun)"]
    GS -.->|"10 dk Keep-Alive<br/>(apiUyandir)"| API
    WEB["Tarayıcı / Web Panel<br/>(/)"] -->|"Canlı Test & Log"| API
    API --> CACHE{"Fon Bazlı RAM Cache<br/>(TTL: 15 Dk)"}
    CACHE -->|"Cache Hit (~1 ms)"| API
    CACHE -->|"Cache Miss"| TEFAS["TEFAS Resmi API<br/>(pytefas)"]
```

---

## Öne Çıkan Özellikler

* **Tek Tıkla Kendi Sunucuna Kurulum (`render.yaml`):** Yukarıdaki **Deploy to Render** butonunu kullanarak kendi ücretsiz Render hesabınızda saniyeler içinde bağımsız bir örnek (instance) başlatabilirsiniz.
* **Fon Bazlı Akıllı Önbellek (TTL: 15 Dakika):** Her fon kodu (`AFT`, `GUH`, `KZL`, `GTL`, `AK3` vb.) bellekte ayrı anahtarlarla tutulur. Google Sheets veya web panelinden gelen ardışık istekler TEFAS sunucularını yormadan milisaniyeler içinde RAM üzerinden yanıtlanır.
* **Gömülü Canlı Kontrol Merkezi (`/`):** Harici HTML/CSS/JS dosyası gerektirmeden doğrudan sunucu üzerinden servis edilen karanlık temalı izleme arayüzü:
  * **TEFAS Sağlık & Bakım Kontrolü:** TEFAS API erişilebilirliğini ve olası hafta sonu/planlı bakım durumlarını anlık gösterir.
  * **İstanbul (`GMT+3`) Piyasa Saati Göstergesi:** İşlem saatleri, seans dışı ve hafta sonu durumlarını otomatik hesaplar.
  * **Telemetri Kartları:** Kesintisiz çalışma süresi (Uptime), anlık RAM tüketimi (`VmRSS / 512 MB`) ve önbellekteki aktif fon rozetlerini canlı geri sayımla takip eder.
  * **Canlı İstek Geçmişi (Live Log):** Son 12 API çağrısının kaynağını, modunu ve milisaniye bazlı süresini kaydeder.
* **512 MB RAM Dostu Mimari:** Ücretsiz bulut sunucu bellek sınırlarını aşmamak için tek Gunicorn worker (`--workers 1 --threads 2`) ve DataFrame temizliği (`del df` + `gc.collect()`) kullanır.

---

## Ortam Değişkenleri (Environment Variables)

Kendi kurulumunuzda Python koduna müdahale etmeden Render panelindeki **Environment** sekmesinden şu ayarları özelleştirebilirsiniz:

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

## Google Sheets Kurulum Rehberi

1. **API Sunucusunu Başlatın:** Sayfanın başındaki **Deploy to Render** butonuna tıklayarak kendi ücretsiz web servisinizi oluşturun ve size verilen `https://....onrender.com` adresini kopyalayın.
2. **Apps Script Kodunu Ekleyin:** Google E-Tablonuzda **Uzantılar > Apps Komut Dosyası** yolunu izleyin. Bu depodaki [`apps_script.js`](apps_script.js) içeriğini yapıştırın ve `API_URL` satırına kendi Render adresinizi yazıp kaydedin.
3. **Formülleri Kullanın:**
   * Güncel fiyatlar için: `=FON_TOPLU_CEK(A2:A6; "fiyat"; $Y$1)`
   * Günlük değişim oranı için: `=FON_TOPLU_CEK(A2:A6; "degisim"; $Y$1)`
4. **Uyku Modunu Engelleyin:** Apps Script sol menüsündeki **Tetikleyiciler (Triggers)** bölümünden `apiUyandir` fonksiyonunu **Zaman Odaklı > 10 dakikada bir** çalışacak şekilde ayarlayın.

---

## İletişim ve Lisans

* **Geliştirici:** Haktan Eren Koçan
* **E-posta:** [haktanerenkocan@gmail.com](mailto:haktanerenkocan@gmail.com)
* **Lisans:** [MIT License](LICENSE)

> **Yasal Uyarı:** Bu yazılım yalnızca kişisel portföy takibi ve teknik bilgilendirme amaçlıdır; herhangi bir yatırım tavsiyesi niteliği taşımaz.
