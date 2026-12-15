/**
 * TEFAS Sheets Bridge & Portföy Yönetim Motoru (v7.0.0)
 * Copyright (C) 2026 Haktan Eren Koçan (haktanerenkocan@gmail.com)
 * Lisans: GNU Affero General Public License v3.0 (AGPL-3.0)
 *
 * Hızlı Başlangıç (Sadece Fiyat Çekme):
 * 1. Aşağıdaki CONFIG.API_URL alanına kendi Render sunucu adresinizi yazın.
 * 2. Sunucuda ADMIN_TOKEN tanımladıysanız aynı anahtarı CONFIG.API_KEY alanına girin.
 * 3. Hücre formülü (dikey veya yatay): =FON_TOPLU_CEK(A2:A6; "fiyat"; $Y$1)
 *
 * Tam Portföy Modülleri (İsteğe Bağlı):
 * - =FIFO_MALIYET(A2; DATA!A2:G; BITEN_ISLEMLER!A2:G)
 * - Üst menüden arşivleme, günlük varlık kaydı, aylık performans mühürleme ve Drive yedekleme.
 */

var CONFIG = {
  // 1. API & GÜVENLİK AYARLARI
  API_URL: "https://SENIN-RENDER-SERVISIN.onrender.com/",
  API_KEY: "",                   // Sunucuda ADMIN_TOKEN tanımladıysanız aynı anahtarı buraya yazın
  MENU_NAME: "📊 TEFAS Portföy", // Üst menüde görünecek isim
  REFRESH_CELL: "Y1",            // Fiyat yenilemeyi tetikleyen boş hücre

  // 2. GOOGLE 30 SN SÜRE BÜTÇESİ & ÖNBELLEK AYARLARI
  TIMEOUT_MS: 7500,              // Tekil HTTP istek zaman aşımı (7.5 sn)
  MAX_TOTAL_BUDGET_MS: 20000,    // Toplam fonksiyon süre bütçesi (20 sn - Google 30 sn limitine karşı)
  MAX_RETRIES: 3,
  BASE_RETRY_DELAY: 600,
  FRESH_CACHE_SEC: 900,          // 15 dakika taze önbellek
  BACKUP_CACHE_SEC: 21600,       // 6 saat fon bazlı yedek kalkan önbellek (Google CacheService üst sınırı)

  // 3. UYKU TASARRUFU (GECE 02:00 - 08:00 ARASI TETİKLEYİCİLERİ DURAKLATIR)
  SLEEP_START_HOUR: 2,
  SLEEP_END_HOUR: 8,

  // 4. SAYFA & HÜCRE EŞLEŞTİRMELERİ (TAM PORTFÖY MODÜLLERİ İÇİN)
  SHEETS: {
    MAIN: "ANA_SAYFA",           // Ana portföy özeti (boş bırakılırsa ilk sayfa kullanılır)
    DATA: "DATA",                // Aktif alış/satış işlem defteri
    ARCHIVE: "ARSIV",            // Günlük varlık & aylık performans arşivi
    CLOSED: "BITEN_ISLEMLER",    // Bakiyesi sıfırlanan tamamlanmış fon işlemleri
    XIRR: "XIRR_LOG"             // Brüt/Net XIRR hesaplama sayfası
  },
  CELLS: {
    NET_WORTH: "P13",            // Net portföy değeri (TRY)
    GROSS_WORTH: "L4",           // Brüt varlık değeri (TRY)
    DEBT: "M31",                 // Toplam borç / yükümlülük (TRY)
    USD_RATE: "N2",              // Güncel USD/TRY kuru
    PURE_RETURN: "AB8",          // Aylık saf getiri oranı
    XIRR_GROSS: "J2",            // Brüt XIRR
    XIRR_NET: "K2"               // Net XIRR
  },

  // 5. OTOMATİK GOOGLE DRIVE YEDEKLEME
  BACKUP_FOLDER_NAME: "TEFAS Portföy Yedekleri",
  BACKUP_RETENTION_DAYS: 7
};

/* ============================================================
   YARDIMCI FONKSİYONLAR & KİMLİK DOĞRULAMA
   ============================================================ */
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

function safeParseFloat(v) {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return isNaN(v) ? 0 : v;
  var n = parseFloat(String(v).replace(/[^0-9,.-]/g, "").replace(",", "."));
  return isNaN(n) ? 0 : n;
}

function parseDateFlexible(d) {
  if (!d) return new Date(0);
  if (d instanceof Date && !isNaN(d.getTime())) return d;
  var s = String(d).trim();
  var m = s.match(/^(\d{1,2})[\.\/](\d{1,2})[\.\/](\d{2,4})$/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  var parsed = new Date(s);
  return !isNaN(parsed.getTime()) ? parsed : new Date(0);
}

/* ============================================================
   1. ÜST MENÜ
   ============================================================ */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(CONFIG.MENU_NAME)
    .addItem('🔄 Fiyatları Yenile (Canlı)', 'otomatikYenile')
    .addItem('⚡ Sunucuyu Uyandır', 'apiUyandir')
    .addSeparator()
    .addItem('🧹 Biten İşlemleri Arşivle', 'bitenleriArsivle')
    .addItem('📈 Günlük Varlık Kaydı Al', 'gunlukKayit')
    .addItem('📆 Aylık Performans Mühürle', 'aylikPerformansKaydet')
    .addItem('💾 Drive Yedeği Al', 'otomatikYedekAlVeTemizle')
    .addToUi();
}

/* ============================================================
   2. TOPLU VERİ ÇEKME (20 SN BÜTÇE + FON BAZLI YEDEK + 2B ARALIK)
   ============================================================ */
/**
 * TEFAS verilerini toplu çeker; dikey, yatay veya 2B aralık düzenini korur ve
 * her fon kodunu bağımsız yedek önbellekte saklar.
 * @param {Range} fonKodlariAraligi Fon kodlarının bulunduğu hücre aralığı (Örn: A2:A6 veya A2:E2)
 * @param {string} tip "fiyat" veya "degisim"
 * @param {any} refresh Yenileme tetikleyici hücre referansı (Örn: $Y$1)
 * @customfunction
 */
function FON_TOPLU_CEK(fonKodlariAraligi, tip, refresh) {
  if (fonKodlariAraligi === null || fonKodlariAraligi === undefined || fonKodlariAraligi === "") {
    return "";
  }

  var baslangicMs = Date.now();
  var is2D = Array.isArray(fonKodlariAraligi);
  var grid = is2D
    ? fonKodlariAraligi.map(function(row) {
        var r = Array.isArray(row) ? row : [row];
        return r.map(function(cell) {
          return cell !== null && cell !== undefined ? String(cell).trim().toUpperCase() : "";
        });
      })
    : [[String(fonKodlariAraligi).trim().toUpperCase()]];

  var benzersizKodlar = [];
  var gorulen = {};
  for (var r = 0; r < grid.length; r++) {
    for (var c = 0; c < grid[r].length; c++) {
      var k = grid[r][c];
      if (k !== "" && !gorulen[k]) {
        gorulen[k] = true;
        benzersizKodlar.push(k);
      }
    }
  }

  function mapGrid(dataObj) {
    var sonuc = grid.map(function(row) {
      return row.map(function(kod) {
        if (kod === "") return "";
        var val = dataObj[kod];
        if (val === undefined || val === null) return "KOD YOK";
        if (typeof val === "string") return val;
        return Number(val);
      });
    });
    return is2D ? sonuc : sonuc[0][0];
  }

  if (benzersizKodlar.length === 0) {
    return mapGrid({});
  }

  var endpoint = tip === "fiyat" ? "toplu_fiyat" : "toplu_degisim";
  var kodlarString = benzersizKodlar.join(",");
  var baseUrl = CONFIG.API_URL.replace(/\/+$/, "") + "/";

  var refreshTag = (refresh !== undefined && refresh !== null && String(refresh).trim() !== "")
    ? String(refresh).trim()
    : "0";
  var isForceRefresh = refreshTag.indexOf("FORCE_") === 0;
  var url = baseUrl + endpoint + "?kodlar=" + encodeURIComponent(kodlarString) + (isForceRefresh ? "&force=1" : "");

  var rawFreshKey = "FRESH_" + endpoint + "_" + refreshTag + "_" + kodlarString;
  var cacheKey = rawFreshKey.length > 200 ? "FRESH_" + md5Hex(rawFreshKey) : rawFreshKey;

  var cache = CacheService.getScriptCache();
  var cachedData = cache.get(cacheKey);
  if (cachedData) {
    return mapGrid(JSON.parse(cachedData));
  }

  var beklemeSuresi = CONFIG.BASE_RETRY_DELAY;
  var yetkisiz = false;

  for (var i = 0; i < CONFIG.MAX_RETRIES; i++) {
    var gecenMs = Date.now() - baslangicMs;
    var kalanButceMs = CONFIG.MAX_TOTAL_BUDGET_MS - gecenMs;

    // Google'ın 30 saniyelik özel fonksiyon zaman aşımına takılmadan yedek önbelleğe düş
    if (kalanButceMs < 2500) {
      break;
    }

    var istekTimeoutMs = Math.min(CONFIG.TIMEOUT_MS, Math.max(2000, kalanButceMs - 1000));

    try {
      var res = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        timeoutInMillis: istekTimeoutMs,
        headers: getAuthHeaders()
      });

      var responseCode = res.getResponseCode();

      if (responseCode === 200) {
        var responseText = res.getContentText();
        var parsed = JSON.parse(responseText);

        // Geçerli sayısal değer dönen her fon için fon bazlı yedek önbelleği güncelle
        var yedekHaritasi = {};
        var birlesikSonuc = {};
        var eksikYedekAnahtarlari = [];

        for (var j = 0; j < benzersizKodlar.length; j++) {
          var fk = benzersizKodlar[j];
          var deger = parsed[fk];
          var bKey = "BACKUP_" + endpoint + "_" + fk;

          if (typeof deger === "number" && !isNaN(deger)) {
            birlesikSonuc[fk] = deger;
            yedekHaritasi[bKey] = String(deger);
          } else if (deger === "HATA") {
            eksikYedekAnahtarlari.push(bKey);
            birlesikSonuc[fk] = "HATA";
          } else {
            birlesikSonuc[fk] = deger !== undefined ? deger : "KOD YOK";
          }
        }

        // Kısmi kesintide "HATA" dönen tekil fonlar varsa onların fon bazlı yedeğini kullan
        if (eksikYedekAnahtarlari.length > 0) {
          var kurtarilanlar = cache.getAll(eksikYedekAnahtarlari);
          for (var m = 0; m < benzersizKodlar.length; m++) {
            var kodAdi = benzersizKodlar[m];
            var kurtarmaKey = "BACKUP_" + endpoint + "_" + kodAdi;
            if (birlesikSonuc[kodAdi] === "HATA" && kurtarilanlar[kurtarmaKey] !== undefined) {
              birlesikSonuc[kodAdi] = Number(kurtarilanlar[kurtarmaKey]);
            }
          }
        }

        if (Object.keys(yedekHaritasi).length > 0) {
          cache.putAll(yedekHaritasi, CONFIG.BACKUP_CACHE_SEC);
        }
        cache.put(cacheKey, JSON.stringify(birlesikSonuc), CONFIG.FRESH_CACHE_SEC);

        return mapGrid(birlesikSonuc);
      } else if (responseCode === 403) {
        yetkisiz = true;
        break;
      } else if (responseCode >= 400 && responseCode < 500 && responseCode !== 429) {
        break;
      } else {
        throw new Error("HTTP " + responseCode);
      }
    } catch (e) {
      if (i < CONFIG.MAX_RETRIES - 1) {
        var uykuMs = Math.min(beklemeSuresi, Math.max(0, CONFIG.MAX_TOTAL_BUDGET_MS - (Date.now() - baslangicMs) - 2500));
        if (uykuMs > 0) {
          Utilities.sleep(uykuMs);
        }
        beklemeSuresi *= 2;
      }
    }
  }

  if (yetkisiz) {
    var authHata = {};
    for (var u = 0; u < benzersizKodlar.length; u++) {
      authHata[benzersizKodlar[u]] = "YETKİSİZ (403)";
    }
    return mapGrid(authHata);
  }

  // Tam kesintide veya süre bütçesi dolduğunda fon bazlı yedek önbellekten mevcut fonları kurtar
  var backupKeys = benzersizKodlar.map(function(fk) { return "BACKUP_" + endpoint + "_" + fk; });
  var backupMap = cache.getAll(backupKeys);
  var fallbackSonuc = {};

  for (var n = 0; n < benzersizKodlar.length; n++) {
    var fKod = benzersizKodlar[n];
    var key = "BACKUP_" + endpoint + "_" + fKod;
    if (backupMap[key] !== undefined && backupMap[key] !== null) {
      fallbackSonuc[fKod] = Number(backupMap[key]);
    } else {
      fallbackSonuc[fKod] = "Hata!";
    }
  }

  return mapGrid(fallbackSonuc);
}

/* ============================================================
   3. FIFO MALİYET HESAPLAMA MOTORU
   ============================================================ */
/**
 * Aktif ve biten işlem geçmişinden FIFO (İlk Giren İlk Çıkar) yöntemiyle
 * elde kalan lotların ağırlıklı ortalama maliyetini hesaplar.
 * @param {string} fonKodu Hesaplanacak fon kodu
 * @param {Range} dataVerisi Aktif işlem aralığı (Tarih, Fon Kodu, İşlem Tipi, Adet, Birim Fiyat)
 * @param {Range} bitenVerisi İsteğe bağlı arşivlenmiş işlemler aralığı
 * @customfunction
 */
function FIFO_MALIYET(fonKodu, dataVerisi, bitenVerisi) {
  if (!fonKodu || !dataVerisi) return 0;

  var rows = [];
  if (Array.isArray(dataVerisi)) rows = rows.concat(dataVerisi);
  if (Array.isArray(bitenVerisi)) rows = rows.concat(bitenVerisi);

  var kod = String(fonKodu).toUpperCase().trim();

  var islemler = rows
    .filter(function(r) { return r[1] && String(r[1]).toUpperCase().trim() === kod; })
    .sort(function(a, b) { return parseDateFlexible(a[0]) - parseDateFlexible(b[0]); });

  var stok = [];

  for (var i = 0; i < islemler.length; i++) {
    var r = islemler[i];
    var tip = r[2] ? String(r[2]).toLowerCase() : "";
    var adet = safeParseFloat(r[3]);
    var fiyat = safeParseFloat(r[4]);

    if (tip.indexOf("alış") !== -1 || tip.indexOf("alis") !== -1) {
      stok.push({ a: adet, f: fiyat });
    } else {
      while (adet > 0 && stok.length > 0) {
        if (stok[0].a <= adet) {
          adet -= stok[0].a;
          stok.shift();
        } else {
          stok[0].a -= adet;
          adet = 0;
        }
      }
    }
  }

  var toplamMaliyet = 0;
  var toplamAdet = 0;
  for (var j = 0; j < stok.length; j++) {
    toplamMaliyet += stok[j].a * stok[j].f;
    toplamAdet += stok[j].a;
  }

  return toplamAdet > 0 ? toplamMaliyet / toplamAdet : 0;
}

/* ============================================================
   4. OTOMATİK TARİH & KATEGORİ ATAMA (ONEDIT)
   ============================================================ */
function onEdit(e) {
  try {
    if (!e || !e.range) return;

    var sheet = e.source.getActiveSheet();
    var range = e.range;

    if (sheet.getName() !== CONFIG.SHEETS.DATA || range.getColumn() !== 2 || range.getRow() < 2) return;

    var row = range.getRow();
    var fonKodu = String(range.getValue() || "").toUpperCase().trim();
    var tarihCell = sheet.getRange(row, 1);
    var kategoriCell = sheet.getRange(row, 7);

    if (fonKodu === "") {
      tarihCell.clearContent();
      kategoriCell.clearContent();
      return;
    }

    if (!tarihCell.getValue()) {
      var bugun = new Date();
      bugun.setHours(0, 0, 0, 0);
      tarihCell.setValue(bugun);
    }

    var ana = e.source.getSheetByName(CONFIG.SHEETS.MAIN) || e.source.getSheets()[0];
    if (ana) {
      var lastRow = ana.getLastRow();
      if (lastRow < 2) return;

      var kodlar = ana.getRange("A2:A" + lastRow).getValues();
      var kategoriler = ana.getRange("W2:W" + lastRow).getValues();
      var fonMap = {};

      for (var i = 0; i < kodlar.length; i++) {
        var kod = String(kodlar[i][0] || "").toUpperCase().trim();
        if (kod) {
          fonMap[kod] = kategoriler[i][0] || "Bilinmiyor";
        }
      }

      kategoriCell.setValue(fonMap[fonKodu] || "Bilinmiyor");
    }
  } catch (err) {
    Logger.log("[ERROR] onEdit: " + err.message);
  }
}

/* ============================================================
   5. BİTEN İŞLEMLERİ ARŞİVLEME
   ============================================================ */
function bitenleriArsivle() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var data = ss.getSheetByName(CONFIG.SHEETS.DATA);
    var target = ss.getSheetByName(CONFIG.SHEETS.CLOSED);

    if (!data || !target || data.getLastRow() < 2) return;

    var numRows = data.getLastRow() - 1;
    var numCols = data.getLastColumn();
    var rows = data.getRange(2, 1, numRows, numCols).getValues();
    var bakiye = {};

    for (var i = 0; i < rows.length; i++) {
      var fon = String(rows[i][1] || "").toUpperCase().trim();
      var tip = String(rows[i][2] || "").toUpperCase();
      var adet = safeParseFloat(rows[i][3]);
      if (fon) {
        bakiye[fon] = (bakiye[fon] || 0) + (tip.indexOf("AL") !== -1 ? adet : -adet);
      }
    }

    var biten = Object.keys(bakiye).filter(function(f) { return Math.abs(bakiye[f]) < 0.0001; });
    var move = rows.filter(function(r) { return biten.indexOf(String(r[1] || "").toUpperCase().trim()) !== -1; });
    var keep = rows.filter(function(r) { return biten.indexOf(String(r[1] || "").toUpperCase().trim()) === -1; });

    if (move.length > 0) {
      target.getRange(target.getLastRow() + 1, 1, move.length, move[0].length).setValues(move);
    }

    data.getRange(2, 1, numRows, numCols).clearContent();

    if (keep.length > 0) {
      data.getRange(2, 1, keep.length, keep[0].length).setValues(keep);
    }

    ss.toast(move.length + " satır tamamlanmış işlem arşivlendi.", CONFIG.MENU_NAME, 4);
  } catch (err) {
    Logger.log("[ERROR] bitenleriArsivle: " + err.message);
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   6. GÜNLÜK VARLIK & AYLIK PERFORMANS MÜHÜRLEME
   ============================================================ */
function gunlukKayit() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var ana = ss.getSheetByName(CONFIG.SHEETS.MAIN) || ss.getSheets()[0];
    var arsiv = ss.getSheetByName(CONFIG.SHEETS.ARCHIVE);

    if (!ana || !arsiv) return;

    var net = safeParseFloat(ana.getRange(CONFIG.CELLS.NET_WORTH).getValue());
    var brut = safeParseFloat(ana.getRange(CONFIG.CELLS.GROSS_WORTH).getValue());

    if (isNaN(net) || isNaN(brut) || net <= 100 || brut <= 100) return;

    var bugun = new Date();
    var timeZone = ss.getSpreadsheetTimeZone();
    var islemTarihiStr = Utilities.formatDate(bugun, timeZone, "yyyy-MM-dd");
    var lastRow = arsiv.getLastRow();

    if (lastRow > 1) {
      var sonDeger = arsiv.getRange(lastRow, 1).getValue();
      if (sonDeger instanceof Date) {
        var sonTarihStr = Utilities.formatDate(sonDeger, timeZone, "yyyy-MM-dd");
        if (sonTarihStr === islemTarihiStr) return;
      }
    }

    var borc = safeParseFloat(ana.getRange(CONFIG.CELLS.DEBT).getValue()) || 0;
    var dolar = safeParseFloat(ana.getRange(CONFIG.CELLS.USD_RATE).getValue()) || 1;

    var yeniSatir = lastRow + 1;
    arsiv.getRange(yeniSatir, 1, 1, 6).setValues([[bugun, brut, borc, net, net / dolar, dolar]]);

    arsiv.getRange(yeniSatir, 1).setNumberFormat("dd.mm.yyyy");
    arsiv.getRange(yeniSatir, 2, 1, 3).setNumberFormat('#,##0.00" TRY"');
    arsiv.getRange(yeniSatir, 5).setNumberFormat('$#,##0.00');
    arsiv.getRange(yeniSatir, 6).setNumberFormat('#,##0.00" TRY"');
  } catch (err) {
    Logger.log("[ERROR] gunlukKayit: " + err.message);
  } finally {
    lock.releaseLock();
  }
}

function aylikPerformansKaydet() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var ana = ss.getSheetByName(CONFIG.SHEETS.MAIN) || ss.getSheets()[0];
    var arsiv = ss.getSheetByName(CONFIG.SHEETS.ARCHIVE);
    var xirr = ss.getSheetByName(CONFIG.SHEETS.XIRR);

    if (!ana || !arsiv || !xirr) return;

    var ay = Utilities.formatDate(new Date(), "GMT+3", "MMMM yyyy");
    var saf = ana.getRange(CONFIG.CELLS.PURE_RETURN).getValue();
    var brut = xirr.getRange(CONFIG.CELLS.XIRR_GROSS).getValue();
    var net = xirr.getRange(CONFIG.CELLS.XIRR_NET).getValue();
    var row = arsiv.getRange("J:J").getValues().filter(String).length + 1;

    arsiv.getRange(row, 10, 1, 4).setValues([[ay, saf, brut, net]]);
    arsiv.getRange(row, 11, 1, 3).setNumberFormat("0.00%");
  } catch (err) {
    Logger.log("[ERROR] aylikPerformansKaydet: " + err.message);
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   7. YENİLEME, KEEP-ALIVE VE OTOMATİK DRIVE YEDEKLEME
   ============================================================ */
function otomatikYenile(e) {
  if (e) {
    var saat = new Date().getHours();
    if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) return;
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hedefAd = CONFIG.SHEETS.MAIN ? String(CONFIG.SHEETS.MAIN).trim() : "";
  var sheet = hedefAd !== "" ? ss.getSheetByName(hedefAd) : ss.getSheets()[0];
  if (!sheet) sheet = ss.getSheets()[0];

  var damga = new Date().toISOString();
  sheet.getRange(CONFIG.REFRESH_CELL).setValue(e ? damga : ("FORCE_" + damga));

  if (!e) {
    ss.toast("Canlı fiyat yenileme tetiklendi (" + sheet.getName() + "!" + CONFIG.REFRESH_CELL + ").", CONFIG.MENU_NAME, 3);
  }
}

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
      var mesaj = kod === 200 ? "Sunucu aktif (HTTP 200)." : "Sunucu yanıt kodu: " + kod;
      SpreadsheetApp.getActiveSpreadsheet().toast(mesaj, CONFIG.MENU_NAME, 4);
    }
  } catch (err) {
    if (!e) {
      SpreadsheetApp.getActiveSpreadsheet().toast("Sunucuya ulaşılamadı: " + err.message, CONFIG.MENU_NAME, 5);
    }
  }
}

function otomatikYedekAlVeTemizle() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var dosya = DriveApp.getFileById(ss.getId());

    var klasorler = DriveApp.getFoldersByName(CONFIG.BACKUP_FOLDER_NAME);
    var hedefKlasor = klasorler.hasNext() ? klasorler.next() : DriveApp.createFolder(CONFIG.BACKUP_FOLDER_NAME);

    var tarih = Utilities.formatDate(new Date(), "GMT+3", "dd.MM.yyyy - HH:mm");
    dosya.makeCopy("YEDEK_PORTFOY_[" + tarih + "]", hedefKlasor);

    var yedekler = hedefKlasor.getFiles();
    var bugun = new Date();
    while (yedekler.hasNext()) {
      var yedekDosya = yedekler.next();
      var farkGun = (bugun.getTime() - yedekDosya.getDateCreated().getTime()) / (1000 * 60 * 60 * 24);
      if (farkGun > CONFIG.BACKUP_RETENTION_DAYS) {
        yedekDosya.setTrashed(true);
      }
    }
  } catch (err) {
    Logger.log("[ERROR] otomatikYedekAlVeTemizle: " + err.message);
  }
}
