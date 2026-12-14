# Güvenlik Politikası (Security Policy)

## Veri Gizliliği ve Mimari İlkeler

**TEFAS Sheets Bridge**, kullanıcıların kendi bulut sunucularında (Render vb.) bağımsız olarak barındırdığı açık kaynak bir veri köprüsüdür:

- **Merkezi Veri Toplama Yok:** Uygulama herhangi bir merkezi veri tabanına, harici analitik aracına veya geliştirici sunucusuna veri göndermez.
- **Portföy Mahremiyeti:** Google E-Tablolar üzerindeki fon adetleri, maliyetler veya kişisel portföy büyüklükleri API sunucusuna iletilmez; API yalnızca talep edilen fon kodlarını (`AFT`, `KZL` vb.) işler.
- **Tam Erişim Kilidi (`ADMIN_TOKEN`):** Ortam değişkeni olarak `ADMIN_TOKEN` tanımlandığında, `/health` sağlık kontrolü hariç tüm veri uç noktaları (`/toplu_fiyat`, `/toplu_degisim`), API kayıtları (`/api/*`) ve web kontrol paneli (`/`) şifre koruması altına alınır.
- **Kötüye Kullanım Koruması:** Tek istekte maksimum fon kodu sınırı (`MAX_FUNDS_PER_REQUEST`) ve IP bazlı hız sınırı (`RATE_LIMIT_PER_MIN`) ile dışarıdan gelebilecek aşırı yük denemeleri engellenir.

## Güvenlik Açığı Bildirimi

Projede bir güvenlik zafiyeti veya hata tespit ederseniz, herkese açık bir Issue açmadan önce doğrudan e-posta üzerinden iletişime geçebilirsiniz:

- **İletişim:** [haktanerenkocan@gmail.com](mailto:haktanerenkocan@gmail.com)
