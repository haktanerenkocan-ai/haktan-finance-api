# TEFAS Sheets Bridge & Portföy Yönetim Motoru *(v7.0.0)*

![Version](https://img.shields.io/badge/version-v7.0.0-10b981?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.11.11-3776ab?style=flat-square&logo=python&logoColor=white)
![pytefas](https://img.shields.io/badge/Data-pytefas%200.4.1-f59e0b?style=flat-square)
![Flask](https://img.shields.io/badge/Flask-REST%20API-111827?style=flat-square&logo=flask&logoColor=white)
![License](https://img.shields.io/badge/License-AGPL%20v3-blue?style=flat-square)

**Google E-Tablolar (Google Sheets)** üzerinde yatırım fonu takibi yapanlar için geliştirilmiş; **YAT** (Yatırım Fonları), **EMK** (Emeklilik Fonları) ve **BYF** (Borsa Yatırım Fonları) verilerini TEFAS üzerinden otomatik çeken, kesintilere karşı çift katmanlı önbellekle koruyan ve isteğe bağlı olarak **FIFO maliyet hesabı, otomatik arşivleme, günlük varlık kaydı ve Google Drive yedekleme** sunan açık kaynak finans altyapısıdır.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/haktanerenkocan-ai/tefas-sheets-bridge)

---

## Bu Proje Size Ne Sağlar? (Hangi Kullanım Size Uygun?)

Proje iki farklı kullanıcı profiline göre tasarlanmıştır. İhtiyacınıza göre yalnızca temel fiyat çekme özelliğini kullanabilir veya tüm portföy motorunu devreye alabilirsiniz:

| Özellik | Seviye 1: Temel Kullanım *(5 Dk Kurulum)* | Seviye 2: Tam Portföy Motoru *(İleri Düzey)* |
| :--- | :--- | :--- |
| **Gereken Sayfa Sayısı** | Tek bir sayfa yeterlidir | `ANA_SAYFA`, `DATA`, `ARSIV`, `BITEN_ISLEMLER`, `XIRR_LOG` |
| **Canlı Fon Fiyatı & Günlük Değişim** | Evet (`=FON_TOPLU_CEK`) | Evet (`=FON_TOPLU_CEK`) |
| **TEFAS Kesinti Koruması (Yedek Cache)** | Evet (6 saat fon bazlı kalkan) | Evet (6 saat fon bazlı kalkan) |
| **FIFO Lot Maliyet Hesaplama** | İsteğe bağlı | Evet (`=FIFO_MALIYET`) |
| **Otomatik Tarih & Kategori Doldurma** | İsteğe bağlı | Evet (`onEdit` tetikleyicisi) |
| **Biten Fon İşlemlerini Arşivleme** | İsteğe bağlı | Evet (`bitenleriArsivle`) |
| **Günlük Varlık & Aylık XIRR Kaydı** | İsteğe bağlı | Evet (`gunlukKayit` / `aylikPerformansKaydet`) |
| **Otomatik Google Drive Yedekleme** | İsteğe bağlı | Evet (7 günlük döngüsel yedek) |

---

## Öne Çıkan Teknik Özellikler (`v7.0.0`)

- **Tüm TEFAS Fon Türleri (`YAT / EMK / BYF`):** Fon kodunun hangi kategoride olduğunu belirtmenize gerek yoktur; sistem tüm türleri otomatik tarar ve tek listede birleştirir.
- **Google 30 Saniye Limit Koruması (`20 sn` Süre Bütçesi):** Google E-Tablolar özel formüllerinin 30 saniyelik katı zaman aşımına düşüp `#ERROR!` vermesini önlemek için **20 saniyelik toplam yürütme bütçesi** (`7.5 sn` tekil istek sınırı) uygulanır. TEFAS yanıt vermezse süre dolmadan döngü kesilir ve yedek önbellek devreye girer.
- **Fon Bazlı Yedek Önbellek (`6 Saat`):** Yedek veriler tüm sepet için tek parça değil, her fon kodu için ayrı saklanır. Tablonuza yeni bir fon eklediğinizde TEFAS bakımda olsa bile mevcut fonlarınızın son sağlam fiyatları korunur.
- **Kısmi Kesinti Toleransı:** Sepetinizdeki geçerli fonların yanında yazım hatalı bir kod varsa veya fon türlerinden biri geçici olarak yanıt vermiyorsa tüm istek iptal edilmez; bulunan fonlar normal getirilir, yalnızca çözülemeyen kod ayrılır.
- **2 Boyutlu Aralık Desteği:** Fon kodlarını alt alta (`A2:A10`), yan yana (`A2:E2`) veya tablo bloğu (`A2:C5`) halinde yazabilirsiniz; aradaki boş satır ve sütunlar kaydırılmadan hizalanır.
- **Web İzleme Paneli & Canlı Test Laboratuvarı:** Kurduğunuz sunucunun adresine tarayıcıdan girdiğinizde RAM kullanımını, kesintisiz çalışma süresini (uptime), önbellekteki fonları ve son 12 API isteğini canlı olarak izleyebilirsiniz.

---

## Sistem Mimarisi

```mermaid
flowchart LR
    GS["Google Sheets<br/>(apps_script.js v7.0.0)"] -->|"/toplu_fiyat<br/>/toplu_degisim"| API["TEFAS Sheets Bridge<br/>(Kendi Sunucun)"]
    GS -.->|"10 dk Keep-Alive<br/>(apiUyandir)"| API
    WEB["Tarayıcı / Web Panel<br/>(/)"] -->|"Canlı Test & Log"| API
    API --> CACHE{"Fon Bazlı RAM Cache<br/>(TTL: 15 Dk)"}
    CACHE -->|"Cache Hit (~1 ms)"| API
    CACHE -->|"Cache Miss / force=1"| PYTEFAS["pytefas Crawler<br/>(YAT / EMK / BYF)"]
    PYTEFAS --> TEFAS["TEFAS Resmi API"]
```

---

## Kurulum Rehberi (Adım Adım)

Kurulum iki parçadan oluşur: **1) Veriyi çeken sunucu (`app.py`)** ve **2) Tablonuza bağlanan komut dosyası (`apps_script.js`)**.

### 1. Adım: Sunucuyu Başlatma (3 Alternatif Yöntem)

#### Seçenek A: Render ile Ücretsiz ve Tek Tıkla Kurulum *(Önerilen)*
1. Sayfanın üstündeki **Deploy to Render** butonuna tıklayın ve GitHub hesabınızla giriş yaparak servisi oluşturun. *(Depodaki `.python-version` dosyası Python `3.11.11` sürümünü otomatik seçerek kurulumu ~40 saniyede tamamlar.)*
2. Render panelinde servisinizin **Environment** sekmesine girin ve **`ADMIN_TOKEN`** adında bir değişken ekleyip karşısına güçlü bir şifre yazın (Türkçe karakter ve özel işaret kullanabilirsiniz).
3. Sayfanın üstündeki `https://sizin-servisiniz.onrender.com` adresini kopyalayın. Tarayıcıdan sonuna `/health` ekleyerek açtığınızda `"status": "ok"` görüyorsanız sunucunuz hazırdır.

#### Seçenek B: Alternatif Bulut Platformları *(Railway, Koyeb, Fly.io veya VPS)*
Herhangi bir Python destekli bulut sunucuda veya kendi Linux VPS'inizde doğrudan Gunicorn ile çalıştırabilirsiniz:
```bash
git clone [https://github.com/haktanerenkocan-ai/tefas-sheets-bridge.git](https://github.com/haktanerenkocan-ai/tefas-sheets-bridge.git)
cd tefas-sheets-bridge
pip install -r requirements.txt
export ADMIN_TOKEN="guclu-sifreniz"
gunicorn app:app --bind 0.0.0.0:5000 --workers 1 --threads 4
```

#### Seçenek C: Yerel Bilgisayarda Çalıştırma *(Test & Geliştirme)*
```bash
git clone [https://github.com/haktanerenkocan-ai/tefas-sheets-bridge.git](https://github.com/haktanerenkocan-ai/tefas-sheets-bridge.git)
cd tefas-sheets-bridge
pip install -r requirements.txt
python app.py
```
*(Sunucu `http://localhost:5000` adresinde başlar. Not: Google E-Tablolar bulutta çalıştığı için yerel bilgisayarınızdaki `localhost` adresine doğrudan erişemez; E-Tablo bağlantısı için Seçenek A veya B gereklidir.)*

---

### 2. Adım: Google E-Tabloya Komut Dosyasını Ekleme

1. Google E-Tablonuzu açın ve üst menüden **Uzantılar > Apps Komut Dosyası (Apps Script)** yolunu izleyin.
2. Editördeki mevcut varsayılan kodları silin ve bu depodaki [`apps_script.js`](apps_script.js) dosyasının tamamını yapıştırın.
3. Kodun en üstündeki `CONFIG` bölümünde yalnızca şu iki satırı kendi bilgilerinizle doldurun:
   ```javascript
   API_URL: "[https://sizin-servisiniz.onrender.com/](https://sizin-servisiniz.onrender.com/)",
   API_KEY: "Render'da ADMIN_TOKEN olarak belirlediğiniz şifre",
   ```
4. `Ctrl + S` ile kaydedin ve Google E-Tablo sekmesine dönüp sayfayı yenileyin (`F5`). Üst menüye **`📊 TEFAS Portföy`** sekmesi eklenecektir.

---

### 3. Adım: Otomatik Tetikleyicileri (Triggers) Kurma

Ücretsiz bulut sunucuların 15 dakika işlem yapılmadığında uykuya geçmesini önlemek ve fiyatların arka planda otomatik güncellenmesi için Apps Script sol menüsünden **Tetikleyiciler (Saat ikonu) > + Tetikleyici Ekle** adımlarını izleyin:

| Çalıştırılacak İşlev | Etkinlik Kaynağı | Zaman Türü / Aralık | Amacı |
| :--- | :--- | :--- | :--- |
| **`apiUyandir`** | Zamana dayalı | Dakika zamanlayıcısı → **10 dakikada bir** | Sunucuyu uyanık tutar (Gece 02:00–08:00 arası otomatik durur) |
| **`otomatikYenile`** | Zamana dayalı | Saat zamanlayıcısı → **Saatte bir** | Tablodaki fiyatları otomatik yeniler |
| **`gunlukKayit`** *(İsteğe bağlı)* | Zamana dayalı | Gün zamanlayıcısı → **18:00 - 19:00** | Piyasa kapanışında günlük net varlığı arşive kaydeder |
| **`otomatikYedekAlVeTemizle`** *(İsteğe bağlı)* | Zamana dayalı | Gün zamanlayıcısı → **23:00 - 00:00** | Tablonun yedeğini Google Drive'a alır (7 günden eskileri siler) |

---

## Seviye 1: Temel Kullanım Formülleri (Sadece Fiyat & Değişim)

Hiçbir ek sayfa oluşturmadan fon kodlarınızı `A2:A6` aralığına alt alta yazıp yan sütunlara şu formülleri girmeniz yeterlidir:

```excel
=FON_TOPLU_CEK(A2:A6; "fiyat"; $Y$1)
=FON_TOPLU_CEK(A2:A6; "degisim"; $Y$1)
```

### Alternatif Formül Yazımları

- **Yatay veya Tek Hücre Kullanımı:**
  ```excel
  =FON_TOPLU_CEK(A2:E2; "fiyat"; $Y$1)
  =FON_TOPLU_CEK(A2; "fiyat"; $Y$1)
  ```
- **Hata Korumalı Değer Hesaplama (Önerilen):**
  Yanlış kod girildiğinde (`"KOD YOK"`) veya kesinti anında (`"Hata!"`) toplam portföy hücresinin `#VALUE!` hatası vermemesi için çarpım sütununda şu formülü kullanın (`B2`: Fiyat, `C2`: Adet):
  ```excel
  =EĞER(ESAYIYSA(B2); B2*C2; 0)
  ```
  *veya metin uyarısı göstermek için:*
  ```excel
  =EĞER(N(B2)>0; B2*C2; "FİYAT BEKLENİYOR")
  ```
- **Manuel Canlı Yenileme:** Üst menüden **📊 TEFAS Portföy > 🔄 Fiyatları Yenile (Canlı)** butonuna bastığınızda hem Google Sheets önbelleği hem de sunucu önbelleği atlanarak (`force=1`) TEFAS'tan anlık veri çekilir.

---

## Seviye 2: Tam Portföy Yönetim Motoru (İsteğe Bağlı Modüller)

Parçalı fon alım-satımlarında gerçek maliyetinizi takip etmek, satıp bitirdiğiniz fonları ana tablodan temizlemek ve günlük/aylık varlık grafiği tutmak isterseniz aşağıdaki sayfa yapısını oluşturabilirsiniz. Sayfa adlarını ve hücre koordinatlarını `apps_script.js` içindeki `CONFIG.SHEETS` ve `CONFIG.CELLS` alanlarından kendi tablonuza göre değiştirebilirsiniz.

### 1. Sayfa ve Sütun Düzeni

| Sayfa Adı | İşlevi | Sütun Yapısı |
| :--- | :--- | :--- |
| **`ANA_SAYFA`** | Ana portföy özeti | `A`: Fon Kodu • `W`: Fon Kategorisi • `Y1`: Yenileme Tetikleyici Hücresi |
| **`DATA`** | Aktif alış/satış işlem defteri | `A`: Tarih • `B`: Fon Kodu • `C`: İşlem Tipi (`Alış` / `Satış`) • `D`: Adet • `E`: Birim Fiyat • `F`: Tutar • `G`: Kategori |
| **`BITEN_ISLEMLER`** | Bakiyesi sıfırlanan fonlar | `DATA` sayfası ile birebir aynı 7 sütun yapısı |
| **`ARSIV`** | Günlük varlık & aylık performans | `A:F`: Tarih, Brüt, Borç, Net (TRY), Net (USD), USD Kuru<br>`J:M`: Ay, Saf Getiri, Brüt XIRR, Net XIRR |
| **`XIRR_LOG`** | İç verim oranı (XIRR) sayfası | `J2`: Brüt XIRR • `K2`: Net XIRR |

### 2. Portföy Modüllerinin Kullanımı

- **FIFO Maliyet Formülü:** Aktif ve kapanan tüm işlemleri tarih sırasına koyar, satılan lotları ilk giren lotlardan düşerek elinizde kalan payların gerçek ağırlıklı ortalama maliyetini hesaplar:
  ```excel
  =FIFO_MALIYET(A2; DATA!A2:G; BITEN_ISLEMLER!A2:G)
  ```
- **Otomatik Kategori ve Tarih (`onEdit`):** `DATA` sayfasında `B` sütununa bir fon kodu yazdığınızda, `A` sütunu boşsa bugünün tarihini atar ve `ANA_SAYFA` `W` sütunundaki kategoriyi bulup `G` sütununa otomatik yazar.
- **Bitenleri Arşivle (`bitenleriArsivle`):** Menüden çalıştırıldığında net adedi sıfırlanmış (`0`) fonlara ait tüm satırları `BITEN_ISLEMLER` sekmesine taşır ve `DATA` defterini sadeleştirir.
- **Günlük Kayıt & Aylık Mühür (`gunlukKayit` / `aylikPerformansKaydet`):** `ANA_SAYFA` üzerindeki net varlık (`P13`), brüt varlık (`L4`), borç (`M31`) ve dolar kuru (`N2`) değerlerini okuyarak `ARSIV` sekmesine tarih damgalı olarak ekler (aynı gün mükerrer kayıt atılmasını engeller).
- **Google Drive Yedekleme (`otomatikYedekAlVeTemizle`):** Google Drive'ınızda `"TEFAS Portföy Yedekleri"` klasörü oluşturur, tablonun kopyasını alır ve 7 günden eski yedekleri otomatik olarak çöp kutusuna taşır.

---

## Sunucu Ortam Değişkenleri (Environment Variables)

Sunucunun davranışını kod değiştirmeden Render **Environment** sekmesinden özelleştirebilirsiniz:

| Değişken | Varsayılan | Açıklama |
| :--- | :--- | :--- |
| `ADMIN_TOKEN` | *(Boş)* | **Önerilen:** Web panelini ve tüm API uç noktalarını kilitleyen erişim anahtarı |
| `CACHE_TTL_SEC` | `900` | Sunucu RAM önbellek süresi (saniye cinsinden, varsayılan 15 dakika) |
| `DEFAULT_FUNDS` | `AFT,GUH,KZL,GTL,AK3` | Web panelinde hızlı test butonları olarak görünen örnek fon kodları |
| `LOOKBACK_DAYS` | `15` | Uzun resmi tatiller ve hafta sonları için geriye dönük taranacak gün sayısı |
| `MAX_FUNDS_PER_REQUEST` | `50` | Tek istekte sorgulanabilecek maksimum fon kodu sayısı |
| `RATE_LIMIT_PER_MIN` | `60` | Kimlik doğrulamalı IP başına dakikalık maksimum istek sınırı |
| `UNAUTH_RATE_LIMIT_PER_MIN` | `20` | `ADMIN_TOKEN` kapalıyken IP başına dakikalık maksimum istek sınırı |
| `APP_TITLE` | `TEFAS SHEETS BRIDGE` | Web kontrol panelinde görünen ana başlık |
| `APP_SUBTITLE` | `Açık Kaynak TEFAS Veri Köprüsü...` | Web kontrol panelinde görünen alt başlık |

---

## API Uç Noktaları ve Hata Mesajları

| Metod | Uç Nokta | Parametreler | Açıklama |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | — | Web Kontrol Paneli ve Canlı Test Laboratuvarı |
| `GET` | `/health` | — | Sade çalışma durumu, sürüm ve uptime kontrolü |
| `GET` | `/toplu_fiyat` | `kodlar`, `force` (`0`/`1`) | Güncel birim fiyatları JSON olarak döndürür |
| `GET` | `/toplu_degisim` | `kodlar`, `force` (`0`/`1`) | Son iki iş günü arasındaki günlük değişim oranlarını döndürür |
| `GET` | `/api/panel_test` | `kodlar`, `force` (`0`/`1`) | Panel arayüzü için bülten tarihi ve kaynak bilgili detaylı yanıt |
| `GET` | `/api/sistem_durumu` | — | Uptime, RAM kullanımı, önbellek durumu ve son 12 istek kaydı |
| `POST` | `/api/cache_temizle` | `X-Api-Key` başlığı | Sunucu RAM önbelleğini sıfırlar |

### Hücrede Görünebilecek Mesajların Anlamı

- **`KOD YOK`:** Yazdığınız kod TEFAS (`YAT`, `EMK`, `BYF`) kayıtlarında bulunamadı. Yazım hatası olup olmadığını kontrol edin.
- **`YETKİSİZ (403)`:** Sunucudaki `ADMIN_TOKEN` ile `apps_script.js` içindeki `CONFIG.API_KEY` eşleşmiyor. Başında/sonunda boşluk kalmadığından emin olun.
- **`HATA` / `Hata!`:** TEFAS geçici olarak yanıt vermiyor ve bu fon için 6 saatlik yedek önbellekte henüz kayıt bulunmuyor. TEFAS erişimi düzeldiğinde otomatik güncellenecektir.

---

## Sıkça Sorulan Sorular (SSS)

- **Portföy bakiyelerim veya alım-satım bilgilerim dışarıya gönderiliyor mu?**
  Hayır. Sunucuya yalnızca fon kodları (`AFT,GUH` gibi) gönderilir. Adet, maliyet ve bakiye bilgileriniz tamamen kendi Google E-Tablonuzda kalır.
- **Hafta sonu veya resmi tatillerde neden fiyat değişmiyor?**
  TEFAS yalnızca iş günlerinde bülten yayınlar. Sistem son 15 iş gününü taradığı için tatil günlerinde açıklanan son geçerli bülten fiyatını ve o günkü değişim oranını göstermeye devam eder.
- **Otomatik testleri kendi bilgisayarımda nasıl çalıştırabilirim?**
  Depo kök dizininde `pytest -v` komutunu çalıştırarak önbellek, kısmi kesinti, yetkilendirme ve hız sınırı birim testlerini doğrulayabilirsiniz.

---

## Güvenlik, Lisans ve İletişim

- **Güvenlik:** Erişim anahtarınız yalnızca HTTP başlığı (`X-Api-Key`) üzerinden iletilir; tarayıcı geçmişinde veya sunucu erişim kayıtlarında görünmez.
- **Geliştirici:** Haktan Eren Koçan ([haktanerenkocan@gmail.com](mailto:haktanerenkocan@gmail.com))
- **Lisans:** [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE) — Kişisel kullanım ve açık kaynak geliştirme tamamen serbesttir; ağ üzerinden hizmet olarak sunulan türev çalışmalarda kaynak kodun açık tutulması zorunludur.

> **Yasal Uyarı:** Bu yazılım yalnızca kişisel portföy takibi ve teknik veri entegrasyonu amacıyla sunulmuştur; herhangi bir yatırım tavsiyesi niteliği taşımaz.
