/**
 * TEFAS Sheets Bridge - Google Apps Script Entegrasyonu
 * Geliştirici: Haktan Eren Koçan (haktanerenkocan@gmail.com)
 * Lisans: MIT
 *
 * Kurulum ve Kişiselleştirme:
 * 1. Aşağıdaki CONFIG bölümünden API_URL adresinizi girin.
 * 2. İsterseniz MENU_NAME (üst menü adı) ve REFRESH_CELL (yenileme hücresi) ayarlarını değiştirin.
 * 3. Hücre içinde kullanım: =FON_TOPLU_CEK(A2:A6; "fiyat"; $Y$1)
 * 4. Sunucunun uykuya geçmemesi için Tetikleyiciler (Triggers) menüsünden 'apiUyandir'
 *    fonksiyonunu 10 dakikada bir çalışacak şekilde ayarlayın.
 */

var CONFIG = {
  API_URL: "https://SENIN-RENDER-SERVISIN.onrender.com/",
  MENU_NAME: "📊 TEFAS Köprüsü", // Üst menüde görünecek isim (İstediğiniz gibi değiştirebilirsiniz)
  REFRESH_CELL: "Y1",            // Fiyat yenilemeyi tetikleyen boş hücre (Örn: Y1, Z1)
  TIMEOUT_MS: 25000,
  MAX_RETRIES: 3,
  BASE_RETRY_DELAY: 1000,
  FRESH_CACHE_SEC: 900,          // 15 dakika taze önbellek
  BACKUP_CACHE_SEC: 86400,       // 24 saat yedek kalkan önbellek
  SLEEP_START_HOUR: 2,           // Gece 02:00 - 08:00 arası otomatik uyku tasarrufu
  SLEEP_END_HOUR: 8
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(CONFIG.MENU_NAME)
    .addItem('🔄 Fiyatları Yenile', 'otomatikYenile')
    .addItem('⚡ Sunucuyu Uyandır', 'apiUyandir')
    .addToUi();
}

/**
 * TEFAS verilerini toplu çeker ve çift katmanlı önbellekte saklar.
 * @param {Range} fonKodlariAraligi Fon kodlarının bulunduğu hücre aralığı (Örn: A2:A5)
 * @param {string} tip "fiyat" veya "degisim"
 * @param {any} refresh Yenileme tetikleyici hücre referansı (Örn: $Y$1)
 * @customfunction
 */
function FON_TOPLU_CEK(fonKodlariAraligi, tip, refresh) {
  if (!fonKodlariAraligi) return "";

  var kodlar = Array.isArray(fonKodlariAraligi)
    ? fonKodlariAraligi.flat().filter(function(k) { return k && k !== ""; })
    : [fonKodlariAraligi];

  if (kodlar.length === 0) return "";

  var endpoint = tip === "fiyat" ? "toplu_fiyat" : "toplu_degisim";
  var kodlarString = kodlar.join(",").toUpperCase();
  var baseUrl = CONFIG.API_URL.replace(/\/+$/, "") + "/";
  var url = baseUrl + endpoint + "?kodlar=" + kodlarString;

  var rawKey = "FON_" + endpoint + "_" + kodlarString;
  var cacheKey = rawKey.length > 200
    ? "FON_" + Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rawKey)
        .map(function(c) { return (c < 0 ? c + 256 : c).toString(16).padStart(2, '0'); })
        .join('')
    : rawKey;

  var backupKey = "BACKUP_" + cacheKey;
  var cache = CacheService.getScriptCache();

  if (!refresh) {
    var cachedData = cache.get(cacheKey);
    if (cachedData) {
      var data = JSON.parse(cachedData);
      return kodlar.map(function(k) {
        var val = data[k.toUpperCase().trim()];
        return [val !== undefined && val !== null ? Number(val) : 0];
      });
    }
  }

  var beklemeSuresi = CONFIG.BASE_RETRY_DELAY;

  for (var i = 0; i < CONFIG.MAX_RETRIES; i++) {
    try {
      var res = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        timeoutInMillis: CONFIG.TIMEOUT_MS
      });

      var responseCode = res.getResponseCode();

      if (responseCode === 200) {
        var responseText = res.getContentText();
        var parsed = JSON.parse(responseText);

        cache.put(cacheKey, responseText, CONFIG.FRESH_CACHE_SEC);
        cache.put(backupKey, responseText, CONFIG.BACKUP_CACHE_SEC);

        return kodlar.map(function(k) {
          var val = parsed[k.toUpperCase().trim()];
          return [val !== undefined && val !== null ? Number(val) : 0];
        });
      } else if (responseCode >= 400 && responseCode < 500 && responseCode !== 429) {
        break;
      } else {
        throw new Error("HTTP " + responseCode);
      }
    } catch (e) {
      if (i < CONFIG.MAX_RETRIES - 1) {
        Utilities.sleep(beklemeSuresi);
        beklemeSuresi *= 2;
      }
    }
  }

  var backupData = cache.get(backupKey);
  if (backupData) {
    var backupParsed = JSON.parse(backupData);
    return kodlar.map(function(k) {
      var val = backupParsed[k.toUpperCase().trim()];
      return [val !== undefined && val !== null ? Number(val) : 0];
    });
  }

  return kodlar.map(function() { return ["Hata!"]; });
}

/**
 * Tablodaki tetikleyici hücreyi güncelleyerek tüm fiyatları tazeler.
 * Hem üst menüden manuel hem de saatlik tetikleyici ile otomatik çalışabilir.
 */
function otomatikYenile(e) {
  if (e) {
    var saat = new Date().getHours();
    if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) return;
  }
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  sheet.getRange(CONFIG.REFRESH_CELL).setValue(new Date());
  if (!e) {
    SpreadsheetApp.getActiveSpreadsheet().toast(
      "Fiyat yenileme tetiklendi (" + CONFIG.REFRESH_CELL + ").",
      CONFIG.MENU_NAME,
      3
    );
  }
}

/**
 * Render ücretsiz planının 15 dakikalık uyku sınırına takılmaması için
 * hem üst menüden manuel test edilebilir hem de Tetikleyiciler (Triggers)
 * üzerinden 10 dakikada bir otomatik çalıştırılabilir.
 */
function apiUyandir(e) {
  if (e) {
    var saat = new Date().getHours();
    if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) return;
  }
  try {
    var res = UrlFetchApp.fetch(CONFIG.API_URL, { muteHttpExceptions: true });
    if (!e) {
      var kod = res.getResponseCode();
      var mesaj = kod === 200
        ? "Sunucu aktif ve yanıt verdi (HTTP 200)."
        : "Sunucu uyanıyor, yanıt kodu: " + kod;
      SpreadsheetApp.getActiveSpreadsheet().toast(mesaj, CONFIG.MENU_NAME, 4);
    }
  } catch (err) {
    if (!e) {
      SpreadsheetApp.getActiveSpreadsheet().toast(
        "Sunucuya ulaşılamadı: " + err.message,
        CONFIG.MENU_NAME,
        5
      );
    }
  }
}
