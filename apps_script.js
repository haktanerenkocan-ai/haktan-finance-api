/**
 * TEFAS Sheets Bridge - Google Apps Script Entegrasyonu (v6.1.2)
 * Copyright (C) 2026 Haktan Eren Koçan (haktanerenkocan@gmail.com)
 * Lisans: GNU Affero General Public License v3.0 (AGPL-3.0)
 *
 * Kurulum ve Kişiselleştirme:
 * 1. Aşağıdaki CONFIG bölümünden API_URL adresinizi girin.
 * 2. Sunucuda ADMIN_TOKEN tanımladıysanız aynı şifreyi API_KEY alanına yazın.
 * 3. Hücre içinde kullanım: =FON_TOPLU_CEK(A2:A6; "fiyat"; $Y$1)
 * 4. Sunucunun uykuya geçmemesi için Tetikleyiciler (Triggers) menüsünden 'apiUyandir'
 *    fonksiyonunu 10 dakikada bir çalışacak şekilde ayarlayın.
 */

var CONFIG = {
  API_URL: "https://SENIN-RENDER-SERVISIN.onrender.com/",
  API_KEY: "",                   // Sunucuda ADMIN_TOKEN tanımladıysanız aynı anahtarı buraya yazın
  SHEET_NAME: "",                // Yenilenecek sayfa adı (Örn: "Portföy" - Boş bırakılırsa ilk sayfayı günceller)
  MENU_NAME: "📊 TEFAS Köprüsü", // Üst menüde görünecek isim
  REFRESH_CELL: "Y1",            // Fiyat yenilemeyi tetikleyen boş hücre (Örn: Y1, Z1)
  TIMEOUT_MS: 25000,
  MAX_RETRIES: 3,
  BASE_RETRY_DELAY: 1000,
  FRESH_CACHE_SEC: 900,          // 15 dakika taze önbellek
  BACKUP_CACHE_SEC: 21600,       // 6 saat yedek kalkan önbellek (Google CacheService maksimum sınırı)
  SLEEP_START_HOUR: 2,           // Gece 02:00 - 08:00 arası otomatik uyku tasarrufu
  SLEEP_END_HOUR: 8
};

function getAuthHeaders() {
  var headers = {};
  if (CONFIG.API_KEY && String(CONFIG.API_KEY).trim() !== "") {
    headers["X-Api-Key"] = encodeURIComponent(String(CONFIG.API_KEY).trim());
  }
  return headers;
}

function md5Hex(metin) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, metin)
    .map(function(c) { return (c < 0 ? c + 256 : c).toString(16).padStart(2, "0"); })
    .join("");
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(CONFIG.MENU_NAME)
    .addItem('🔄 Fiyatları Yenile', 'otomatikYenile')
    .addItem('⚡ Sunucuyu Uyandır', 'apiUyandir')
    .addToUi();
}

/**
 * TEFAS verilerini toplu çeker, boş satırları kaydırmadan hizalar ve çift katmanlı önbellekte saklar.
 * @param {Range} fonKodlariAraligi Fon kodlarının bulunduğu hücre aralığı (Örn: A2:A5)
 * @param {string} tip "fiyat" veya "degisim"
 * @param {any} refresh Yenileme tetikleyici hücre referansı (Örn: $Y$1)
 * @customfunction
 */
function FON_TOPLU_CEK(fonKodlariAraligi, tip, refresh) {
  if (fonKodlariAraligi === null || fonKodlariAraligi === undefined || fonKodlariAraligi === "") {
    return "";
  }

  // Satır hizasını korumak için boş hücreleri listeden atmıyoruz
  var satirlar = Array.isArray(fonKodlariAraligi)
    ? fonKodlariAraligi.map(function(row) {
        var hucre = Array.isArray(row) ? row[0] : row;
        return hucre !== null && hucre !== undefined ? String(hucre).trim().toUpperCase() : "";
      })
    : [String(fonKodlariAraligi).trim().toUpperCase()];

  var benzersizKodlar = [];
  var gorulen = {};
  for (var idx = 0; idx < satirlar.length; idx++) {
    var k = satirlar[idx];
    if (k !== "" && !gorulen[k]) {
      gorulen[k] = true;
      benzersizKodlar.push(k);
    }
  }

  if (benzersizKodlar.length === 0) {
    return satirlar.map(function() { return [""]; });
  }

  function mapSonuc(dataObj) {
    return satirlar.map(function(kod) {
      if (kod === "") return [""];
      var val = dataObj[kod];
      if (val === undefined || val === null) return ["KOD YOK"];
      if (typeof val === "string") return [val];
      return [Number(val)];
    });
  }

  var endpoint = tip === "fiyat" ? "toplu_fiyat" : "toplu_degisim";
  var kodlarString = benzersizKodlar.join(",");
  var baseUrl = CONFIG.API_URL.replace(/\/+$/, "") + "/";

  var refreshTag = (refresh !== undefined && refresh !== null && String(refresh).trim() !== "")
    ? String(refresh).trim()
    : "0";

  // Elle "Fiyatları Yenile" basıldığında sunucu önbelleği de atlanır (force=1)
  var isForceRefresh = refreshTag.indexOf("FORCE_") === 0;
  var url = baseUrl + endpoint + "?kodlar=" + encodeURIComponent(kodlarString) + (isForceRefresh ? "&force=1" : "");

  var rawFreshKey = "FRESH_" + endpoint + "_" + refreshTag + "_" + kodlarString;
  var cacheKey = rawFreshKey.length > 200 ? "FRESH_" + md5Hex(rawFreshKey) : rawFreshKey;

  var rawBackupKey = "BACKUP_" + endpoint + "_" + kodlarString;
  var backupKey = rawBackupKey.length > 200 ? "BACKUP_" + md5Hex(rawBackupKey) : rawBackupKey;

  var cache = CacheService.getScriptCache();

  var cachedData = cache.get(cacheKey);
  if (cachedData) {
    return mapSonuc(JSON.parse(cachedData));
  }

  var beklemeSuresi = CONFIG.BASE_RETRY_DELAY;

  for (var i = 0; i < CONFIG.MAX_RETRIES; i++) {
    try {
      var res = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        timeoutInMillis: CONFIG.TIMEOUT_MS,
        headers: getAuthHeaders()
      });

      var responseCode = res.getResponseCode();

      if (responseCode === 200) {
        var responseText = res.getContentText();
        var parsed = JSON.parse(responseText);

        cache.put(cacheKey, responseText, CONFIG.FRESH_CACHE_SEC);
        cache.put(backupKey, responseText, CONFIG.BACKUP_CACHE_SEC);

        return mapSonuc(parsed);
      } else if (responseCode === 403) {
        return satirlar.map(function(k) { return [k === "" ? "" : "YETKİSİZ (403)"]; });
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

  // TEFAS kesintisinde (503) veya ağ hatasında yedek önbelleği bozmadan eski sağlam veriyi döndür
  var backupData = cache.get(backupKey);
  if (backupData) {
    return mapSonuc(JSON.parse(backupData));
  }

  return satirlar.map(function(k) { return [k === "" ? "" : "Hata!"]; });
}

/**
 * Hedef sayfadaki tetikleyici hücreyi güncelleyerek tüm fiyatları tazeler.
 * Menüden elle çalıştırıldığında sunucu cache'ini de atlar (FORCE_).
 */
function otomatikYenile(e) {
  if (e) {
    var saat = new Date().getHours();
    if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) return;
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hedefAd = CONFIG.SHEET_NAME ? String(CONFIG.SHEET_NAME).trim() : "";
  var sheet = hedefAd !== "" ? ss.getSheetByName(hedefAd) : ss.getSheets()[0];

  if (!sheet) {
    sheet = ss.getActiveSheet();
  }

  var damga = new Date().toISOString();
  var hucreDegeri = e ? damga : ("FORCE_" + damga);
  sheet.getRange(CONFIG.REFRESH_CELL).setValue(hucreDegeri);

  if (!e) {
    ss.toast(
      "Canlı fiyat yenileme tetiklendi (" + sheet.getName() + "!" + CONFIG.REFRESH_CELL + ").",
      CONFIG.MENU_NAME,
      3
    );
  }
}

/**
 * Render ücretsiz planının 15 dakikalık uyku sınırına takılmaması için
 * sunucuyu periyodik olarak ayakta tutar.
 */
function apiUyandir(e) {
  if (e) {
    var saat = new Date().getHours();
    if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) return;
  }
  try {
    var baseUrl = CONFIG.API_URL.replace(/\/+$/, "") + "/health";
    var res = UrlFetchApp.fetch(baseUrl, {
      muteHttpExceptions: true,
      headers: getAuthHeaders()
    });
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
