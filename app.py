import os
import gc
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
    
    # Son 15 dakikada çekildiyse TEFAS'a gitme, önbellekten dön
    if cache_anahtari in CACHE:
        kayit_zamani, fiyatlar, degisimler = CACHE[cache_anahtari]
        if simdi - kayit_zamani < CACHE_SURESI:
            return fiyatlar, degisimler

    bugun = datetime.now()
    # RAM tasarrufu için son 5 günü ve sadece gerekli 3 sütunu çekiyoruz
    baslangic = (bugun - timedelta(days=5)).strftime("%Y-%m-%d")
    bitis = bugun.strftime("%Y-%m-%d")
    
    sonuclar_fiyat = {kod: 0.0 for kod in kodlar}
    sonuclar_degisim = {kod: 0.0 for kod in kodlar}
    
    try:
        df = tefas_crawler.fetch(
            start=baslangic, 
            end=bitis, 
            columns=["date", "fund_code", "price"], 
            kind="YAT"
        )
        
        if df is not None and not df.empty:
            # Sadece bizim istediğimiz fonları filtreleyip ana büyük tabloyu RAM'den siliyoruz
            df_filtre = df[df['fund_code'].isin(kodlar)].sort_values(by='date', ascending=True)
            del df
            gc.collect()
            
            for kod in kodlar:
                fon_df = df_filtre[df_filtre['fund_code'] == kod]
                if not fon_df.empty:
                    son_fiyat = float(fon_df.iloc[-1]['price'])
                    sonuclar_fiyat[kod] = son_fiyat
                    
                    if len(fon_df) >= 2:
                        onceki_fiyat = float(fon_df.iloc[-2]['price'])
                        sonuclar_degisim[kod] = (son_fiyat - onceki_fiyat) / onceki_fiyat if onceki_fiyat > 0 else 0.0
            
            del df_filtre
            gc.collect()
            
    except Exception as e:
        print(f"pytefas Hatası: {str(e)}")
        gc.collect()

    # En az bir fonun fiyatı 0'dan büyük geldiyse önbelleğe al
    if any(v > 0 for v in sonuclar_fiyat.values()):
        CACHE[cache_anahtari] = (simdi, sonuclar_fiyat, sonuclar_degisim)
            
    return sonuclar_fiyat, sonuclar_degisim

@app.route('/')
def home():
    return "Karargah V5.3 (Hafif PyTefas + GC + Cache) Çevrimiçi!"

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
