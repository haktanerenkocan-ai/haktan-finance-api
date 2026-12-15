# TEFAS Sheets Bridge & Portföy Yönetim Motoru *(v7.0.0)*

![Version](https://img.shields.io/badge/version-v7.0.0-10b981?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.11.11-3776ab?style=flat-square&logo=python&logoColor=white)
![pytefas](https://img.shields.io/badge/Data-pytefas%200.4.1-f59e0b?style=flat-square)
![Flask](https://img.shields.io/badge/Flask-REST%20API-111827?style=flat-square&logo=flask&logoColor=white)
![License](https://img.shields.io/badge/License-AGPL%20v3-blue?style=flat-square)

**Google E-Tablolar (Google Sheets)** üzerinde yatırım fonu portföy takibi yapanlar için geliştirilmiş; **pytefas** altyapısını kullanarak **YAT**, **EMK** ve **BYF** türlerindeki TEFAS verilerini **20 saniye süre bütçesi**, **fon bazlı yedek önbellek**, **FIFO maliyet motoru**, **otomatik arşivleme** ve **7 günlük Google Drive yedekleme** özellikleriyle sunan açık kaynak Python/Flask ve Google Apps Script çözümü.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/haktanerenkocan-ai/tefas-sheets-bridge)

---

## Temel Mimari ve `v7.0.0` Özellikleri

1. **Çok Türlü Canlı Veri Köprüsü (`YAT / EMK / BYF`):** TEFAS resmi bültenlerinden son 15 günlük veriyi tarayarak güncel fiyatları ve son iki iş günü arasındaki günlük değişim oranlarını çeker. Kısmi kesintilerde geçerli fonları döndürür, yalnızca çözülemeyen kodları ayırır.
2. **Google 30 Saniye Limit Koruması & Fon Bazlı Yedek Önbellek:** Google E-Tablolar özel formüllerinin 30 saniyelik katı zaman aşımına takılmaması için **20 saniyelik toplam süre bütçesi** (`7.5 sn` tekil istek sınırı) uygular. Her fon kodunu bağımsız yedek önbellekte (`6 saat`) sakladığı için listeye yeni fon ekleseniz dahi kesinti anında mevcut fonların son sağlam fiyatları korunur.
3. **2 Boyutlu Aralık Desteği:** Dikey (`A2:A10`), yatay (`A2:E2`) veya tablo bloklarındaki fon kodlarını aradaki boş hücreleri kaydırmadan hizalar.
4. **Tam Portföy Yönetim Modülleri (`apps_script.js`):**
   - `=FIFO_MALIYET(fonKodu; DATA!A2:G; BITEN_ISLEMLER!A2:G)`: Parçalı alım-satımlarda elde kalan lotların gerçek ağırlıklı ortalama maliyetini hesaplar.
   - `onEdit`: İşlem defterine fon kodu girildiğinde tarihi ve ana sayfadaki fon kategorisini otomatik doldurur.
   - `bitenleriArsivle`: Net adedi sıfırlanan fon işlemlerini tamamlananlar sekmesine taşır.
   - `gunlukKayit` & `aylikPerformansKaydet`: Günlük net varlığı (TRY/USD) ve aylık XIRR getirilerini mühürler.
   - `otomatikYedekAlVeTemizle`: Google Drive'da 7 günlük döngüsel yedek alır ve eski yedekleri temizler.

---

## Güvenlik ve Gizlilik

- **GNU AGPL-3.0 Lisansı:** Tüm kaynak kodlar denetime açıktır; sunucu taraflı ağ hizmetlerinde dahi açık kaynak paylaşım zorunluluğu ile korunur.
- **Sıfır Veri Toplama:** Kurulum kendi Render hesabınızda ve kendi Google E-Tablonuzda çalışır; portföy bakiyeleriniz hiçbir dış sunucuya gönderilmez.
- **Header Tabanlı Kimlik Doğrulama (`ADMIN_TOKEN`):** Erişim anahtarı yalnızca `X-Api-Key` HTTP başlığı üzerinden kabul edilir; URL geçmişine veya sunucu erişim kayıtlarına sızmaz.

---

## Sistem Mimarisi

```mermaid
flowchart LR
    GS["Google Sheets<br/>(apps_script.js v7.0.0)"] -->|"/toplu_fiyat<br/>/toplu_degisim"| API["TEFAS Sheets Bridge<br/>(Kendi Render Sunucun)"]
    GS -.->|"10 dk Keep-Alive<br/>(apiUyandir)"| API
    WEB["Tarayıcı / Web Panel<br/>(/)"] -->|"Canlı Test & Log"| API
    API --> CACHE{"Fon Bazlı RAM Cache<br/>(TTL: 15 Dk)"}
    CACHE -->|"Cache Hit (~1 ms)"| API
    CACHE -->|"Cache Miss / force=1"| PYTEFAS["pytefas Crawler<br/>(YAT / EMK / BYF)"]
    PYTEFAS --> TEFAS["TEFAS Resmi API"]
```

---

## Kurulum Rehberi

### Adım 1: Render Sunucusunu Başlatın
1. Yukarıdaki **Deploy to Render** butonuna tıklayın ve servisinizi oluşturun.
2. Render panelinde **Environment** sekmesine girip **`ADMIN_TOKEN`** değişkenine güçlü bir erişim şifresi tanımlayın.

### Adım 2: Google E-Tablonuza `apps_script.js` Kodunu Ekleyin
1. E-Tablonuzda **Uzantılar > Apps Komut Dosyası (Apps Script)** menüsünü açın.
2. [`apps_script.js`](apps_script.js) içeriğini yapıştırın; `CONFIG.API_URL` ve `CONFIG.API_KEY` alanlarını kendi bilgilerinizle doldurun.
3. Kaydedip (`Ctrl+S`) tabloyu yenileyin (`F5`). Üst menüde **`📊 TEFAS Portföy`** menüsü oluşacaktır.

### Adım 3: Otomatik Tetikleyicileri (Triggers) Kurun
Render ücretsiz planının 15 dakikalık uyku sınırına takılmamak ve fiyatları otomatik yenilemek için Apps Script sol menüsünden **Tetikleyiciler (Triggers) > + Tetikleyici Ekle** adımlarını izleyin:
- **`apiUyandir`** → Zamana dayalı → Dakika zamanlayıcısı → **10 dakikada bir**
- **`otomatikYenile`** → Zamana dayalı → Saat zamanlayıcısı → **Saatte bir** *(Gece 02:00–08:00 arası otomatik uyku tasarrufu aktiftir)*

### Adım 4: Formül Kullanımı
```excel
=FON_TOPLU_CEK(A2:A6; "fiyat"; $Y$1)
=FON_TOPLU_CEK(A2:A6; "degisim"; $Y$1)
=FIFO_MALIYET(A2; DATA!A2:G; BITEN_ISLEMLER!A2:G)
```

---

## Tam Portföy Modülleri Sayfa Yapısı (İsteğe Bağlı)

Yalnızca fiyat çekmek için hiçbir ek sayfaya ihtiyacınız yoktur. Ancak arşivleme, günlük varlık kaydı ve otomatik kategori atama modüllerini kullanmak isterseniz `CONFIG.SHEETS` altındaki sayfa düzeni şu şekildedir:

| Sayfa Adı | İşlevi | Beklenen Sütun Düzeni |
| :--- | :--- | :--- |
| `ANA_SAYFA` | Ana portföy özeti | `A` Sütunu: Fon Kodu, `W` Sütunu: Kategori, `Y1`: Yenileme Tetikleyici |
| `DATA` | Aktif alış/satış defteri | `A`: Tarih, `B`: Fon Kodu, `C`: İşlem (`Alış`/`Satış`), `D`: Adet, `E`: Fiyat, `G`: Kategori |
| `BITEN_ISLEMLER` | Kapanan pozisyonlar | `DATA` sayfası ile birebir aynı 7 sütun |
| `ARSIV` | Günlük & aylık kayıtlar | `A:F`: Tarih, Brüt, Borç, Net (TRY), Net (USD), Kur • `J:M`: Ay, Saf, Brüt, Net XIRR |
| `XIRR_LOG` | Getiri hesaplama sayfası | `J2`: Brüt XIRR, `K2`: Net XIRR |

---

## Sunucu Ortam Değişkenleri (Environment Variables)

| Değişken | Varsayılan | Açıklama |
| :--- | :--- | :--- |
| `ADMIN_TOKEN` | *(Boş)* | **Önerilen:** Web panelini ve tüm veri uç noktalarını kilitleyen erişim şifresi |
| `CACHE_TTL_SEC` | `900` | Sunucu RAM önbellek süresi (saniye cinsinden, varsayılan 15 dk) |
| `DEFAULT_FUNDS` | `AFT,GUH,KZL,GTL,AK3` | Web panelinde hızlı test butonları olarak gösterilen örnek fon kodları |
| `LOOKBACK_DAYS` | `15` | Tatil ve hafta sonları için geriye dönük taranacak gün sayısı |
| `MAX_FUNDS_PER_REQUEST` | `50` | Tek istekte sorgulanabilecek maksimum fon kodu sayısı |
| `RATE_LIMIT_PER_MIN` | `60` | Kimlik doğrulamalı IP başına dakikalık maksimum istek limiti |
| `UNAUTH_RATE_LIMIT_PER_MIN` | `20` | `ADMIN_TOKEN` kapalıyken IP başına dakikalık istek limiti |

---

## API Uç Noktaları ve Hata Kodları

| Metod | Uç Nokta | Parametreler | Açıklama |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | — | Canlı İzleme Paneli ve Test Laboratuvarı |
| `GET` | `/health` | — | Sade çalışma durumu ve sürüm kontrolü |
| `GET` | `/toplu_fiyat` | `kodlar`, `force` (`0`/`1`) | Güncel birim fiyatlar (kısmi sonuç destekli) |
| `GET` | `/toplu_degisim` | `kodlar`, `force` (`0`/`1`) | Günlük yüzdesel değişim oranları |
| `GET` | `/api/panel_test` | `kodlar`, `force` (`0`/`1`) | Panel arayüzü için detaylı bülten verisi |
| `GET` | `/api/sistem_durumu` | — | Uptime, RAM, önbellek ve son 12 istek logu |
| `POST` | `/api/cache_temizle` | `X-Api-Key` başlığı | Sunucu RAM önbelleğini temizler |

### Hücre Çıktı Mesajları
- **`KOD YOK`:** Yazılan fon kodu TEFAS (`YAT`, `EMK`, `BYF`) kayıtlarında bulunamadı.
- **`YETKİSİZ (403)`:** Sunucudaki `ADMIN_TOKEN` ile `apps_script.js` içindeki `CONFIG.API_KEY` eşleşmiyor.
- **`HATA` / `Hata!`:** TEFAS geçici kesintide ve bu fon için 6 saatlik yedek önbellekte henüz kayıt bulunmuyor.

---

## İletişim ve Lisans

- **Geliştirici:** Haktan Eren Koçan ([haktanerenkocan@gmail.com](mailto:haktanerenkocan@gmail.com))
- **Lisans:** [GNU AGPL-3.0 License](LICENSE)

> **Yasal Uyarı:** Bu yazılım yalnızca kişisel portföy takibi ve teknik veri entegrasyonu amacıyla sunulmuştur; herhangi bir yatırım tavsiyesi niteliği taşımaz.
