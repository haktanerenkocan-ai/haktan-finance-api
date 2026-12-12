import os
import time
from flask import Flask, request, jsonify
from datetime import datetime, timedelta
from pytefas import Crawler

app = Flask(__name__)
tefas_crawler = Crawler()

# Dahili RAM Önbelleği (15 dakika = 900 saniye geçerli)
CACHE = {}
CACHE_SURESI = 900

def get_pytefas_data(kodlar):
    simdi = time.time()
    cache_anahtari = ",".join(sorted(kodlar))
    
    # Eğer son 15 dakika içinde bu kodlar çekildiyse TEFAS'a gitme, önbellekten ver
    if cache_anahtari in CACHE:
        kayit_zamani, fiyatlar, degisimler = CACHE[cache_anahtari]
        if simdi - kayit_zamani < CACHE_SURESI:
            return fiyatlar, degisimler

    bugun = datetime.now()
    baslangic = (bugun - timedelta(days=10)).strftime("%Y-%m-%d")
    bitis = bugun.strftime("%Y-%m-%d")
    
    sonuclar_fiyat = {}
    sonuclar_degisim = {}
    
    for kod in kodlar:
        try:
            # Tüm TEFAS yerine SADECE ilgili fonu çekiyoruz (RAM dostu & çok hızlı)
            df = tefas_crawler.fetch(start=baslangic, end=bitis, name=kod, kind="YAT")
            
            if df is not None and not df.empty:
                df = df.sort_values(by='date', ascending=True)
                son_fiyat = float(df.iloc[-1]['price'])
                sonuclar_fiyat[kod] = son_fiyat
                
                if len(df) >= 2:
                    onceki_fiyat = float(df.iloc[-2]['price'])
                    sonuclar_degisim[kod] = (son_fiyat - onceki_fiyat) / onceki_fiyat if onceki_fiyat > 0 else 0.0
                else:
                    sonuclar_degisim[kod] = 0.0
            else:
                sonuclar_fiyat[kod] = 0.0
                sonuclar_degisim[kod] = 0.0
                
            # TEFAS'ı boğmamak için fonlar arası çok kısa nefes payı
            time.sleep(0.3)
            
        except Exception as e:
            print(f"pytefas Hatası ({kod}): {str(e)}")
            sonuclar_fiyat[kod] = 0.0
            sonuclar_degisim[kod] = 0.0

    # En az bir fonun fiyatı 0'dan büyük geldiyse önbelleğe kaydet
    if any(v > 0 for v in sonuclar_fiyat.values()):
        CACHE[cache_anahtari] = (simdi, sonuclar_fiyat, sonuclar_degisim)
            
    return sonuclar_fiyat, sonuclar_degisim

@app.route('/')
def home():
    return "Karargah V5.2 (Optimize PyTefas + Cache) Çevrimiçi!"

@app.route('/toplu_fiyat')
def get_toplu_fiyat():
    kodlar_str = request.args.get('kodlar', '').upper()
    if not kodlar_str: return jsonify({})
    kod_listesi = [k.strip() for k in kodlar_str.split(',') if k.strip()]
    fiyatlar, _ = get_pytefas_data(kod_listesi)
    return jsonify(fiyatlar)

@app.route('/toplu_degisim')
def get_toplu_degisim():
    kodlar_str = request.args.get('kodlar', '').upper()
    if not kodlar_str: return jsonify({})
    kod_listesi = [k.strip() for k in kodlar_str.split(',') if k.strip()]
    _, degisimler = get_pytefas_data(kod_listesi)
    return jsonify(degisimler)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host='0.0.0.0', port=port)
