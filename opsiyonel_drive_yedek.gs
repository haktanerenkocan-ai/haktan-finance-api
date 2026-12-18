/**
 * İSTEĞE BAĞLI MODÜL: Haftalık Otomatik Google Drive Yedekleme (v7.1.2)
 * Ana betikteki CONFIG.BACKUP_FOLDER_NAME, CONFIG.BACKUP_RETENTION_DAYS ve
 * CONFIG.TIMEZONE ayarlarını okur; tanımlı değilse varsayılan değerleri kullanır.
 * Yalnızca bu dosya projeye eklendiğinde Google Drive izni istenir.
 */
function otomatikYedekAlVeTemizle() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hasConfig = (typeof CONFIG !== "undefined" && CONFIG);

  var klasorAdi = (hasConfig && CONFIG.BACKUP_FOLDER_NAME && String(CONFIG.BACKUP_FOLDER_NAME).trim() !== "")
    ? String(CONFIG.BACKUP_FOLDER_NAME).trim()
    : "PYS Yedek Arşivi";

  var rawGun = hasConfig ? Number(CONFIG.BACKUP_RETENTION_DAYS) : NaN;
  var saklamaGunu = (!isNaN(rawGun) && rawGun > 0) ? rawGun : 7;

  var tz = (hasConfig && CONFIG.TIMEZONE && String(CONFIG.TIMEZONE).trim() !== "")
    ? String(CONFIG.TIMEZONE).trim()
    : (Session.getScriptTimeZone() || "GMT+3");

  var menuAdi = (hasConfig && CONFIG.MENU_NAME && String(CONFIG.MENU_NAME).trim() !== "")
    ? String(CONFIG.MENU_NAME).trim()
    : "Drive Yedeği";

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    ss.toast("Yedekleme şu an meşgul, birkaç saniye sonra tekrar deneyin.", menuAdi, 4);
    return;
  }

  try {
    var klasorler = DriveApp.getFoldersByName(klasorAdi);
    var klasor = klasorler.hasNext() ? klasorler.next() : DriveApp.createFolder(klasorAdi);

    var tarihStr = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd_HH-mm");
    var dosya = DriveApp.getFileById(ss.getId());
    dosya.makeCopy(ss.getName() + " - Yedek (" + tarihStr + ")", klasor);

    // Saklama süresinden eski yedek kopyalarını temizle
    var sinirMs = Date.now() - (saklamaGunu * 24 * 60 * 60 * 1000);
    var mevcutDosyalar = klasor.getFiles();
    while (mevcutDosyalar.hasNext()) {
      var f = mevcutDosyalar.next();
      if (!f.isTrashed() && f.getName().indexOf(" - Yedek (") !== -1 && f.getDateCreated().getTime() < sinirMs) {
        f.setTrashed(true);
      }
    }

    ss.toast("Yedek '" + klasorAdi + "' klasörüne kaydedildi (" + saklamaGunu + " gün saklama).", menuAdi, 5);
  } catch (err) {
    ss.toast("Drive yedekleme hatası: " + err.message, menuAdi, 6);
  } finally {
    lock.releaseLock();
  }
}
