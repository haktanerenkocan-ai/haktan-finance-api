/**
 * TEFAS Sheets Bridge - Google Apps Script Entegrasyonu
 * Geliştirici: Haktan Eren Koçan (haktanerenkocan@gmail.com)
 * Lisans: MIT
 *
 * Kurulum:
 * 1. Kendi Render sunucunuzu kurduktan sonra aşağıdaki API_URL adresini güncelleyin.
 * 2. Hücre içinde kullanım: =FON_TOPLU_CEK(A2:A6; "fiyat"; $Y$1)
 * 3. Sunucunun uykuya geçmemesi için 'apiUyandir' fonksiyonuna 10 dakikalık tetikleyici (Trigger) ekleyin.
 */

var CONFIG = {
  API_URL: "https://SENIN-RENDER-SERVISIN.onrender.com/",
  TIMEOUT_MS: 25000,
  MAX_RETRIES: 3,
  BASE_RETRY_DELAY: 1000,
  FRESH_CACHE_SEC: 900,    // 15 dakika taze önbellek
  BACKUP_CACHE_SEC: 86400, // 24 saat yedek kalkan önbellek
  SLEEP_START_HOUR: 2,     // Gece 02:00 - 08:00 arası uyku tasarrufu
  SLEEP_END_HOUR: 8
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📊 TEFAS Köprüsü')
    .addItem('🔄 Fiyatları Yenile', 'otomatikYenile')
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
  var url = CONFIG.API_URL + endpoint + "?kodlar=" + kodlarString;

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

function otomatikYenile() {
  var saat = new Date().getHours();
  if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) return;
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  sheet.getRange("Y1").setValue(new Date());
}

/**
 * Render ücretsiz planının 15 dakikalık uyku sınırına takılmaması için
 * Zaman Odaklı Tetikleyiciler (Triggers) üzerinden 10 dakikada bir çalıştırın.
 */
function apiUyandir() {
  var saat = new Date().getHours();
  if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) return;
  try {
    UrlFetchApp.fetch(CONFIG.API_URL, { muteHttpExceptions: true });
  } catch (e) {}
}
