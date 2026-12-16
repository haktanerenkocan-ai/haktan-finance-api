/**
 * İSTEĞE BAĞLI MODÜL: Haftalık Otomatik Google Drive Yedekleme
 * Bu dosya yalnızca Google Drive üzerinde "PYS Yedek Arşivi" klasörü oluşturmak
 * ve son 7 günün kopyasını saklamak amacıyla Drive izni kullanır.
 */
function otomatikYedekAlVeTemizle() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var klasorAdi = "PYS Yedek Arşivi";
  var klasorler = DriveApp.getFoldersByName(klasorAdi);
  var klasor = klasorler.hasNext() ? klasorler.next() : DriveApp.createFolder(klasorAdi);

  var tz = Session.getScriptTimeZone() || "Europe/Istanbul";
  var tarihStr = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd_HH-mm");
  var dosya = DriveApp.getFileById(ss.getId());
  dosya.makeCopy(ss.getName() + " - Yedek (" + tarihStr + ")", klasor);

  // 7 günden eski yedekleri temizle
  var sinirMs = Date.now() - (7 * 24 * 60 * 60 * 1000);
  var mevcutDosyalar = klasor.getFiles();
  while (mevcutDosyalar.hasNext()) {
    var f = mevcutDosyalar.next();
    if (f.getDateCreated().getTime() < sinirMs) {
      f.setTrashed(true);
    }
  }

  ss.toast("Yedek '" + klasorAdi + "' klasörüne kaydedildi.", "Drive Yedeği", 5);
}
