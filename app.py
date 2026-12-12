import os
import gc
import time
from flask import Flask, request, jsonify
from datetime import datetime, timedelta
from pytefas import Crawler, TefasRateLimitError, TefasAPIError

app = Flask(__name__)
# Timeout'u 20 sn, kendi iç retry sayısını 2 yaptık ki sunucu kilitlenmesin
tefas_crawler = Crawler(timeout=20, max_retry=2)

# Dahili RAM Önbelleği (15 dakika = 900 saniye geçerli)
CACHE = {}
CACHE_SURESI = 900

def get_pytefas_data(kodlar):
    simdi = time.time()
    cache_anahtari = ",".join(sorted(kodlar))
    
    # Son 15 dakikada çekildiyse TEFAS'a gitme, önbellekten 0.001 sn'de dön
    if cache_anahtari in CACHE:
        kayit_zamani, fiyatlar, degisimler = CACHE[cache_anahtari]
        if simdi - kayit_zamani < CACHE_SURESI:
            return fiyatlar, degisimler

    bugun = datetime.now()
    baslangic = (bugun - timedelta(days=5)).strftime("%Y-%m-%d")
    bitis = bugun.strftime("%Y-%m-%d")
    
    sonuclar_fiyat = {kod: 0.0 for kod in kodlar}
    sonuclar_degisim = {kod: 0.0 for kod in kodlar}
    
    for kod in kodlar:
        try:
            # Dokümandaki doğru parametre: fund_code=kod (RAM dostu, sadece o fonu çeker)
            df = tefas_crawler.fetch(
                start=baslangic, 
                end=bitis, 
                kind="YAT", 
                columns="info", 
                fund_code=kod
            )
            
            if df is not None and not df.empty:
                df = df.sort_values(by='date', ascending=True)
                son_fiyat = float(df.iloc[-1]['price'])
                sonuclar_fiyat[kod] = son_fiyat
                
                if len(df) >= 2:
                    onceki_fiyat = float(df.iloc[-2]['price'])
                    sonuclar_degisim[kod] = (son_fiyat - onceki_fiyat) / onceki_fiyat if onceki_fiyat > 0 else 0.0
                
                del df
                gc.collect()
                
            # TEFAS dakikada 6 istek sınırına (10 sn/istek) takılmamak için kısa bekleme
            time.sleep(1.5)
            
        except TefasRateLimitError:
            print(f"TEFAS Rate Limit aşıldı ({kod}), bekleniyor...")
            time.sleep(5)
        except TefasAPIError as e:
            print(f"TEFAS API Hatası ({kod}): {str(e)}")
        except Exception as e:
            print(f"Genel Hata ({kod}): {str(e)}")

    # En az bir fonun fiyatı 0'dan büyük geldiyse önbelleğe al
    if any(v > 0 for v in sonuclar_fiyat.values()):
        CACHE[cache_anahtari] = (simdi, sonuclar_fiyat, sonuclar_degisim)
            
    return sonuclar_fiyat, sonuclar_degisim

@app.route('/')
def home():
    return "Karargah V5.4 (fund_code + RateLimit Korumalı) Çevrimiçi!"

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
