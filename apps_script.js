/**
 * ============================================================================
 * TEFAS SHEETS BRIDGE & PORTFÖY YÖNETİM SİSTEMİ (PYS) — Google Apps Script
 * Sürüm: v7.1.1
 * Lisans: GNU Affero General Public License v3.0 (AGPL-3.0)
 * ============================================================================
 */

var SCRIPT_VERSION = "v7.1.1";

var CONFIG = {
  // Dağıttığınız Python API sunucusunun adresi (sonunda / ile)
  API_URL: "https://SIZIN-SERVIS-ADINIZ.onrender.com/",
  // Sunucudaki ADMIN_TOKEN ile birebir aynı gizli anahtar
  API_KEY: "",

  // Süre bütçesi ve ağ ayarları (Google 30 sn özel fonksiyon limitine uygun)
  FIRST_TRY_TIMEOUT_MS: 12000,   // İlk deneme: Render soğuk başlangıç (cold start) için 12 sn
  RETRY_TIMEOUT_MS: 4500,        // Sonraki denemeler: 4.5 sn
  MAX_TOTAL_BUDGET_MS: 20000,    // Toplam yürütme bütçesi: 20 sn (kalan 10 sn yedek kurtarma için)
  MAX_RETRIES: 2,

  // İki katmanlı önbellek süreleri (saniye)
  FRESH_CACHE_SEC: 900,          // 15 dakika taze önbellek (yalnızca tam canlı çekimde yazılır)
  BACKUP_CACHE_SEC: 21600,       // 6 saat (21.600 sn) fon bazlı kalkan önbellek

  // Muhasebe tercihi: Nakit temettü/kupon ödemesi kalan lotların maliyetini düşürsün mü?
  TEMETTU_MALIYET_DUSUR: true,

  // Gece otomatik tetikleyici uyku aralığı (bulut kotası tasarrufu)
  SLEEP_START_HOUR: 2,
  SLEEP_END_HOUR: 8,

  // Sayfa adları
  SHEETS: {
    ANA: "ANA_SAYFA",
    DATA: "DATA",
    BITEN: "BITEN_ISLEMLER",
    ARSIV: "ARSIV",
    XIRR: "XIRR_LOG",
    NOTLAR: "SİSTEM_NOTLARI"
  }
};

var AYLAR_TR = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
];

/**
 * Türkçe karakter duyarlı işlem türü normalleştirici.
 * İzin verilen türler dışındaki girişler için "BILINMEYEN" döndürür.
 */
function normalizeIslemTuru(rawTip) {
  var s = String(rawTip || "").trim();
  if (!s) return "BOS";

  // Türkçe büyük harfe çevirip aksanları sadeleştir
  var upper = s.toLocaleUpperCase("tr-TR")
    .replace(/Ç/g, "C")
    .replace(/Ğ/g, "G")
    .replace(/İ/g, "I")
    .replace(/I/g, "I")
    .replace(/Ö/g, "O")
    .replace(/Ş/g, "S")
    .replace(/Ü/g, "U")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");

  if (upper === "ALIS" || upper === "ALIM") return "ALIS";
  if (upper === "SATIS" || upper === "SATIM") return "SATIS";
  if (upper === "TEMETTU" || upper === "KUPON") return "TEMETTU";
  if (upper === "BEDELSIZ" || upper === "BEDELSIZ PAY") return "BEDELSIZ";
  if (upper === "TASFIYE") return "TASFIYE";

  return "BILINMEYEN";
}

/**
 * Türkçe ("1.234,56") ve uluslararası ("1,234.56" / "0.150563") sayı metinlerini güvenle ayrıştırır.
 */
function safeParseFloat(v) {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return isNaN(v) ? 0 : v;

  var s = String(v).replace(/[^0-9,.-]/g, "").trim();
  if (!s || s === "-" || s === "." || s === ",") return 0;

  var lastComma = s.lastIndexOf(",");
  var lastDot = s.lastIndexOf(".");

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Türkçe biçim: 1.234,56 -> 1234.56
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      // İngilizce biçim: 1,234.56 -> 1234.56
      s = s.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    var commaCount = (s.match(/,/g) || []).length;
    s = commaCount > 1 ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (lastDot !== -1) {
    var dotCount = (s.match(/\./g) || []).length;
    if (dotCount > 1) s = s.replace(/\./g, "");
  }

  var num = parseFloat(s);
  return isNaN(num) ? 0 : num;
}

function safeToast_(ss, msg, title, sec) {
  try {
    if (ss) ss.toast(msg, title || "Portföy Yöneticisi", sec || 5);
  } catch (e) {
    Logger.log("[TOAST] " + msg);
  }
}

function formatEpochTr_(epochMs) {
  if (!epochMs || isNaN(epochMs)) return "";
  var tz = Session.getScriptTimeZone() || "Europe/Istanbul";
  return Utilities.formatDate(new Date(Number(epochMs)), tz, "dd.MM.yyyy HH:mm");
}

function formatAgeTr_(diffMs) {
  if (diffMs < 0) diffMs = 0;
  var totalMin = Math.floor(diffMs / 60000);
  if (totalMin < 1) return "Az önce";
  if (totalMin < 60) return totalMin + " dk önce";
  var hours = Math.floor(totalMin / 60);
  var mins = totalMin % 60;
  return mins > 0 ? (hours + " sa " + mins + " dk önce") : (hours + " sa önce");
}

/**
 * E-Tablo açıldığında üst menüyü oluşturur.
 */
function onOpen() {
  var ui = SpreadsheetApp.getUi();
  ui.createMenu("📊 Portföy Yöneticisi")
    .addItem("🔄 Fiyatları Yenile (Canlı)", "manuelCanliYenile")
    .addItem("⚡ Sunucuyu Uyandır", "apiUyandirManuel")
    .addSeparator()
    .addItem("🧹 Bitenleri Arşivle", "bitenleriArsivle")
    .addItem("📈 Günlük Kayıt Al", "gunlukKayit")
    .addItem("📆 Aylık Performans Mühürle", "aylikPerformansKaydet")
    .addSeparator()
    .addItem("💾 Drive Yedeği Al (Opsiyonel Modül)", "driveYedekTetikle")
    .addToUi();
}

/**
 * DATA sayfasında fon kodu seçildiğinde kategori sütununu otomatik doldurur.
 */
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    var sheet = e.range.getSheet();
    if (sheet.getName() !== CONFIG.SHEETS.DATA) return;

    var row = e.range.getRow();
    var col = e.range.getColumn();
    // B sütunu (2): Fon Kodu, G sütunu (7): Kategori
    if (row < 2 || col !== 2) return;

    var fonKodu = String(e.value || "").trim().toUpperCase();
    if (!fonKodu) return;

    var ss = e.source;
    var ana = ss.getSheetByName(CONFIG.SHEETS.ANA);
    if (!ana) return;

    // ANA_SAYFA W2:X30 eşleştirme tablosundan kategori bul
    var mapData = ana.getRange("W2:X40").getValues();
    for (var i = 0; i < mapData.length; i++) {
      if (String(mapData[i][0] || "").trim().toUpperCase() === fonKodu) {
        var kategori = String(mapData[i][1] || "").trim();
        if (kategori) {
          sheet.getRange(row, 7).setValue(kategori);
        }
        break;
      }
    }
  } catch (err) {
    Logger.log("onEdit hata: " + err);
  }
}

/**
 * Toplu fon fiyatı veya günlük değişim oranı çeker.
 * @param {Range} fonKodlariAraligi Fon kodları aralığı (yatay, dikey veya 2B)
 * @param {string} tip "fiyat" veya "degisim"
 * @param {any} yenileTetikleyici Önbellek kırıcı hücre ($Y$1)
 * @customfunction
 */
function FON_TOPLU_CEK(fonKodlariAraligi, tip, yenileTetikleyici) {
  var isMatrix = Array.isArray(fonKodlariAraligi);
  var grid = isMatrix ? fonKodlariAraligi : [[fonKodlariAraligi]];
  var rows = grid.length;
  var cols = grid[0].length;

  var endpoint = (String(tip || "fiyat").trim().toLowerCase() === "degisim")
    ? "toplu_degisim"
    : "toplu_fiyat";

  var force = String(yenileTetikleyici || "").indexOf("FORCE_") === 0;
  var uniqueFunds = [];
  var seen = {};

  for (var r = 0; r < rows; r++) {
    for (var c = 0; c < cols; c++) {
      var fk = String(grid[r][c] || "").trim().toUpperCase();
      if (fk && !seen[fk]) {
        seen[fk] = true;
        uniqueFunds.push(fk);
      }
    }
  }

  if (uniqueFunds.length === 0) {
    return isMatrix ? grid.map(function(row) { return row.map(function() { return ""; }); }) : "";
  }

  var cache = CacheService.getScriptCache();
  var sortedKey = uniqueFunds.slice().sort().join(",");
  var freshCacheKey = "FRESH_" + endpoint + "_" + sortedKey;

  // 1. Taze önbellek kontrolü (force aktif değilse)
  if (!force) {
    var cachedRaw = cache.get(freshCacheKey);
    if (cachedRaw) {
      try {
        var cachedMap = JSON.parse(cachedRaw);
        return buildOutputGrid_(grid, cachedMap, isMatrix);
      } catch (e) {}
    }
  }

  // 2. API isteği (20 sn toplam bütçe + soğuk başlangıç uyumlu ilk deneme)
  var baseUrl = String(CONFIG.API_URL || "").replace(/\/+$/, "");
  if (!baseUrl || baseUrl.indexOf("SIZIN-SERVIS-ADINIZ") !== -1) {
    return buildErrorGrid_(grid, "API_URL Ayarlanmadı", isMatrix);
  }

  var queryUrl = baseUrl + "/" + endpoint + "?kodlar=" + encodeURIComponent(uniqueFunds.join(",")) + (force ? "&force=1" : "");
  var headers = {};
  if (CONFIG.API_KEY) {
    headers["X-Api-Key"] = String(CONFIG.API_KEY).trim();
  }

  var startTime = Date.now();
  var apiData = null;
  var authError = false;

  for (var attempt = 0; attempt <= CONFIG.MAX_RETRIES; attempt++) {
    var elapsed = Date.now() - startTime;
    var remaining = CONFIG.MAX_TOTAL_BUDGET_MS - elapsed;
    if (remaining <= 1000) break;

    var reqTimeout = (attempt === 0)
      ? Math.min(CONFIG.FIRST_TRY_TIMEOUT_MS, remaining)
      : Math.min(CONFIG.RETRY_TIMEOUT_MS, remaining);

    try {
      var res = UrlFetchApp.fetch(queryUrl, {
        method: "get",
        headers: headers,
        muteHttpExceptions: true,
        timeout: reqTimeout
      });
      var code = res.getResponseCode();
      if (code === 401 || code === 403) {
        authError = true;
        break;
      }
      if (code === 200) {
        apiData = JSON.parse(res.getContentText());
        break;
      }
    } catch (e) {
      // Zaman aşımı veya geçici ağ hatası: bütçe elveriyorsa tekrar dene
    }

    if (attempt < CONFIG.MAX_RETRIES && (Date.now() - startTime) < CONFIG.MAX_TOTAL_BUDGET_MS - 1500) {
      Utilities.sleep(400);
    }
  }

  if (authError) {
    return buildErrorGrid_(grid, "YETKİSİZ (403)", isMatrix);
  }

  // 3. Yanıtı işle ve fon bazlı kalkan önbellek ile birleştir
  var finalMap = {};
  var nowEpoch = String(Date.now());
  var backupPutBatch = {};
  var hasBackupOrError = false;

  for (var i = 0; i < uniqueFunds.length; i++) {
    var fund = uniqueFunds[i];
    var backupValKey = "BACKUP_" + endpoint + "_" + fund;
    var backupTsKey = "BACKUP_TS_" + fund;
    var rawVal = apiData ? apiData[fund] : undefined;

    if (rawVal !== undefined && rawVal !== null && rawVal !== "HATA" && !isNaN(Number(rawVal))) {
      var numVal = Number(rawVal);
      finalMap[fund] = numVal;
      backupPutBatch[backupValKey] = String(numVal);
      backupPutBatch[backupTsKey] = nowEpoch;
    } else {
      // Kısmi veya tam kesinti: 6 saatlik fon bazlı yedek önbelleğe başvur
      hasBackupOrError = true;
      var savedBackup = cache.get(backupValKey);
      if (savedBackup !== null && savedBackup !== undefined && !isNaN(Number(savedBackup))) {
        finalMap[fund] = Number(savedBackup);
      } else {
        finalMap[fund] = "Hata!";
      }
    }
  }

  if (Object.keys(backupPutBatch).length > 0) {
    try {
      cache.putAll(backupPutBatch, CONFIG.BACKUP_CACHE_SEC);
    } catch (e) {}
  }

  // Kritik kural (#2): Yedekten kurtarılan eski veriyi ASLA 15 dakikalık taze önbelleğe yazma
  if (!hasBackupOrError) {
    try {
      cache.put(freshCacheKey, JSON.stringify(finalMap), CONFIG.FRESH_CACHE_SEC);
    } catch (e) {}
  }

  return buildOutputGrid_(grid, finalMap, isMatrix);
}

function buildOutputGrid_(grid, valueMap, isMatrix) {
  var out = grid.map(function(row) {
    return row.map(function(cell) {
      var fk = String(cell || "").trim().toUpperCase();
      if (!fk) return "";
      return (fk in valueMap) ? valueMap[fk] : "Hata!";
    });
  });
  return isMatrix ? out : out[0][0];
}

function buildErrorGrid_(grid, msg, isMatrix) {
  var out = grid.map(function(row) {
    return row.map(function(cell) {
      return String(cell || "").trim() ? msg : "";
    });
  });
  return isMatrix ? out : out[0][0];
}

/**
 * Gösterilen fiyatların en son ne zaman canlı çekildiğini döndürür.
 * Portföydeki en eski fon verisini baz alır ve yedek veri kullanılıyorsa belirtir.
 * @param {Range} fonKodlariAraligi Fon kodları aralığı
 * @param {any} yenileTetikleyici Tetikleyici hücre ($Y$1)
 * @customfunction
 */
function VERI_ZAMANI(fonKodlariAraligi, yenileTetikleyici) {
  var grid = Array.isArray(fonKodlariAraligi) ? fonKodlariAraligi : [[fonKodlariAraligi]];
  var cache = CacheService.getScriptCache();
  var keys = [];
  var seen = {};

  for (var r = 0; r < grid.length; r++) {
    for (var c = 0; c < grid[0].length; c++) {
      var fk = String(grid[r][c] || "").trim().toUpperCase();
      if (fk && !seen[fk]) {
        seen[fk] = true;
        keys.push("BACKUP_TS_" + fk);
      }
    }
  }

  if (keys.length === 0) return "";
  var found = cache.getAll(keys);
  var timestamps = [];

  for (var i = 0; i < keys.length; i++) {
    var ts = Number(found[keys[i]]);
    if (ts && !isNaN(ts)) {
      timestamps.push(ts);
    }
  }

  if (timestamps.length === 0) return "Bekleniyor...";

  // Sayısal karşılaştırma ile aralıktaki EN ESKİ damgayı seç
  var oldestMs = Math.min.apply(null, timestamps);
  var formatted = formatEpochTr_(oldestMs);
  var isStale = (Date.now() - oldestMs) > (CONFIG.FRESH_CACHE_SEC * 1000);

  return isStale ? (formatted + " (Yedek)") : formatted;
}

/**
 * Gösterilen fiyatların ne kadar süre önce güncellendiğini insan okunur biçimde gösterir.
 * @param {Range} fonKodlariAraligi Fon kodları aralığı
 * @param {any} yenileTetikleyici Tetikleyici hücre ($Y$1)
 * @customfunction
 */
function VERI_YASI(fonKodlariAraligi, yenileTetikleyici) {
  var grid = Array.isArray(fonKodlariAraligi) ? fonKodlariAraligi : [[fonKodlariAraligi]];
  var cache = CacheService.getScriptCache();
  var keys = [];
  var seen = {};

  for (var r = 0; r < grid.length; r++) {
    for (var c = 0; c < grid[0].length; c++) {
      var fk = String(grid[r][c] || "").trim().toUpperCase();
      if (fk && !seen[fk]) {
        seen[fk] = true;
        keys.push("BACKUP_TS_" + fk);
      }
    }
  }

  if (keys.length === 0) return "";
  var found = cache.getAll(keys);
  var timestamps = [];

  for (var i = 0; i < keys.length; i++) {
    var ts = Number(found[keys[i]]);
    if (ts && !isNaN(ts)) timestamps.push(ts);
  }

  if (timestamps.length === 0) return "Veri yok";

  var oldestMs = Math.min.apply(null, timestamps);
  var ageMs = Date.now() - oldestMs;
  var label = formatAgeTr_(ageMs);
  return ageMs > (CONFIG.FRESH_CACHE_SEC * 1000) ? (label + " (Yedek)") : label;
}

/**
 * İlk Giren İlk Çıkar (FIFO) yöntemine göre elde kalan lotların ağırlıklı ortalama birim maliyetini hesaplar.
 * @param {string} fonKodu Hedef fon kodu
 * @param {Range} dataAraligi DATA!$A$2:$G aralığı
 * @param {Range} bitenAraligi BITEN_ISLEMLER!$A$2:$G aralığı
 * @customfunction
 */
function FIFO_MALIYET(fonKodu, dataAraligi, bitenAraligi) {
  var hedef = String(fonKodu || "").trim().toUpperCase();
  if (!hedef) return 0;

  var tumSatirlar = [];
  function ekle(aralik) {
    if (!Array.isArray(aralik)) return;
    for (var i = 0; i < aralik.length; i++) {
      var r = aralik[i];
      if (!r || r.length < 4) continue;
      var fk = String(r[1] || "").trim().toUpperCase();
      if (fk === hedef) {
        tumSatirlar.push({ row: r, idx: tumSatirlar.length });
      }
    }
  }

  ekle(bitenAraligi);
  ekle(dataAraligi);

  if (tumSatirlar.length === 0) return 0;

  // Tarihe göre kronolojik sırala (aynı günde giriş sırasını koru)
  tumSatirlar.sort(function(a, b) {
    var tA = a.row[0] instanceof Date ? a.row[0].getTime() : new Date(a.row[0]).getTime();
    var tB = b.row[0] instanceof Date ? b.row[0].getTime() : new Date(b.row[0]).getTime();
    if (isNaN(tA)) tA = 0;
    if (isNaN(tB)) tB = 0;
    return tA !== tB ? (tA - tB) : (a.idx - b.idx);
  });

  var stok = []; // { a: adet, f: birimMaliyet }

  for (var i = 0; i < tumSatirlar.length; i++) {
    var r = tumSatirlar[i].row;
    var tur = normalizeIslemTuru(r[2]);
    var adet = safeParseFloat(r[3]);
    var fiyat = safeParseFloat(r[4]);
    var tutar = r.length > 5 ? safeParseFloat(r[5]) : (adet * fiyat);

    if (tur === "BOS") continue;

    if (tur === "BILINMEYEN") {
      throw new Error("Geçersiz işlem türü ('" + r[2] + "'). İzin verilenler: Alış, Satış, Temettü, Kupon, Bedelsiz, Tasfiye.");
    }

    if (tur === "ALIS") {
      if (adet > 0) {
        var birimFiyat = fiyat > 0 ? fiyat : (tutar > 0 ? tutar / adet : 0);
        stok.push({ a: adet, f: birimFiyat });
      }
    } else if (tur === "BEDELSIZ") {
      if (adet > 0) {
        stok.push({ a: adet, f: 0 });
      }
    } else if (tur === "TEMETTU") {
      // Nakit temettü/kupon: isteğe bağlı olarak mevcut stok maliyetini düşürür
      if (CONFIG.TEMETTU_MALIYET_DUSUR && tutar > 0 && stok.length > 0) {
        var kalanTemettu = tutar;
        for (var k = 0; k < stok.length && kalanTemettu > 0; k++) {
          var lotDegeri = stok[k].a * stok[k].f;
          if (lotDegeri <= kalanTemettu) {
            kalanTemettu -= lotDegeri;
            stok[k].f = 0;
          } else {
            stok[k].f = (lotDegeri - kalanTemettu) / stok[k].a;
            kalanTemettu = 0;
          }
        }
      }
    } else if (tur === "SATIS" || tur === "TASFIYE") {
      var dusulecek = adet;
      if (tur === "TASFIYE" && dusulecek <= 0) {
        // İstisnai tam tasfiyede kalan tüm lotları kapat
        stok = [];
      } else {
        while (dusulecek > 0.000001 && stok.length > 0) {
          if (stok[0].a <= dusulecek + 0.000001) {
            dusulecek -= stok[0].a;
            stok.shift();
          } else {
            stok[0].a -= dusulecek;
            dusulecek = 0;
          }
        }
      }
    }
  }

  var toplamAdet = 0;
  var toplamMaliyet = 0;
  for (var j = 0; j < stok.length; j++) {
    toplamAdet += stok[j].a;
    toplamMaliyet += stok[j].a * stok[j].f;
  }

  return toplamAdet > 0.0001 ? (toplamMaliyet / toplamAdet) : 0;
}

/**
 * Bakiyesi sıfırlanan veya tasfiyesi tamamlanan fonları DATA sayfasından BITEN_ISLEMLER sayfasına taşır.
 * Formülleri ve aktif satır biçimlerini korur; önce hedef sayfaya yazar, doğruladıktan sonra alttan üste siler.
 */
function bitenleriArsivle() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var data = ss.getSheetByName(CONFIG.SHEETS.DATA);
  var biten = ss.getSheetByName(CONFIG.SHEETS.BITEN);
  var ana = ss.getSheetByName(CONFIG.SHEETS.ANA);

  if (!data || !biten) {
    safeToast_(ss, "DATA veya BITEN_ISLEMLER sayfası bulunamadı!", "Hata", 6);
    return;
  }

  var lastRow = data.getLastRow();
  if (lastRow < 2) {
    safeToast_(ss, "DATA sayfasında arşivlenecek işlem bulunmuyor.", "Bilgi", 4);
    return;
  }

  var numRows = lastRow - 1;
  var numCols = Math.max(data.getLastColumn(), 9);
  var values = data.getRange(2, 1, numRows, numCols).getValues();
  var formulas = data.getRange(2, 1, numRows, numCols).getFormulas();

  // ANA_SAYFA üst satırdaki aktif fonları oku
  var aktifFonlar = {};
  if (ana) {
    var headerVals = ana.getRange("B1:Z1").getValues()[0];
    for (var h = 0; h < headerVals.length; h++) {
      var hf = String(headerVals[h] || "").trim().toUpperCase();
      if (hf) aktifFonlar[hf] = true;
    }
  }

  // 1. Geçiş: Tüm satırların işlem türlerini doğrula ve net lot bakiyelerini hesapla
  var bakiye = {};
  var tasfiyeVar = {};

  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var fk = String(r[1] || "").trim().toUpperCase();
    var tur = normalizeIslemTuru(r[2]);
    if (!fk && tur === "BOS") continue;

    if (tur === "BILINMEYEN") {
      safeToast_(
        ss,
        "Satır " + (i + 2) + " içinde tanınmayan işlem türü ('" + r[2] + "') var. İşlem güvenlik amacıyla durduruldu.",
        "Arşivleme Durduruldu",
        8
      );
      return;
    }

    if (!fk) continue;
    if (!(fk in bakiye)) bakiye[fk] = 0;

    var adet = safeParseFloat(r[3]);
    if (tur === "ALIS" || tur === "BEDELSIZ") {
      bakiye[fk] += adet;
    } else if (tur === "SATIS") {
      bakiye[fk] -= adet;
    } else if (tur === "TASFIYE") {
      bakiye[fk] -= adet;
      tasfiyeVar[fk] = true;
    }
  }

  // 2. Geçiş: Taşınacak satırları belirle (formülleri koruyarak)
  var movePayload = [];
  var rowsToDelete = []; // 1-tabanlı gerçek satır numaraları

  for (var j = 0; j < values.length; j++) {
    var rowVals = values[j];
    var rowForms = formulas[j];
    var fon = String(rowVals[1] || "").trim().toUpperCase();
    if (!fon) continue;

    var kapanmis = (bakiye[fon] <= 0.0001) || (tasfiyeVar[fon] && !aktifFonlar[fon]);
    if (kapanmis) {
      var preservedRow = [];
      for (var c = 0; c < numCols; c++) {
        preservedRow.push(rowForms[c] !== "" ? rowForms[c] : rowVals[c]);
      }
      movePayload.push(preservedRow);
      rowsToDelete.push(j + 2);
    }
  }

  if (movePayload.length === 0) {
    safeToast_(ss, "Arşivlenecek kapanmış fon işlemi bulunamadı.", "Bilgi", 4);
    return;
  }

  // 3. Önce BITEN_ISLEMLER sayfasına yaz ve doğrula
  var targetStartRow = biten.getLastRow() + 1;
  biten.getRange(targetStartRow, 1, movePayload.length, numCols).setValues(movePayload);
  SpreadsheetApp.flush();

  if (biten.getLastRow() < targetStartRow + movePayload.length - 1) {
    safeToast_(ss, "Hedef sayfaya yazma doğrulanamadı; DATA sayfasından hiçbir satır silinmedi.", "Güvenlik Uyarısı", 7);
    return;
  }

  // 4. Yalnızca taşınan satırları alttan üste tek tek sil (aktif satırların formül ve biçimleri bozulmaz)
  for (var d = rowsToDelete.length - 1; d >= 0; d--) {
    data.deleteRow(rowsToDelete[d]);
  }

  safeToast_(ss, movePayload.length + " satır BITEN_ISLEMLER arşivine taşındı.", "Arşivleme Tamamlandı", 5);
}

/**
 * Gün sonu brüt/net varlık ve USD değerini ARSIV sekmesine kaydeder (aynı gün üzerine yazar).
 */
function gunlukKayit() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ana = ss.getSheetByName(CONFIG.SHEETS.ANA);
  var arsiv = ss.getSheetByName(CONFIG.SHEETS.ARSIV);

  if (!ana || !arsiv) {
    safeToast_(ss, "ANA_SAYFA veya ARSIV sekmesi bulunamadı!", "Hata", 6);
    return;
  }

  var tz = Session.getScriptTimeZone() || "Europe/Istanbul";
  var bugunStr = Utilities.formatDate(new Date(), tz, "dd.MM.yyyy");

  var brutVarlik = safeParseFloat(ana.getRange("L4").getValue());
  var aktifBorc = safeParseFloat(ana.getRange("M31").getValue());
  var netVarlik = safeParseFloat(ana.getRange("P13").getValue());
  var usdKuru = safeParseFloat(ana.getRange("N2").getValue());
  var netUsd = usdKuru > 0 ? (netVarlik / usdKuru) : 0;

  if (brutVarlik <= 0 && netVarlik <= 0) {
    safeToast_(ss, "Portföy değerleri henüz yüklenmediği için günlük kayıt atlandı.", "Uyarı", 5);
    return;
  }

  var lastRow = arsiv.getLastRow();
  var hedefSatir = lastRow + 1;

  if (lastRow >= 2) {
    var tarihler = arsiv.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < tarihler.length; i++) {
      var hucre = tarihler[i][0];
      var hucreStr = (hucre instanceof Date)
        ? Utilities.formatDate(hucre, tz, "dd.MM.yyyy")
        : String(hucre || "").trim();
      if (hucreStr === bugunStr) {
        hedefSatir = i + 2;
        break;
      }
    }
  }

  arsiv.getRange(hedefSatir, 1, 1, 5).setValues([[
    bugunStr, brutVarlik, aktifBorc, netVarlik, netUsd
  ]]);

  safeToast_(ss, bugunStr + " tarihli günlük varlık kaydı işlendi.", "Günlük Kayıt", 4);
}

/**
 * Ay sonu saf getiri, brüt XIRR ve net XIRR oranlarını ARSIV!J:M tablosuna mühürler.
 * Aynı ay tekrar çalıştırılırsa çift satır eklemez, mevcut ayın satırını günceller.
 */
function aylikPerformansKaydet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ana = ss.getSheetByName(CONFIG.SHEETS.ANA);
  var arsiv = ss.getSheetByName(CONFIG.SHEETS.ARSIV);

  if (!ana || !arsiv) {
    safeToast_(ss, "ANA_SAYFA veya ARSIV sekmesi bulunamadı!", "Hata", 6);
    return;
  }

  var tz = Session.getScriptTimeZone() || "Europe/Istanbul";
  var now = new Date();
  var ayIdx = Number(Utilities.formatDate(now, tz, "M")) - 1;
  var yilStr = Utilities.formatDate(now, tz, "yyyy");
  var ayEtiketi = AYLAR_TR[ayIdx] + " " + yilStr;

  var safGetiri = ana.getRange("AB8").getValue();
  var brutXirr = ana.getRange("J13").getValue();
  var netXirr = ana.getRange("J14").getValue();

  // ARSIV J sütununda mevcut satırları tara (satır 2'den itibaren)
  var maxRow = Math.max(arsiv.getLastRow(), 2);
  var jVals = arsiv.getRange(2, 10, maxRow - 1, 1).getValues();
  var hedefSatir = -1;
  var ilkBosSatir = -1;

  for (var i = 0; i < jVals.length; i++) {
    var val = String(jVals[i][0] || "").trim();
    if (!val && ilkBosSatir === -1) {
      ilkBosSatir = i + 2;
    }
    if (val.toLocaleLowerCase("tr-TR") === ayEtiketi.toLocaleLowerCase("tr-TR")) {
      hedefSatir = i + 2;
      break;
    }
  }

  if (hedefSatir === -1) {
    hedefSatir = (ilkBosSatir !== -1) ? ilkBosSatir : (maxRow + 1);
  }

  arsiv.getRange(hedefSatir, 10, 1, 4).setValues([[
    ayEtiketi, safGetiri, brutXirr, netXirr
  ]]);

  safeToast_(ss, ayEtiketi + " aylık performans verisi mühürlendi.", "Aylık Mühür", 5);
}

function isSleepHours_() {
  var tz = Session.getScriptTimeZone() || "Europe/Istanbul";
  var hour = Number(Utilities.formatDate(new Date(), tz, "H"));
  return hour >= CONFIG.SLEEP_START_HOUR && hour < CONFIG.SLEEP_END_HOUR;
}

function otomatikYenile() {
  if (isSleepHours_()) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ana = ss.getSheetByName(CONFIG.SHEETS.ANA);
  if (!ana) {
    safeToast_(ss, "ANA_SAYFA bulunamadı!", "Hata", 5);
    return;
  }
  ana.getRange("Y1").setValue(new Date().toISOString());
}

function manuelCanliYenile() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ana = ss.getSheetByName(CONFIG.SHEETS.ANA);
  if (!ana) {
    safeToast_(ss, "ANA_SAYFA bulunamadı!", "Hata", 5);
    return;
  }
  ana.getRange("Y1").setValue("FORCE_" + new Date().toISOString());
  safeToast_(ss, "Canlı fiyat yenilemesi tetiklendi.", "Yenileniyor", 4);
}

function apiUyandir() {
  if (isSleepHours_()) return;
  var baseUrl = String(CONFIG.API_URL || "").replace(/\/+$/, "");
  if (!baseUrl || baseUrl.indexOf("SIZIN-SERVIS-ADINIZ") !== -1) return;
  try {
    UrlFetchApp.fetch(baseUrl + "/health", { muteHttpExceptions: true, timeout: 15000 });
  } catch (e) {}
}

function apiUyandirManuel() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var baseUrl = String(CONFIG.API_URL || "").replace(/\/+$/, "");
  if (!baseUrl || baseUrl.indexOf("SIZIN-SERVIS-ADINIZ") !== -1) {
    safeToast_(ss, "Önce Apps Script içindeki CONFIG.API_URL adresini ayarlayın.", "Uyarı", 5);
    return;
  }
  try {
    var res = UrlFetchApp.fetch(baseUrl + "/health", { muteHttpExceptions: true, timeout: 15000 });
    safeToast_(ss, "Sunucu yanıtı: HTTP " + res.getResponseCode(), "Sunucu Durumu", 4);
  } catch (e) {
    safeToast_(ss, "Sunucuya ulaşılamadı: " + e, "Bağlantı Hatası", 6);
  }
}

function driveYedekTetikle() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (typeof otomatikYedekAlVeTemizle === "function") {
    otomatikYedekAlVeTemizle();
  } else {
    safeToast_(
      ss,
      "Drive yedekleme modülü yüklü değil. İsterseniz depodaki 'opsiyonel_drive_yedek.gs' dosyasını projeye ekleyebilirsiniz.",
      "İsteğe Bağlı Modül",
      7
    );
  }
}
