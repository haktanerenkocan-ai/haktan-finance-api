/**
 * TEFAS Sheets Bridge & Portföy Yönetim Motoru (v7.1.0)
 * Geliştirici: Haktan Eren Koçan (haktanerenkocan@gmail.com)
 * Lisans: GNU Affero General Public License v3.0 (AGPL-3.0)
 *
 * Kurulum Notu:
 * - Kendi kişisel tablonuzda CONFIG.API_URL ve CONFIG.API_KEY alanlarını doldurun.
 * - Açık kaynak şablon paylaşımında bu iki alanı varsayılan/boş bırakın.
 */

/* ============================================================
0. MERKEZİ YAPILANDIRMA (CONFIG)
   ============================================================ */
var CONFIG = {
  // 1. API & GÜVENLİK AYARLARI
  API_URL: "https://SENIN-RENDER-SERVISIN.onrender.com/",
  API_KEY: "",                   // Render'da ADMIN_TOKEN olarak belirlediğin şifreyi buraya yaz
  MENU_NAME: "📊 Portföy Yöneticisi",
  REFRESH_CELL: "Y1",

  // 2. GOOGLE 30 SN SÜRE BÜTÇESİ & ÖNBELLEK AYARLARI
  TIMEOUT_MS: 7500,              // Tekil HTTP istek zaman aşımı (7.5 sn)
  MAX_TOTAL_BUDGET_MS: 20000,    // Toplam fonksiyon süre bütçesi (20 sn - Google 30 sn limitine karşı)
  MAX_RETRIES: 3,
  BASE_RETRY_DELAY: 600,
  FRESH_CACHE_SEC: 900,          // 15 dakika taze önbellek
  BACKUP_CACHE_SEC: 21600,       // 6 saat fon bazlı kalkan önbellek (Google CacheService üst sınırı)

  // 3. LOG & UYKU TASARRUFU (GECE 02:00 - 08:00 ARASI TETİKLEYİCİLERİ DURAKLATIR)
  LOG_LEVEL: 3,                  // 1: ERROR, 2: WARN, 3: INFO, 4: DEBUG
  SLEEP_START_HOUR: 2,
  SLEEP_END_HOUR: 8,

  // 4. SAYFA & HÜCRE EŞLEŞTİRMELERİ
  SHEETS: {
    MAIN: "ANA_SAYFA",
    DATA: "DATA",
    ARCHIVE: "ARSIV",
    CLOSED: "BITEN_ISLEMLER",
    XIRR: "XIRR_LOG"
  },
  CELLS: {
    NET_WORTH: "P13",            // Net portföy değeri (TRY)
    GROSS_WORTH: "L4",           // Brüt varlık değeri (TRY)
    DEBT: "M31",                 // Aktif borç / emanet (TRY)
    USD_RATE: "N2",              // Güncel USD/TRY kuru
    PURE_RETURN: "AB8",          // Aylık saf getiri oranı
    XIRR_GROSS: "J2",            // Brüt XIRR
    XIRR_NET: "K2"               // Net XIRR
  },

  // 5. OTOMATİK GOOGLE DRIVE YEDEKLEME
  BACKUP_FOLDER_NAME: "PYS Yedek Arşivi",
  BACKUP_RETENTION_DAYS: 7
};

function getAuthHeaders() {
  var headers = {};
  if (CONFIG.API_KEY && String(CONFIG.API_KEY).trim() !== "") {
    headers["X-Api-Key"] = encodeURIComponent(String(CONFIG.API_KEY).trim());
  }
  return headers;
}

/* ============================================================
1. MENÜ
   ============================================================ */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(CONFIG.MENU_NAME)
    .addItem('🧹 Bitenleri Arşivle', 'bitenleriArsivle')
    .addItem('📈 Günlük Kayıt Al', 'gunlukKayit')
    .addItem('📆 Aylık Performans Mühürle', 'aylikPerformansKaydet')
    .addSeparator()
    .addItem('🔄 Fiyatları Yenile (Canlı)', 'otomatikYenile')
    .addItem('⚡ Sunucuyu Uyandır', 'apiUyandir')
    .addItem('💾 Drive Yedeği Al', 'otomatikYedekAlVeTemizle')
    .addToUi();
}

/* ============================================================
2. GELİŞMİŞ LOG SİSTEMİ
   ============================================================ */
var LOG = {
  debug: function(msg) { if (CONFIG.LOG_LEVEL >= 4) Logger.log("[DEBUG] " + msg); },
  info:  function(msg) { if (CONFIG.LOG_LEVEL >= 3) Logger.log("[INFO] " + msg); },
  warn:  function(msg) { if (CONFIG.LOG_LEVEL >= 2) Logger.log("[WARN] " + msg); },
  error: function(msg) { if (CONFIG.LOG_LEVEL >= 1) Logger.log("[ERROR] " + msg); }
};

/* ============================================================
3. YARDIMCI FONKSİYONLAR
   ============================================================ */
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
4. BULK API + 20 SN BÜTÇE + FON BAZLI KALKAN CACHE + 2B ARALIK
   ============================================================ */
/**
 * TEFAS verilerini toplu çeker; dikey, yatay veya 2B aralık düzenini korur ve
 * her fon kodunu bağımsız yedek önbellekte saklar.
 * @param {Range} fonKodlariAraligi Fon kodlarının bulunduğu hücre aralığı (Örn: B1:E1 veya A2:A10)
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
    LOG.debug("Taze veriler Cache'ten çekildi: " + endpoint);
    return mapGrid(JSON.parse(cachedData));
  }

  var beklemeSuresi = CONFIG.BASE_RETRY_DELAY;
  var yetkisiz = false;

  for (var i = 0; i < CONFIG.MAX_RETRIES; i++) {
    var gecenMs = Date.now() - baslangicMs;
    var kalanButceMs = CONFIG.MAX_TOTAL_BUDGET_MS - gecenMs;

    if (kalanButceMs < 2500) {
      LOG.warn("20 sn yürütme bütçesi sınırına yaklaşıldı, yedek önbelleğe geçiliyor.");
      break;
    }

    var istekTimeoutMs = Math.min(CONFIG.TIMEOUT_MS, Math.max(2000, kalanButceMs - 1000));

    try {
      LOG.info("API çağrısı yapılıyor. Deneme: " + (i + 1));

      var res = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        timeoutInMillis: istekTimeoutMs,
        headers: getAuthHeaders()
      });

      var responseCode = res.getResponseCode();

      if (responseCode === 200) {
        var responseText = res.getContentText();
        var parsed = JSON.parse(responseText);
        var cekimZamani = Utilities.formatDate(new Date(), "GMT+3", "dd.MM.yyyy HH:mm");

        var yedekHaritasi = {};
        var birlesikSonuc = {};
        var eksikYedekAnahtarlari = [];

        for (var j = 0; j < benzersizKodlar.length; j++) {
          var fk = benzersizKodlar[j];
          var deger = parsed[fk];
          var bKey = "BACKUP_" + endpoint + "_" + fk;
          var tsKey = "BACKUP_TS_" + fk;

          if (typeof deger === "number" && !isNaN(deger)) {
            birlesikSonuc[fk] = deger;
            yedekHaritasi[bKey] = String(deger);
            yedekHaritasi[tsKey] = cekimZamani;
          } else if (deger === "HATA") {
            eksikYedekAnahtarlari.push(bKey);
            birlesikSonuc[fk] = "HATA";
          } else {
            birlesikSonuc[fk] = deger !== undefined ? deger : "KOD YOK";
          }
        }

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

        LOG.info("API verisi başarıyla alındı ve fon bazlı yedeklendi.");
        return mapGrid(birlesikSonuc);
      } else if (responseCode === 403) {
        LOG.error("API Yetkilendirme Hatası (403). CONFIG.API_KEY değerini kontrol edin.");
        yetkisiz = true;
        break;
      } else if (responseCode === 429) {
        LOG.warn("API limitine takıldı (429). Ekstra bekleniyor...");
        beklemeSuresi *= 2.5;
        throw new Error("429 Rate Limit");
      } else if (responseCode >= 400 && responseCode < 500 && responseCode !== 429) {
        LOG.error("Kritik API Hatası (" + responseCode + "). İstek iptal edildi.");
        break;
      } else {
        throw new Error("HTTP " + responseCode);
      }
    } catch (e) {
      LOG.warn("Hata alındı: " + e.message);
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

  LOG.error("API yanıt vermedi. Fon bazlı Yedek Cache (Kalkan) devrede.");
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

/**
 * Fonların en son ne zaman canlı çekildiğini döndürür (Veri tazeliği zaman damgası).
 * @param {Range} fonKodlariAraligi Fon kodları aralığı (Örn: B1:E1)
 * @param {any} refresh Yenileme tetikleyici hücre referansı (Örn: $Y$1)
 * @customfunction
 */
function VERI_ZAMANI(fonKodlariAraligi, refresh) {
  if (!fonKodlariAraligi) return "-";
  var liste = Array.isArray(fonKodlariAraligi) ? fonKodlariAraligi.flat() : [fonKodlariAraligi];
  var tsKeys = [];
  var gorulen = {};

  for (var i = 0; i < liste.length; i++) {
    var k = liste[i] !== null && liste[i] !== undefined ? String(liste[i]).trim().toUpperCase() : "";
    if (k !== "" && !gorulen[k]) {
      gorulen[k] = true;
      tsKeys.push("BACKUP_TS_" + k);
    }
  }

  if (tsKeys.length === 0) return "-";
  var cache = CacheService.getScriptCache();
  var kayitlar = cache.getAll(tsKeys);
  var bulunanZamanlar = Object.keys(kayitlar).map(function(k) { return kayitlar[k]; }).filter(Boolean);

  if (bulunanZamanlar.length === 0) return "Canlı veri bekleniyor";
  bulunanZamanlar.sort();
  return bulunanZamanlar[bulunanZamanlar.length - 1];
}

/* ============================================================
5. ONEDIT (YÜKSEK HIZLI KATEGORİ & TARİH OTOMASYONU)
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
    LOG.error("onEdit hatası: " + err.message);
  }
}

/* ============================================================
6. FIFO MALİYET MOTORU (TEMETTÜ & KUPON DESTEKLİ)
   ============================================================ */
/**
 * FIFO yöntemiyle elde kalan lotların ağırlıklı ortalama maliyetini hesaplar.
 * Alış, Satış ve Temettü / Kupon işlemlerini destekler.
 * @param {string} fonKodu Hesaplanacak fon kodu
 * @param {Range} dataVerisi Aktif işlemler aralığı (DATA!A2:G)
 * @param {Range} bitenVerisi İsteğe bağlı kapanan işlemler aralığı (BITEN_ISLEMLER!A2:G)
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
    var tip = r[2] ? String(r[2]).toLowerCase().trim() : "";
    var adet = safeParseFloat(r[3]);
    var fiyat = safeParseFloat(r[4]);

    if (tip.indexOf("temettü") !== -1 || tip.indexOf("temettu") !== -1 || tip.indexOf("kupon") !== -1) {
      var tutar = safeParseFloat(r[5]);
      if (adet > 0 && tutar === 0) {
        stok.push({ a: adet, f: 0 });
      } else if (tutar > 0 && stok.length > 0) {
        var kalanTutar = tutar;
        for (var k = 0; k < stok.length && kalanTutar > 0; k++) {
          var lotMaliyeti = stok[k].a * stok[k].f;
          if (lotMaliyeti > 0) {
            var dusulen = Math.min(lotMaliyeti, kalanTutar);
            stok[k].f = (lotMaliyeti - dusulen) / stok[k].a;
            kalanTutar -= dusulen;
          }
        }
      }
    } else if (tip.indexOf("alış") !== -1 || tip.indexOf("alis") !== -1) {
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

  var tM = 0, tA = 0;
  for (var j = 0; j < stok.length; j++) {
    tM += stok[j].a * stok[j].f;
    tA += stok[j].a;
  }

  return tA > 0 ? tM / tA : 0;
}

/* ============================================================
7. GÜNLÜK KAYIT (GÜVENLİ & TIMEZONE UYUMLU)
   ============================================================ */
function gunlukKayit() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    LOG.warn("Sistem meşgul: Kilit alınamadı.");
    return;
  }

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var ana = ss.getSheetByName(CONFIG.SHEETS.MAIN) || ss.getSheets()[0];
    var arsiv = ss.getSheetByName(CONFIG.SHEETS.ARCHIVE);

    if (!ana || !arsiv) return;

    var net = safeParseFloat(ana.getRange(CONFIG.CELLS.NET_WORTH).getValue());
    var brut = safeParseFloat(ana.getRange(CONFIG.CELLS.GROSS_WORTH).getValue());

    if (isNaN(net) || isNaN(brut) || net <= 100 || brut <= 100) {
      LOG.error("Kayıt iptal: Veri hatalı veya henüz yüklenmedi.");
      return;
    }

    var bugun = new Date();
    var timeZone = ss.getSpreadsheetTimeZone();
    var islemTarihiStr = Utilities.formatDate(bugun, timeZone, "yyyy-MM-dd");
    var lastRow = arsiv.getLastRow();

    if (lastRow > 1) {
      var sonDeger = arsiv.getRange(lastRow, 1).getValue();
      if (sonDeger instanceof Date) {
        var sonTarihStr = Utilities.formatDate(sonDeger, timeZone, "yyyy-MM-dd");
        if (sonTarihStr === islemTarihiStr) {
          LOG.info("Bugün zaten kayıt var, işlem iptal.");
          return;
        }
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

    LOG.info("Günlük kayıt başarıyla eklendi.");
    ss.toast("Günlük varlık kaydı arşive eklendi.", CONFIG.MENU_NAME, 3);
  } catch (err) {
    LOG.error("gunlukKayit hatası: " + err.message);
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
8. ARŞİVLEME (TASFİYE DESTEKLİ), PERFORMANS MÜHÜRÜ & ZAMANLAYICILAR
   ============================================================ */
function bitenleriArsivle() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var ana = ss.getSheetByName(CONFIG.SHEETS.MAIN) || ss.getSheets()[0];
    var data = ss.getSheetByName(CONFIG.SHEETS.DATA);
    var target = ss.getSheetByName(CONFIG.SHEETS.CLOSED);

    if (!data || !target || data.getLastRow() < 2) return;

    // ANA_SAYFA üzerindeki aktif fon kodlarını oku (tasfiye tamamlandı kontrolü için)
    var aktifAnaFonlar = {};
    if (ana && ana.getLastColumn() >= 2) {
      var ustBasliklar = ana.getRange(1, 2, 1, ana.getLastColumn() - 1).getValues()[0];
      for (var c = 0; c < ustBasliklar.length; c++) {
        var kodBaslik = String(ustBasliklar[c] || "").toUpperCase().trim();
        if (kodBaslik) aktifAnaFonlar[kodBaslik] = true;
      }
    }

    var numRows = data.getLastRow() - 1;
    var numCols = data.getLastColumn();
    var rows = data.getRange(2, 1, numRows, numCols).getValues();

    var bakiye = {};
    var tasfiyeVar = {};
    var tasfiyeBittiIsaretli = {};

    for (var i = 0; i < rows.length; i++) {
      var fon = String(rows[i][1] || "").toUpperCase().trim();
      if (!fon) continue;

      var tip = String(rows[i][2] || "").toUpperCase().trim();
      var adet = safeParseFloat(rows[i][3]);
      var tutar = safeParseFloat(rows[i][5]);
      var manuel = rows[i].length >= 9 ? safeParseFloat(rows[i][8]) : 0;

      if (tip.indexOf("TEMETTÜ") !== -1 || tip.indexOf("TEMETTU") !== -1 || tip.indexOf("KUPON") !== -1) {
        if (adet > 0 && tutar === 0) {
          bakiye[fon] = (bakiye[fon] || 0) + adet;
        }
      } else if (tip.indexOf("AL") !== -1) {
        bakiye[fon] = (bakiye[fon] || 0) + adet;
      } else {
        if (adet > 0) {
          bakiye[fon] = (bakiye[fon] || 0) - adet;
        } else if (manuel > 0 || tutar > 0 || tip.indexOf("TASFİYE") !== -1 || tip.indexOf("TASFIYE") !== -1) {
          tasfiyeVar[fon] = true;
          if (tip.indexOf("TASFİYE") !== -1 || tip.indexOf("TASFIYE") !== -1) {
            tasfiyeBittiIsaretli[fon] = true;
          }
        }
      }
    }

    var biten = Object.keys(bakiye).filter(function(f) {
      var normalBitti = Math.abs(bakiye[f]) < 0.0001;
      var tasfiyeTamamlandi = tasfiyeVar[f] && (tasfiyeBittiIsaretli[f] || !aktifAnaFonlar[f]);
      return normalBitti || tasfiyeTamamlandi;
    });

    var move = rows.filter(function(r) { return biten.indexOf(String(r[1] || "").toUpperCase().trim()) !== -1; });
    var keep = rows.filter(function(r) { return biten.indexOf(String(r[1] || "").toUpperCase().trim()) === -1; });

    if (move.length > 0) {
      target.getRange(target.getLastRow() + 1, 1, move.length, move[0].length).setValues(move);
    }

    data.getRange(2, 1, numRows, numCols).clearContent();

    if (keep.length > 0) {
      data.getRange(2, 1, keep.length, keep[0].length).setValues(keep);
    }

    LOG.info(move.length + " satır işlem arşivlendi.");
    ss.toast(move.length + " satır tamamlanmış işlem arşivlendi.", CONFIG.MENU_NAME, 4);
  } catch (err) {
    LOG.error("bitenleriArsivle hatası: " + err.message);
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

    LOG.info(ay + " performans mühürlendi.");
    ss.toast(ay + " performansı arşive mühürlendi.", CONFIG.MENU_NAME, 3);
  } catch (err) {
    LOG.error("aylikPerformansKaydet hatası: " + err.message);
  } finally {
    lock.releaseLock();
  }
}

function otomatikYenile(e) {
  if (e) {
    var saat = new Date().getHours();
    if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) {
      LOG.debug("Uyku saati, otomatik yenileme pas geçildi.");
      return;
    }
  }

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var hedefAd = CONFIG.SHEETS.MAIN ? String(CONFIG.SHEETS.MAIN).trim() : "";
    var sheet = hedefAd !== "" ? ss.getSheetByName(hedefAd) : ss.getSheets()[0];
    if (!sheet) sheet = ss.getSheets()[0];

    var damga = new Date().toISOString();
    sheet.getRange(CONFIG.REFRESH_CELL).setValue(e ? damga : ("FORCE_" + damga));

    LOG.info("Sayfa yenileme tetiklendi.");
    if (!e) {
      ss.toast("Canlı fiyat yenileme tetiklendi (" + sheet.getName() + "!" + CONFIG.REFRESH_CELL + ").", CONFIG.MENU_NAME, 3);
    }
  } catch (err) {
    LOG.error("otomatikYenile hatası: " + err.message);
  }
}

/* ============================================================
9. API UYANDIRMA (AKILLI KEEP-ALIVE)
   ============================================================ */
function apiUyandir(e) {
  if (e) {
    var saat = new Date().getHours();
    if (saat >= CONFIG.SLEEP_START_HOUR && saat < CONFIG.SLEEP_END_HOUR) {
      LOG.debug("Uyku saati, API uyandırma pas geçildi.");
      return;
    }
  }

  try {
    var healthUrl = CONFIG.API_URL.replace(/\/+$/, "") + "/health";
    var res = UrlFetchApp.fetch(healthUrl, {
      muteHttpExceptions: true,
      headers: getAuthHeaders()
    });
    LOG.debug("API uyanık tutma sinyali gönderildi.");
    if (!e) {
      var kod = res.getResponseCode();
      var mesaj = kod === 200 ? "Sunucu aktif (HTTP 200)." : "Sunucu yanıt kodu: " + kod;
      SpreadsheetApp.getActiveSpreadsheet().toast(mesaj, CONFIG.MENU_NAME, 4);
    }
  } catch (err) {
    LOG.warn("API Uyandırma sinyali uyarısı: " + err.message);
    if (!e) {
      SpreadsheetApp.getActiveSpreadsheet().toast("Sunucuya ulaşılamadı: " + err.message, CONFIG.MENU_NAME, 5);
    }
  }
}

/* ============================================================
10. OTOMATİK YEDEKLEME VE VERİ ARŞİVİ (DRIVE)
   ============================================================ */
function otomatikYedekAlVeTemizle() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var dosya = DriveApp.getFileById(ss.getId());

    var klasorler = DriveApp.getFoldersByName(CONFIG.BACKUP_FOLDER_NAME);
    var hedefKlasor = klasorler.hasNext() ? klasorler.next() : DriveApp.createFolder(CONFIG.BACKUP_FOLDER_NAME);

    var tarih = Utilities.formatDate(new Date(), "GMT+3", "dd.MM.yyyy - HH:mm");
    var yeniAd = "YEDEK_PYS_[" + tarih + "]";
    dosya.makeCopy(yeniAd, hedefKlasor);
    LOG.info("Yeni yedek başarıyla alındı: " + yeniAd);

    var yedekler = hedefKlasor.getFiles();
    var silinenSayisi = 0;
    var bugun = new Date();

    while (yedekler.hasNext()) {
      var yedekDosya = yedekler.next();
      var farkGun = (bugun.getTime() - yedekDosya.getDateCreated().getTime()) / (1000 * 60 * 60 * 24);
      if (farkGun > CONFIG.BACKUP_RETENTION_DAYS) {
        yedekDosya.setTrashed(true);
        silinenSayisi++;
      }
    }

    if (silinenSayisi > 0) {
      LOG.info(silinenSayisi + " adet eski yedek (" + CONFIG.BACKUP_RETENTION_DAYS + " günden eski) silindi.");
    }
  } catch (err) {
    LOG.error("Yedekleme sırasında hata: " + err.message);
  }
}
