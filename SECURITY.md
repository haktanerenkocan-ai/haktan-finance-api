# Güvenlik Politikası (Security Policy)

## Veri Gizliliği ve Mimari İlkeler

**TEFAS Sheets Bridge**, kullanıcıların kendi bulut sunucularında (Render vb.) bağımsız olarak barındırdığı açık kaynak bir veri köprüsüdür:

- **Merkezi Veri Toplama Yok:** Uygulama herhangi bir merkezi veri tabanına, harici analitik aracına veya geliştirici sunucusuna veri göndermez.
- **Portföy Mahremiyeti:** Google E-Tablolar üzerindeki fon adetleri, maliyetler veya kişisel portföy büyüklükleri API sunucusuna iletilmez; API yalnızca talep edilen fon kodlarını (`AFT`, `KZL` vb.) işler.
- **Erişim Kontrolü (`ADMIN_TOKEN`):** Ortam değişkeni olarak `ADMIN_TOKEN` tanımlandığında, `/health` sağlık kontrolü hariç tüm veri ve yönetim uç noktaları (`/toplu_fiyat`, `/toplu_degisim`, `/api/*`) `X-Api-Key` HTTP başlığıyla şifre koruması altına alınır *(URL üzerinde `?token=` parametresi güvenlik nedeniyle desteklenmez)*. Web kontrol panelinin (`/`) arayüzü herkese açık olsa da panel üzerinden yapılan sorgu ve yönetim işlemleri `ADMIN_TOKEN` doğrulaması gerektirir.
- **Anahtar Saklama ve En Az Yetki:** Apps Script tarafında `API_KEY` değerinin kod içine sabitlenmek yerine **Proje Ayarları > Komut Dosyası Özellikleri (`Script Properties`)** altında tutulması önerilir. Ana `apps_script.js` dosyası Google Drive izni istemez; yedekleme yalnızca isteğe bağlı `opsiyonel_drive_yedek.gs` modülü eklendiğinde etkinleşir.
- **Kötüye Kullanım Koruması:** Tek istekte maksimum fon kodu sınırı (`MAX_FUNDS_PER_REQUEST`), doğrulanmış istekler için IP bazlı hız sınırı (`RATE_LIMIT_PER_MIN`) ve anahtarsız/hatalı anahtarlı istekler için ayrı hız sınırı (`UNAUTH_RATE_LIMIT_PER_MIN`) ile aşırı yük denemeleri engellenir.

## Güvenlik Açığı Bildirimi

Projede bir güvenlik zafiyeti veya hata tespit ederseniz, herkese açık bir Issue açmadan önce doğrudan e-posta üzerinden iletişime geçebilirsiniz:

- **İletişim:** [haktanerenkocan@gmail.com](mailto:haktanerenkocan@gmail.com)
