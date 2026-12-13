# Güvenlik Politikası (Security Policy)

## Veri Gizliliği ve Mimari İlkeler

**TEFAS Sheets Bridge**, kullanıcıların kendi bulut sunucularında (Render vb.) bağımsız olarak barındırdığı açık kaynak bir veri köprüsüdür:

* Uygulama herhangi bir merkezi veri tabanına veya harici izleme servisine veri göndermez.
* Google E-Tablolar üzerindeki portföy miktarları, maliyetler veya kişisel veriler API sunucusuna iletilmez; API yalnızca talep edilen fon kodlarını (`AFT`, `KZL` vb.) işler.
* Hassas işlemler (`/api/cache_temizle`) isteğe bağlı `ADMIN_TOKEN` ortam değişkeni ile şifre koruması altına alınabilir.

## Güvenlik Açığı Bildirimi

Projede bir güvenlik zafiyeti veya hata tespit ederseniz, herkese açık bir Issue açmadan önce doğrudan e-posta üzerinden iletişime geçebilirsiniz:

* **İletişim:** haktanerenkocan@gmail.com
