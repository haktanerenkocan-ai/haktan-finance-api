# TEFAS Sheets Bridge

![Version](https://img.shields.io/badge/version-v6.0.0-10b981?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.11+-3776ab?style=flat-square&logo=python&logoColor=white)
![pytefas](https://img.shields.io/badge/Data-pytefas-f59e0b?style=flat-square)
![Flask](https://img.shields.io/badge/Flask-REST%20API-111827?style=flat-square&logo=flask&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

**Google E-Tablolar (Google Sheets)** üzerinde yatırım fonu portföy takibi yapanlar için geliştirilmiş; **pytefas** altyapısını kullanarak TEFAS verilerini düşük bellek tüketimi, akıllı önbellek (cache) ve gömülü canlı izleme paneliyle sunan açık kaynak Python/Flask veri köprüsü.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/haktanerenkocan-ai/haktan-finance-api)

---

## Nedir ve Neden Çalışır? (Temel Mantık)

Google E-Tablolar, standart `IMPORTXML` veya `IMPORTHTML` formülleriyle TEFAS'ın dinamik JSON altyapısından doğrudan fiyat çekemez. TEFAS sunucularına arka arkaya yapılan doğrudan istekler ise hız sınırına (rate-limit) takılır veya zaman aşımı hatası verir.

**TEFAS Sheets Bridge** bu sorunu üç katmanlı bir yapıyla çözer:
1. **Veri Çekme (`pytefas`):** TEFAS'ın resmi JSON API uçlarına bağlanarak yatırım fonlarının (`YAT`) güncel birim fiyatlarını ve son iki iş günü arasındaki değişim oranlarını çeker.
2. **Akıllı Önbellek (`Flask + RAM Cache`):** Çekilen her fon fiyatını sunucu belleğinde **15 dakika** boyunca saklar. Aynı fon için gelen ardışık istekleri TEFAS'ı tekrar yormadan **1 milisaniyede** yanıtlar ve ücretsiz sunucuların 512 MB RAM sınırını korur.
3. **Google Sheets Entegrasyonu (`apps_script.js`):** Tek bir formülle tablonuzdaki tüm fon kodlarını toplu halde sunucuya gönderir ve gelen fiyatları hücrelerinize otomatik dağıtır.

---

## Sistem Mimarisi

```mermaid
flowchart LR
    GS["Google Sheets<br/>(apps_script.js)"] -->|"/toplu_fiyat<br/>/toplu_degisim"| API["TEFAS Sheets Bridge<br/>(Kendi Render Sunucun)"]
    GS -.->|"10 dk Keep-Alive<br/>(apiUyandir)"| API
    WEB["Tarayıcı / Web Panel<br/>(/)"] -->|"Canlı Test & Log"| API
    API --> CACHE{"Fon Bazlı RAM Cache<br/>(TTL: 15 Dk)"}
    CACHE -->|"Cache Hit (~1 ms)"| API
    CACHE -->|"Cache Miss"| PYTEFAS["pytefas Crawler"]
    PYTEFAS --> TEFAS["TEFAS Resmi API"]
```

---

## Sıfırdan Kurulum Rehberi (5 Dakika)

### Adım 1: Kendi Sunucunuzu Oluşturun
1. Sayfanın başındaki mor **Deploy to Render** butonuna tıklayın ve ücretsiz Render hesabınızla giriş yapın.
2. Servisinize bir isim verip kurulumu başlatın. Kurulum tamamlandığında size özel sunucu adresinizi (örneğin `https://tefas-koprum.onrender.com`) kopyalayın.

### Adım 2: Google E-Tablonuza Kodu Ekleyin
1. Google E-Tablonuzu açın ve üst menüden **Uzantılar > Apps Komut Dosyası (Apps Script)** yolunu izleyin.
2. Açılan editördeki mevcut kodları silin ve bu depodaki [`apps_script.js`](apps_script.js) dosyasının içeriğini yapıştırın.
3. Kodun en üstündeki `API_URL` satırına kendi Render adresinizi yazıp (**Kaydet** / `Ctrl+S`) kaydedin:
   ```javascript
   API_URL: "[https://tefas-koprum.onrender.com/](https://tefas-koprum.onrender.com/)",
   ```
4. **Google E-Tablonuzun sayfasını yenileyin (`F5`).** Sayfa yüklendikten birkaç saniye sonra üst menü çubuğunda **`📊 TEFAS Köprüsü`** adlı yeni bir menü otomatik olarak belirecektir.

### Adım 3: Tablonuzda Formülü Kullanın
Tablonuzda fon kodlarını tek bir sütuna alt alta yazın ve yan sütundaki ilk hücreye aşağıdaki formülü girin:

| Hücre | A (Fon Kodu) | B (Adet / Lot) | C (Güncel Fiyat ₺) | D (Günlük Değişim) | E (Toplam Değer ₺) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 (Başlık)** | `Fon Kodu` | `Adet` | `Güncel Fiyat` | `Günlük Değişim` | `Toplam Değer` |
| **2** | `AFT` | `1500` | `=FON_TOPLU_CEK(A2:A5; "fiyat"; $Y$1)` | `=FON_TOPLU_CEK(A2:A5; "degisim"; $Y$1)` | `=B2*C2` |
| **3** | `GUH` | `800` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B3*C3` |
| **4** | `KZL` | `2200` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B4*C4` |
| **5** | `GTL` | `5000` | *(Otomatik dolar)* | *(Otomatik dolar)* | `=B5*C5` |

* **Formül Parametreleri Nasıl Çalışır?**
  * `A2:A5`: Fon kodlarınızın bulunduğu hücre aralığıdır. Alt satırlara tekrar formül yazmanıza gerek yoktur; tek formül tüm aralığı otomatik doldurur.
  * `"fiyat"` / `"degisim"`: Birim fiyat için `"fiyat"`, günlük yüzdesel değişim için `"degisim"` yazılır.
  * `$Y$1`: Tablonuzdaki **boş bir tetikleyici hücresidir** (isterseniz kod içinden `Z1` veya başka boş bir hücre olarak da değiştirebilirsiniz). Üst menüdeki **`📊 TEFAS Köprüsü > 🔄 Fiyatları Yenile`** seçeneğine tıkladığınızda (Apps Script ilk seferde sizden onay izni isteyecektir), sistem `$Y$1` hücresine o anki saati yazar ve tablodaki tüm fiyatları tazeler.

---

## Önerilen Yapılandırma ve En İyi Kullanım İpuçları

Sistemin kesintisiz ve hatasız çalışması için şu ayarları yapmanız önerilir:

1. **10 Dakikalık Keep-Alive Tetikleyicisi (`apiUyandir`) — Şiddetle Önerilir:**
   Render'ın ücretsiz sunucuları 15 dakika boyunca istek almazsa uyku moduna geçer ve tekrar uyanması 40–50 saniye sürdüğü için Google Sheets ilk istekte zaman aşımı (`Hata!`) verebilir.
   * **Nasıl yapılır?** Apps Script ekranında sol menüden **Tetikleyiciler (Saat ikonu) > Tetikleyici Ekle** yolunu izleyin; fonksiyon olarak **`apiUyandir`**, etkinlik kaynağı olarak **Zamana dayalı**, tür olarak **Dakika sayacı** ve aralık olarak **Her 10 dakikada bir** seçip kaydedin. *(Kod gece 02:00–08:00 arası otomatik uyku tasarrufu yapar).*
2. **Otomatik Fiyat Güncelleme Tetikleyicisi (`otomatikYenile`) — İsteğe Bağlı:**
   Fiyatların siz butona basmadan gün içinde otomatik güncellenmesini istiyorsanız, aynı tetikleyiciler menüsünden **`otomatikYenile`** fonksiyonunu **Saat sayacı > Her saat başı** olarak ekleyebilirsiniz.
3. **Tek Formülle Toplu Sorgulama Yapın:**
   Her fon için ayrı ayrı `=FON_TOPLU_CEK(A2; ...)` yazmak yerine tüm listeyi tek aralıkta (`=FON_TOPLU_CEK(A2:A10; ...)`) verin. Bu sayede 10 fon için 10 ayrı istek yerine **tek bir istek** atılır; hem TEFAS'ın dakikada 6 istek sınırına takılmazsınız hem de sunucu RAM'i minimumda kalır.
4. **Panel Güvenliği (`ADMIN_TOKEN`):**
   Render panelinizin adresini başkalarıyla paylaşıyorsanız, Render **Environment** sekmesinden `ADMIN_TOKEN` değişkenine bir şifre tanımlayın. Böylece paneldeki *"Önbelleği Temizle"* butonu yalnızca sizin şifrenizle çalışır.

---

## Harici Projelerde Kullanım (Python / JavaScript / cURL)

Kurduğunuz sunucuyu Google Sheets dışında kendi yazılımlarınızda da JSON API olarak kullanabilirsiniz:

**Terminal (cURL):**
```bash
curl "[https://tefas-koprum.onrender.com/toplu_fiyat?kodlar=AFT,GUH,KZL](https://tefas-koprum.onrender.com/toplu_fiyat?kodlar=AFT,GUH,KZL)"
```

**Python:**
```python
import requests

url = "[https://tefas-koprum.onrender.com/toplu_fiyat](https://tefas-koprum.onrender.com/toplu_fiyat)"
fiyatlar = requests.get(url, params={"kodlar": "AFT,GUH,KZL,GTL"}).json()
print("AFT Güncel Fiyat:", fiyatlar.get("AFT"))
```

**JavaScript (Fetch):**
```javascript
fetch("[https://tefas-koprum.onrender.com/toplu_degisim?kodlar=AFT,KZL](https://tefas-koprum.onrender.com/toplu_degisim?kodlar=AFT,KZL)")
  .then(res => res.json())
  .then(data => console.log("Günlük Değişimler:", data));
```

---

## Ortam Değişkenleri (Environment Variables)

Python koduna müdahale etmeden Render **Environment** sekmesinden özelleştirebileceğiniz ayarlar:

| Değişken | Varsayılan Değer | Açıklama |
| :--- | :--- | :--- |
| `APP_TITLE` | `TEFAS SHEETS BRIDGE` | Canlı izleme panelinin ana başlığı |
| `APP_SUBTITLE` | `Açık Kaynak TEFAS Veri Köprüsü...` | Panel alt açıklaması |
| `DEFAULT_FUNDS` | `AFT,GUH,KZL,GTL,AK3` | Panelde tek tıkla test edilecek örnek fon sepeti |
| `CACHE_TTL_SEC` | `900` | Önbellek geçerlilik süresi (saniye cinsinden) |
| `ADMIN_TOKEN` | *(Boş)* | Doldurulursa önbellek temizleme işlemi için şifre ister |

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
