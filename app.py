import os
import gc
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from flask import Flask, request, jsonify, render_template_string
from pytefas import Crawler

app = Flask(__name__)
tefas_crawler = Crawler()

# ============================================================
# ORTAM DEĞİŞKENLERİ & YAPILANDIRMA (HERKES KENDİNE GÖRE AYARLAYABİLİR)
# ============================================================
APP_VERSION = "v6.0.3"
APP_TITLE = os.environ.get("APP_TITLE", "TEFAS SHEETS BRIDGE")
APP_SUBTITLE = os.environ.get("APP_SUBTITLE", "Açık Kaynak TEFAS Veri Köprüsü & Canlı İzleme Paneli")
DEFAULT_FUNDS_RAW = os.environ.get("DEFAULT_FUNDS", "AFT,GUH,KZL,GTL,AK3")
DEFAULT_FUNDS = [k.strip().upper() for k in DEFAULT_FUNDS_RAW.split(",") if k.strip()]
CACHE_SURESI = int(os.environ.get("CACHE_TTL_SEC", 900))  # Varsayılan: 15 dakika (900 sn)
ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "").strip()   # Boş bırakılırsa önbellek temizleme şifresiz çalışır

# Türkiye Saat Dilimi (GMT+3)
TR_TZ = timezone(timedelta(hours=3))
BASLANGIC_ZAMANI = time.time()

# Fon Bazlı Akıllı Önbellek
FUND_CACHE = {}

# Son 12 İsteği Tutan Hafif Log Kuyruğu
ISLEM_LOGLARI = deque(maxlen=12)

# TEFAS Sağlık Durumu Takibi
TEFAS_DURUM = {
    "aktif": None,
    "mesaj": "Henüz kontrol edilmedi",
    "son_kontrol": "-"
}

def simdi_str():
    return datetime.now(TR_TZ).strftime("%d.%m.%Y %H:%M:%S")

def get_ram_mb():
    try:
        with open("/proc/self/status", "r") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    return round(int(line.split()[1]) / 1024, 1)
    except Exception:
        pass
    return 0.0

def istemci_turu(req):
    ua = (req.headers.get("User-Agent") or "").lower()
    if "google-apps-script" in ua:
        return "Google Sheets"
    if req.args.get("kaynak") == "panel":
        return "Web Panel"
    return "Tarayıcı / Dış İstek"

def log_ekle(kaynak, endpoint, detay, sure_ms, durum):
    ISLEM_LOGLARI.appendleft({
        "zaman": datetime.now(TR_TZ).strftime("%H:%M:%S"),
        "kaynak": kaynak,
        "endpoint": endpoint,
        "detay": detay,
        "sure_ms": round(sure_ms, 1),
        "durum": durum
    })

def get_pytefas_data(kodlar, force_refresh=False):
    global TEFAS_DURUM
    simdi = time.time()
    zaman_etiketi = simdi_str()

    sonuclar_fiyat = {}
    sonuclar_degisim = {}
    detaylar = {}
    eksik_kodlar = []

    if not force_refresh:
        for kod in kodlar:
            kayit = FUND_CACHE.get(kod)
            if kayit and (simdi - kayit["ts"] < CACHE_SURESI):
                kalan = int(CACHE_SURESI - (simdi - kayit["ts"]))
                sonuclar_fiyat[kod] = kayit["fiyat"]
                sonuclar_degisim[kod] = kayit["degisim"]
                detaylar[kod] = {
                    "fiyat": kayit["fiyat"],
                    "degisim": kayit["degisim"],
                    "kaynak": "CACHE",
                    "kalan_sn": kalan,
                    "cekim_zamani": kayit["cekim_zamani"],
                    "bulten_tarihi": kayit["bulten_tarihi"]
                }
            else:
                eksik_kodlar.append(kod)
    else:
        eksik_kodlar = list(kodlar)

    if not eksik_kodlar:
        return sonuclar_fiyat, sonuclar_degisim, detaylar

    bugun = datetime.now(TR_TZ)
    baslangic = (bugun - timedelta(days=7)).strftime("%Y-%m-%d")
    bitis = bugun.strftime("%Y-%m-%d")

    try:
        df = tefas_crawler.fetch(start=baslangic, end=bitis, kind="YAT")

        if df is not None and not df.empty:
            df = df.sort_values(by='date', ascending=True)
            TEFAS_DURUM = {
                "aktif": True,
                "mesaj": "TEFAS API aktif ve veri akışı sorunsuz.",
                "son_kontrol": zaman_etiketi
            }

            for kod in eksik_kodlar:
                fon_df = df[df['fund_code'] == kod]
                if not fon_df.empty:
                    son_satir = fon_df.iloc[-1]
                    son_fiyat = float(son_satir['price'])
                    bulten_tarihi = str(son_satir['date'])[:10]

                    degisim = 0.0
                    if len(fon_df) >= 2:
                        onceki_fiyat = float(fon_df.iloc[-2]['price'])
                        if onceki_fiyat > 0:
                            degisim = (son_fiyat - onceki_fiyat) / onceki_fiyat

                    sonuclar_fiyat[kod] = son_fiyat
                    sonuclar_degisim[kod] = degisim

                    if son_fiyat > 0:
                        FUND_CACHE[kod] = {
                            "ts": simdi,
                            "fiyat": son_fiyat,
                            "degisim": degisim,
                            "cekim_zamani": zaman_etiketi,
                            "bulten_tarihi": bulten_tarihi
                        }

                    detaylar[kod] = {
                        "fiyat": son_fiyat,
                        "degisim": degisim,
                        "kaynak": "CANLI",
                        "kalan_sn": CACHE_SURESI,
                        "cekim_zamani": zaman_etiketi,
                        "bulten_tarihi": bulten_tarihi
                    }
                else:
                    sonuclar_fiyat[kod] = 0.0
                    sonuclar_degisim[kod] = 0.0
                    detaylar[kod] = {
                        "fiyat": 0.0,
                        "degisim": 0.0,
                        "kaynak": "BULUNAMADI",
                        "kalan_sn": 0,
                        "cekim_zamani": zaman_etiketi,
                        "bulten_tarihi": "-"
                    }

            del df
            gc.collect()
        else:
            TEFAS_DURUM = {
                "aktif": False,
                "mesaj": "TEFAS boş yanıt döndürdü (Planlı bakım çalışması olabilir).",
                "son_kontrol": zaman_etiketi
            }
            for kod in eksik_kodlar:
                sonuclar_fiyat[kod] = 0.0
                sonuclar_degisim[kod] = 0.0
                detaylar[kod] = {
                    "fiyat": 0.0,
                    "degisim": 0.0,
                    "kaynak": "HATA",
                    "kalan_sn": 0,
                    "cekim_zamani": zaman_etiketi,
                    "bulten_tarihi": "-"
                }

    except Exception as e:
        print(f"pytefas Hatası: {str(e)}")
        gc.collect()
        TEFAS_DURUM = {
            "aktif": False,
            "mesaj": "TEFAS erişilemiyor (Planlı bakım veya bağlantı engeli).",
            "son_kontrol": zaman_etiketi
        }
        for kod in eksik_kodlar:
            sonuclar_fiyat[kod] = 0.0
            sonuclar_degisim[kod] = 0.0
            detaylar[kod] = {
                "fiyat": 0.0,
                "degisim": 0.0,
                "kaynak": "HATA",
                "kalan_sn": 0,
                "cekim_zamani": zaman_etiketi,
                "bulten_tarihi": "-"
            }

    return sonuclar_fiyat, sonuclar_degisim, detaylar

# ============================================================
# SAĞLIK KONTROLÜ & GOOGLE SHEETS ENDPOINT'LERİ
# ============================================================
@app.route('/health')
def health_check():
    return jsonify({
        "status": "ok",
        "version": APP_VERSION,
        "uptime_sn": int(time.time() - BASLANGIC_ZAMANI),
        "ram_mb": get_ram_mb(),
        "cache_adet": len(FUND_CACHE)
    })

@app.route('/toplu_fiyat')
def get_toplu_fiyat():
    t0 = time.time()
    kodlar_str = request.args.get('kodlar', '').upper()
    if not kodlar_str:
        return jsonify({})
    kod_listesi = [k.strip() for k in kodlar_str.split(',') if k.strip()]
    fiyatlar, _, detaylar = get_pytefas_data(kod_listesi)
    sure_ms = (time.time() - t0) * 1000
    kaynak_etiket = "Cache" if all(d.get("kaynak") == "CACHE" for d in detaylar.values()) else "TEFAS Canlı"
    durum = "Başarılı" if any(v > 0 for v in fiyatlar.values()) else "Veri Yok / Bakım"
    log_ekle(istemci_turu(request), "/toplu_fiyat (" + ",".join(kod_listesi) + ")", kaynak_etiket, sure_ms, durum)
    return jsonify(fiyatlar)

@app.route('/toplu_degisim')
def get_toplu_degisim():
    t0 = time.time()
    kodlar_str = request.args.get('kodlar', '').upper()
    if not kodlar_str:
        return jsonify({})
    kod_listesi = [k.strip() for k in kodlar_str.split(',') if k.strip()]
    _, degisimler, detaylar = get_pytefas_data(kod_listesi)
    sure_ms = (time.time() - t0) * 1000
    kaynak_etiket = "Cache" if all(d.get("kaynak") == "CACHE" for d in detaylar.values()) else "TEFAS Canlı"
    durum = "Başarılı" if any(v != 0 for v in degisimler.values()) else "Veri Yok / Bakım"
    log_ekle(istemci_turu(request), "/toplu_degisim (" + ",".join(kod_listesi) + ")", kaynak_etiket, sure_ms, durum)
    return jsonify(degisimler)

# ============================================================
# WEB KONTROL PANELİ API ENDPOINT'LERİ
# ============================================================
@app.route('/api/panel_test')
def api_panel_test():
    t0 = time.time()
    kodlar_str = request.args.get('kodlar', '').upper()
    force = request.args.get('force', '0') == '1'
    if not kodlar_str:
        return jsonify({"sonuclar": {}, "sure_ms": 0})
    kod_listesi = [k.strip() for k in kodlar_str.split(',') if k.strip()]
    _, _, detaylar = get_pytefas_data(kod_listesi, force_refresh=force)
    sure_ms = round((time.time() - t0) * 1000, 1)
    durum = "Başarılı" if any(d["fiyat"] > 0 for d in detaylar.values()) else "TEFAS Yanıt Yok"
    log_ekle("Web Panel", "Test (" + ",".join(kod_listesi) + ")", "Zorla Yenile" if force else "Akıllı Sorgu", sure_ms, durum)
    return jsonify({
        "sonuclar": detaylar,
        "sure_ms": sure_ms,
        "tefas_durum": TEFAS_DURUM
    })

@app.route('/api/sistem_durumu')
def api_sistem_durumu():
    simdi = time.time()
    aktif_cache = {k: v for k, v in FUND_CACHE.items() if simdi - v["ts"] < CACHE_SURESI}
    FUND_CACHE.clear()
    FUND_CACHE.update(aktif_cache)

    if TEFAS_DURUM["aktif"] is None:
        test_kodu = DEFAULT_FUNDS[0] if DEFAULT_FUNDS else "AFT"
        get_pytefas_data([test_kodu], force_refresh=False)

    en_yakin_bitis = 0
    if FUND_CACHE:
        en_yakin_bitis = max(0, int(min(CACHE_SURESI - (simdi - v["ts"]) for v in FUND_CACHE.values())))

    resp = jsonify({
        "uptime_sn": int(simdi - BASLANGIC_ZAMANI),
        "ram_mb": get_ram_mb(),
        "cache_adet": len(FUND_CACHE),
        "cache_kodlar": list(FUND_CACHE.keys()),
        "cache_kalan_sn": en_yakin_bitis,
        "cache_ttl": CACHE_SURESI,
        "admin_required": bool(ADMIN_TOKEN),
        "tefas_durum": TEFAS_DURUM,
        "loglar": list(ISLEM_LOGLARI),
        "sunucu_saati": simdi_str()
    })
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    return resp

@app.route('/api/cache_temizle', methods=['POST'])
def api_cache_temizle():
    if ADMIN_TOKEN:
        data = request.get_json(silent=True) or {}
        gelen_token = (request.headers.get("X-Admin-Token") or data.get("token") or "").strip()
        if gelen_token != ADMIN_TOKEN:
            log_ekle("Web Panel", "Cache Temizle", "Yetkisiz Deneme", 0.5, "Reddedildi")
            return jsonify({"ok": False, "mesaj": "Geçersiz yönetici şifresi!"}), 403

    adet = len(FUND_CACHE)
    FUND_CACHE.clear()
    gc.collect()
    log_ekle("Web Panel", "Cache Temizle", str(adet) + " fon silindi", 0.5, "Temizlendi")
    return jsonify({"ok": True, "silinen": adet, "cache_adet": 0})

# ============================================================
# ANA SAYFA (TEFAS SHEETS BRIDGE KONTROL MERKEZİ)
# ============================================================
HTML_PANEL = r"""<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{{ app_title }} // Finans API Merkezi</title>
<style>
  :root {
    --bg: #090d16;
    --card: #111827;
    --border: #1f2937;
    --text: #f3f4f6;
    --muted: #9ca3af;
    --emerald: #10b981;
    --emerald-bg: rgba(16, 185, 129, 0.12);
    --amber: #f59e0b;
    --amber-bg: rgba(245, 158, 11, 0.12);
    --red: #ef4444;
    --red-bg: rgba(239, 68, 68, 0.12);
    --blue: #3b82f6;
    --blue-bg: rgba(59, 130, 246, 0.12);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background-color: var(--bg);
    color: var(--text);
    line-height: 1.5;
    padding: 24px 16px;
  }
  .container { max-width: 1080px; margin: 0 auto; }
  header {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
    gap: 16px; margin-bottom: 20px; padding-bottom: 18px; border-bottom: 1px solid var(--border);
  }
  .brand h1 { font-size: 1.35rem; font-weight: 700; letter-spacing: 0.4px; display: flex; align-items: center; gap: 10px; }
  .brand span.ver { font-size: 0.75rem; background: var(--emerald-bg); color: var(--emerald); padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(16,185,129,0.3); }
  .brand p { color: var(--muted); font-size: 0.85rem; margin-top: 3px; }
  .header-right { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .status-pill {
    display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px;
    border-radius: 999px; font-size: 0.83rem; font-weight: 600; border: 1px solid var(--border);
    background: var(--card);
  }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--muted); }
  .dot.ok { background: var(--emerald); box-shadow: 0 0 8px var(--emerald); }
  .dot.err { background: var(--red); box-shadow: 0 0 8px var(--red); }
  .dot.wait { background: var(--amber); animation: pulse 1.2s infinite; }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }

  .grid-4 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
  .stat-card {
    background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px;
  }
  .stat-label { font-size: 0.76rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; }
  .stat-val { font-size: 1.22rem; font-weight: 700; margin-top: 6px; font-variant-numeric: tabular-nums; }
  .stat-sub { font-size: 0.78rem; color: var(--muted); margin-top: 4px; }
  .ram-bar { height: 5px; background: #1f2937; border-radius: 4px; overflow: hidden; margin-top: 8px; }
  .ram-fill { height: 100%; background: var(--emerald); width: 12%; transition: width 0.4s; }
  .cache-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
  .cache-tag { font-size: 0.7rem; background: var(--amber-bg); color: var(--amber); padding: 2px 6px; border-radius: 4px; font-weight: 600; }

  .panel {
    background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 20px;
  }
  .panel-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
  .panel-title { font-size: 1rem; font-weight: 600; }

  .quick-btns { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  button {
    cursor: pointer; font-family: inherit; font-size: 0.82rem; font-weight: 600;
    border-radius: 8px; padding: 7px 12px; border: 1px solid var(--border);
    background: #1a2234; color: var(--text); transition: all 0.15s;
  }
  button:hover { background: #243049; border-color: #374151; }
  button.primary { background: var(--emerald); color: #052e16; border-color: var(--emerald); }
  button.primary:hover { background: #34d399; }
  button.portfolio { background: var(--blue-bg); color: #60a5fa; border-color: rgba(59,130,246,0.35); }
  button.portfolio:hover { background: rgba(59,130,246,0.22); }
  button.danger { background: var(--red-bg); color: #f87171; border-color: rgba(239,68,68,0.3); }
  button.danger:hover { background: rgba(239,68,68,0.22); }

  .search-row { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
  input[type="text"] {
    flex: 1; min-width: 220px; background: #0b101d; border: 1px solid var(--border);
    color: var(--text); padding: 10px 14px; border-radius: 8px; font-size: 0.9rem;
    text-transform: uppercase; outline: none;
  }
  input[type="text"]:focus { border-color: var(--emerald); }

  .meta-strip {
    display: flex; flex-wrap: wrap; gap: 16px; align-items: center; font-size: 0.8rem;
    color: var(--muted); background: #0b101d; padding: 10px 14px; border-radius: 8px;
    border: 1px solid var(--border); margin-bottom: 14px;
  }
  .badge { padding: 2px 8px; border-radius: 6px; font-weight: 600; font-size: 0.75rem; }
  .badge.cache { background: var(--amber-bg); color: var(--amber); }
  .badge.live { background: var(--emerald-bg); color: var(--emerald); }
  .badge.err { background: var(--red-bg); color: var(--red); }

  .endpoint-bar {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px;
    background: #0b101d; border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px;
    margin-top: 14px; font-size: 0.78rem; color: var(--muted);
  }
  .toggle-label { display: inline-flex; align-items: center; gap: 6px; font-size: 0.8rem; color: var(--muted); cursor: pointer; }
  table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
  th { text-align: left; color: var(--muted); font-weight: 600; padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 0.76rem; text-transform: uppercase; }
  td { padding: 11px 12px; border-bottom: 1px solid rgba(31,41,55,0.6); font-variant-numeric: tabular-nums; }
  tr:last-child td { border-bottom: none; }
  .pos { color: var(--emerald); font-weight: 600; }
  .neg { color: var(--red); font-weight: 600; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .empty-state { text-align: center; padding: 28px; color: var(--muted); font-size: 0.88rem; }

  footer {
    margin-top: 28px; padding-top: 18px; border-top: 1px solid var(--border);
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
    gap: 12px; font-size: 0.78rem; color: var(--muted);
  }
  footer a { color: #60a5fa; text-decoration: none; }
  footer a:hover { text-decoration: underline; }
  .disclaimer {
    width: 100%; background: rgba(245, 158, 11, 0.06); border: 1px solid rgba(245, 158, 11, 0.2);
    color: #d1d5db; padding: 10px 14px; border-radius: 8px; font-size: 0.76rem; margin-bottom: 8px;
  }
</style>
</head>
<body>
<div class="container">
  <header>
    <div class="brand">
      <h1>{{ app_title }} <span class="ver">{{ app_version }}</span></h1>
      <p>{{ app_subtitle }}</p>
    </div>
    <div class="header-right">
      <div class="status-pill" id="piyasaPill">
        <span class="dot wait" id="piyasaDot"></span>
        <span id="piyasaText">Piyasa Saati...</span>
      </div>
      <div class="status-pill" id="tefasPill">
        <span class="dot wait" id="tefasDot"></span>
        <span id="tefasText">TEFAS Kontrol Ediliyor...</span>
      </div>
    </div>
  </header>

  <div class="grid-4">
    <div class="stat-card">
      <div class="stat-label">Kesintisiz Uptime</div>
      <div class="stat-val mono" id="uptimeVal">--:--:--</div>
      <div class="stat-sub">Keep-Alive Uyku Korumalı</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Sunucu Bellek (RAM)</div>
      <div class="stat-val mono" id="ramVal">-- MB / 512 MB</div>
      <div class="ram-bar"><div class="ram-fill" id="ramFill"></div></div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Önbellek (Cache) Havuzu</div>
      <div class="stat-val mono" id="cacheVal">0 Fon</div>
      <div class="stat-sub" id="cacheSub">TTL: {{ cache_dk }} Dakika</div>
      <div class="cache-tags" id="cacheTags"></div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Son TEFAS Kontrolü</div>
      <div class="stat-val mono" style="font-size:1rem;" id="lastCheckVal">-</div>
      <div class="stat-sub" id="tefasMsgSub">Bekleniyor...</div>
    </div>
  </div>

  <div class="panel">
    <div class="panel-header">
      <div class="panel-title">Canlı Fon Sorgulama & Test Laboratuvarı</div>
      <button class="danger" onclick="cacheTemizle()">Önbelleği Temizle</button>
    </div>

    <div class="quick-btns">
      <button class="portfolio" onclick="hizliTest('{{ default_funds_str }}')">Örnek Sepet ({{ default_funds_str }})</button>
      {% for fon in default_funds %}
      <button onclick="hizliTest('{{ fon }}')">{{ fon }}</button>
      {% endfor %}
    </div>

    <div class="search-row">
      <input type="text" id="kodInput" placeholder="Fon kodlarını virgülle yazın (Örn: AFT, GUH, KZL)" value="{{ default_funds_str }}">
      <button class="primary" onclick="fonSorgula(false)">Fiyatları Getir</button>
      <button style="background:#1a2234; color:#f3f4f6; border-color:#1f2937;" onclick="fonSorgula(true)">Zorla Canlı Çek</button>
    </div>

    <div class="meta-strip" id="metaStrip" style="display:none;">
      <span>Kaynak: <span id="metaKaynak"></span></span>
      <span>Son Çekim: <strong class="mono" id="metaZaman">-</strong></span>
      <span>Bülten Tarihi: <strong class="mono" id="metaBulten">-</strong></span>
      <span>Yanıt: <strong class="mono" id="metaSure">-</strong></span>
      <span>Sepet Ort. Değişim: <strong class="mono" id="metaOrt">-</strong></span>
      <span id="metaGeriSayimWrap" style="display:none;">Cache Kalan: <strong class="mono" style="color:var(--amber);" id="metaGeriSayim">-</strong></span>
    </div>

    <div id="sonucAlani">
      <div class="empty-state">Yukarıdaki hazır sepet butonuna tıklayarak veya fon kodu yazarak anlık test yapabilirsiniz.</div>
    </div>

    <div class="endpoint-bar">
      <span>Google Sheets API Uçları: <strong style="color:var(--emerald);">/toplu_fiyat & /toplu_degisim</strong></span>
      <button onclick="endpointKopyala()" id="copyBtn">Test JSON Linkini Kopyala</button>
    </div>
  </div>

  <div class="panel">
    <div class="panel-header">
      <div class="panel-title">Son API İstek Geçmişi (Canlı Log)</div>
      <div style="display:flex; align-items:center; gap:12px;">
        <label class="toggle-label">
          <input type="checkbox" id="autoLogCheck" checked> 30 sn Otomatik İzle
        </label>
        <button onclick="sistemDurumuYukle()">Logları Yenile</button>
      </div>
    </div>
    <div id="logAlani">
      <div class="empty-state">Henüz kaydedilmiş istek yok.</div>
    </div>
  </div>

  <footer>
    <div class="disclaimer">
      <strong>Yasal Uyarı:</strong> Bu yazılım yalnızca kişisel portföy takibi ve teknik veri entegrasyonu amacıyla açık kaynak olarak sunulmuştur; herhangi bir yatırım tavsiyesi niteliği taşımaz.
    </div>
    <div>Geliştirici: <strong>Haktan Eren Koçan</strong> • İletişim: <a href="mailto:haktanerenkocan@gmail.com">haktanerenkocan@gmail.com</a></div>
    <div>Açık Kaynak (MIT): <a href="https://github.com/haktanerenkocan-ai/tefas-sheets-bridge" target="_blank" rel="noopener">GitHub Deposu</a></div>
  </footer>
</div>

<script>
  var uptimeSn = 0;
  var aktifGeriSayimSn = 0;
  var adminRequired = false;
  var cacheTtlVarsayilan = {{ cache_ttl }};

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function piyasaDurumuGuncelle() {
    var trNow = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
    var gun = trNow.getDay();
    var saat = trNow.getHours();
    var dot = document.getElementById('piyasaDot');
    var text = document.getElementById('piyasaText');

    if (gun === 0 || gun === 6) {
      dot.className = 'dot err';
      text.textContent = 'Hafta Sonu (Piyasa Kapalı)';
      text.style.color = '#9ca3af';
    } else if (saat >= 9 && saat < 18) {
      dot.className = 'dot ok';
      text.textContent = 'TEFAS İşlem Saatleri (Açık)';
      text.style.color = '#10b981';
    } else {
      dot.className = 'dot wait';
      text.textContent = 'Seans Dışı (Son Bülten Geçerli)';
      text.style.color = '#f59e0b';
    }
  }

  function formatSure(sn) {
    var gun = Math.floor(sn / 86400);
    var saat = Math.floor((sn % 86400) / 3600);
    var dk = Math.floor((sn % 3600) / 60);
    var s = sn % 60;
    var zaman = pad2(saat) + ':' + pad2(dk) + ':' + pad2(s);
    return gun > 0 ? (gun + 'g ' + zaman) : zaman;
  }

  function formatDkSn(sn) {
    var dk = Math.floor(sn / 60);
    var s = sn % 60;
    return pad2(dk) + ':' + pad2(s);
  }

  function escapeHtml(str) {
    var map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(str).replace(/[&<>"']/g, function(m) { return map[m]; });
  }

  function cacheKartSifirla() {
    document.getElementById('cacheVal').textContent = '0 Fon Kayıtlı';
    document.getElementById('cacheSub').textContent = 'Önbellek şu an boş';
    document.getElementById('cacheTags').innerHTML = '';
    aktifGeriSayimSn = 0;
    document.getElementById('metaGeriSayimWrap').style.display = 'none';
  }

  setInterval(function() {
    if (uptimeSn > 0) {
      uptimeSn++;
      document.getElementById('uptimeVal').textContent = formatSure(uptimeSn);
    }
    if (aktifGeriSayimSn > 0) {
      aktifGeriSayimSn--;
      document.getElementById('metaGeriSayim').textContent = formatDkSn(aktifGeriSayimSn);
    }
  }, 1000);

  setInterval(function() {
    piyasaDurumuGuncelle();
    if (document.getElementById('autoLogCheck').checked) {
      sistemDurumuYukle();
    }
  }, 30000);

  function tefasRozetGuncelle(durum) {
    var dot = document.getElementById('tefasDot');
    var text = document.getElementById('tefasText');
    var sub = document.getElementById('tefasMsgSub');
    var last = document.getElementById('lastCheckVal');

    last.textContent = durum.son_kontrol || '-';
    sub.textContent = durum.mesaj || '';

    if (durum.aktif === true) {
      dot.className = 'dot ok';
      text.textContent = 'TEFAS AKTİF (Çevrimiçi)';
      text.style.color = '#10b981';
    } else if (durum.aktif === false) {
      dot.className = 'dot err';
      text.textContent = 'TEFAS BAKIMDA / ERİŞİLEMİYOR';
      text.style.color = '#ef4444';
    } else {
      dot.className = 'dot wait';
      text.textContent = 'Kontrol Ediliyor...';
    }
  }

  async function sistemDurumuYukle() {
    try {
      var res = await fetch('/api/sistem_durumu?t=' + Date.now(), { cache: 'no-store' });
      var data = await res.json();
      uptimeSn = data.uptime_sn;
      adminRequired = Boolean(data.admin_required);
      document.getElementById('uptimeVal').textContent = formatSure(uptimeSn);

      var ram = data.ram_mb;
      document.getElementById('ramVal').textContent = ram + ' MB / 512 MB';
      var yuzde = Math.min(100, Math.round((ram / 512) * 100));
      var fill = document.getElementById('ramFill');
      fill.style.width = yuzde + '%';
      fill.style.background = yuzde > 80 ? '#ef4444' : (yuzde > 60 ? '#f59e0b' : '#10b981');

      if (data.cache_adet > 0) {
        document.getElementById('cacheVal').textContent = data.cache_adet + ' Fon Kayıtlı';
        document.getElementById('cacheSub').textContent = 'En yakın yenileme: ' + formatDkSn(data.cache_kalan_sn);
        var kodlar = data.cache_kodlar || [];
        document.getElementById('cacheTags').innerHTML = kodlar.map(function(k) {
          return '<span class="cache-tag mono">' + escapeHtml(k) + '</span>';
        }).join('');
      } else {
        cacheKartSifirla();
      }

      tefasRozetGuncelle(data.tefas_durum);
      loglariCiz(data.loglar);
    } catch (e) {
      console.error(e);
    }
  }

  function loglariCiz(loglar) {
    var alan = document.getElementById('logAlani');
    if (!loglar || loglar.length === 0) {
      alan.innerHTML = '<div class="empty-state">Henüz kaydedilmiş istek yok.</div>';
      return;
    }
    var html = '<table><thead><tr><th>Saat</th><th>Kaynak</th><th>İşlem / Fonlar</th><th>Mod</th><th>Süre</th><th>Durum</th></tr></thead><tbody>';
    for (var i = 0; i < loglar.length; i++) {
      var l = loglar[i];
      var badgeCls = (l.durum.indexOf('Başarılı') !== -1 || l.durum.indexOf('Temizlendi') !== -1) ? 'live' : 'err';
      html += '<tr>' +
        '<td class="mono">' + escapeHtml(l.zaman) + '</td>' +
        '<td>' + escapeHtml(l.kaynak) + '</td>' +
        '<td class="mono">' + escapeHtml(l.endpoint) + '</td>' +
        '<td>' + escapeHtml(l.detay) + '</td>' +
        '<td class="mono">' + l.sure_ms + ' ms</td>' +
        '<td><span class="badge ' + badgeCls + '">' + escapeHtml(l.durum) + '</span></td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    alan.innerHTML = html;
  }

  function hizliTest(kodlar) {
    document.getElementById('kodInput').value = kodlar;
    fonSorgula(false);
  }

  async function fonSorgula(force) {
    var raw = document.getElementById('kodInput').value.trim();
    if (!raw) return;

    var alan = document.getElementById('sonucAlani');
    alan.innerHTML = '<div class="empty-state">TEFAS verileri sorgulanıyor, lütfen bekleyin...</div>';

    try {
      var url = '/api/panel_test?kodlar=' + encodeURIComponent(raw) + '&force=' + (force ? '1' : '0') + '&t=' + Date.now();
      var res = await fetch(url, { cache: 'no-store' });
      var data = await res.json();
      tefasRozetGuncelle(data.tefas_durum);

      var kodlar = Object.keys(data.sonuclar);
      if (kodlar.length === 0) {
        alan.innerHTML = '<div class="empty-state">Sonuç bulunamadı.</div>';
        return;
      }

      var ilk = data.sonuclar[kodlar[0]];
      var hepsiCache = kodlar.every(function(k) { return data.sonuclar[k].kaynak === 'CACHE'; });
      var herhangiHata = kodlar.some(function(k) { return data.sonuclar[k].kaynak === 'HATA'; });

      var gecerliDegisimler = kodlar
        .filter(function(k) { return data.sonuclar[k].fiyat > 0; })
        .map(function(k) { return data.sonuclar[k].degisim; });

      var ortDeg = 0;
      if (gecerliDegisimler.length > 0) {
        var toplam = gecerliDegisimler.reduce(function(a, b) { return a + b; }, 0);
        ortDeg = (toplam / gecerliDegisimler.length) * 100;
      }

      var ortEl = document.getElementById('metaOrt');
      ortEl.textContent = (ortDeg > 0 ? '+' : '') + '%' + ortDeg.toFixed(2);
      ortEl.style.color = ortDeg > 0 ? '#10b981' : (ortDeg < 0 ? '#ef4444' : '#f3f4f6');

      var metaStrip = document.getElementById('metaStrip');
      metaStrip.style.display = 'flex';
      document.getElementById('metaZaman').textContent = ilk.cekim_zamani;
      document.getElementById('metaBulten').textContent = ilk.bulten_tarihi;
      document.getElementById('metaSure').textContent = data.sure_ms + ' ms';

      var kaynakEl = document.getElementById('metaKaynak');
      var geriWrap = document.getElementById('metaGeriSayimWrap');

      if (herhangiHata) {
        kaynakEl.innerHTML = '<span class="badge err">TEFAS Yanıt Vermedi (Bakım / Hata)</span>';
        geriWrap.style.display = 'none';
        aktifGeriSayimSn = 0;
      } else if (hepsiCache) {
        kaynakEl.innerHTML = '<span class="badge cache">Önbellekten (Cache)</span>';
        var kalanlar = kodlar.map(function(k) { return data.sonuclar[k].kalan_sn; });
        var minKalan = Math.min.apply(null, kalanlar);
        aktifGeriSayimSn = minKalan;
        document.getElementById('metaGeriSayim').textContent = formatDkSn(minKalan);
        geriWrap.style.display = 'inline';
      } else {
        kaynakEl.innerHTML = '<span class="badge live">Canlı TEFAS Verisi</span>';
        aktifGeriSayimSn = cacheTtlVarsayilan;
        document.getElementById('metaGeriSayim').textContent = formatDkSn(cacheTtlVarsayilan);
        geriWrap.style.display = 'inline';
      }

      var html = '<table><thead><tr><th>Fon Kodu</th><th>Güncel Fiyat (₺)</th><th>Günlük Değişim</th><th>Bülten Tarihi</th><th>Kaynak</th></tr></thead><tbody>';

      for (var i = 0; i < kodlar.length; i++) {
        var k = kodlar[i];
        var d = data.sonuclar[k];
        var yuzde = (d.degisim * 100).toFixed(2);
        var degCls = d.degisim > 0 ? 'pos' : (d.degisim < 0 ? 'neg' : '');
        var degIsaret = d.degisim > 0 ? '+' : '';
        var kBadge = d.kaynak === 'CACHE'
          ? '<span class="badge cache">Cache</span>'
          : (d.kaynak === 'CANLI' ? '<span class="badge live">Canlı</span>' : '<span class="badge err">Yok / Bakım</span>');
        var fiyatStr = d.fiyat > 0 ? (d.fiyat.toFixed(6) + ' ₺') : '0.000000 ₺';

        html += '<tr>' +
          '<td class="mono" style="font-weight:700;">' + escapeHtml(k) + '</td>' +
          '<td class="mono">' + fiyatStr + '</td>' +
          '<td class="mono ' + degCls + '">' + degIsaret + '%' + yuzde + '</td>' +
          '<td class="mono">' + escapeHtml(d.bulten_tarihi) + '</td>' +
          '<td>' + kBadge + '</td>' +
          '</tr>';
      }
      html += '</tbody></table>';
      alan.innerHTML = html;

      sistemDurumuYukle();
    } catch (e) {
      alan.innerHTML = '<div class="empty-state">Sunucuya bağlanırken hata oluştu.</div>';
    }
  }

  async function cacheTemizle() {
    var token = "";
    if (adminRequired) {
      token = prompt("Yönetici şifresini (ADMIN_TOKEN) girin:");
      if (token === null) return;
    }
    var res = await fetch('/api/cache_temizle', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
      body: JSON.stringify({ token: token })
    });
    if (!res.ok) {
      alert("Yetkisiz işlem: Şifre hatalı.");
      return;
    }
    cacheKartSifirla();
    document.getElementById('sonucAlani').innerHTML = '<div class="empty-state">Önbellek temizlendi. Güncel veri çekmek için fon sorgulayabilirsiniz.</div>';
    document.getElementById('metaStrip').style.display = 'none';
    await sistemDurumuYukle();
  }

  function endpointKopyala() {
    var raw = document.getElementById('kodInput').value.trim().toUpperCase() || '{{ default_funds_str }}';
    var url = window.location.origin + '/toplu_fiyat?kodlar=' + encodeURIComponent(raw);
    navigator.clipboard.writeText(url);
    var btn = document.getElementById('copyBtn');
    btn.textContent = 'Kopyalandı!';
    setTimeout(function() { btn.textContent = 'Test JSON Linkini Kopyala'; }, 2000);
  }

  document.getElementById('kodInput').addEventListener('keydown', function(e) {
    if (e.key === 'Enter') fonSorgula(false);
  });

  piyasaDurumuGuncelle();
  sistemDurumuYukle();
</script>
</body>
</html>
"""

@app.route('/')
def home():
    return render_template_string(
        HTML_PANEL,
        app_version=APP_VERSION,
        app_title=APP_TITLE,
        app_subtitle=APP_SUBTITLE,
        default_funds=DEFAULT_FUNDS,
        default_funds_str=",".join(DEFAULT_FUNDS),
        cache_ttl=CACHE_SURESI,
        cache_dk=max(1, CACHE_SURESI // 60)
    )

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host='0.0.0.0', port=port)
