import pandas as pd
import pytest
import app as bridge


@pytest.fixture(autouse=True)
def reset_state(monkeypatch):
    bridge.FUND_CACHE.clear()
    bridge.RATE_LIMIT_BUCKETS.clear()
    bridge.ISLEM_LOGLARI.clear()
    monkeypatch.setattr(bridge, "ADMIN_TOKEN", "")
    monkeypatch.setattr(bridge, "RATE_LIMIT_PER_MIN", 60)
    monkeypatch.setattr(bridge, "UNAUTH_RATE_LIMIT_PER_MIN", 20)


def mock_df(rows):
    return pd.DataFrame(rows)


def test_health_minimal(monkeypatch):
    client = bridge.app.test_client()
    res = client.get("/health")
    data = res.get_json()
    assert res.status_code == 200
    assert data["version"] == bridge.APP_VERSION
    assert "ram_mb" not in data
    assert "cache_adet" not in data


def test_normal_fetch_and_cache(monkeypatch):
    calls = {"count": 0}

    def fake_fetch(start, end, kind="YAT"):
        calls["count"] += 1
        if kind == "YAT":
            return mock_df([
                {"fund_code": "AFT", "date": "2026-12-14", "price": 1.00},
                {"fund_code": "AFT", "date": "2026-12-15", "price": 1.05},
            ])
        return pd.DataFrame()

    monkeypatch.setattr(bridge.tefas_crawler, "fetch", fake_fetch)
    client = bridge.app.test_client()

    r1 = client.get("/toplu_fiyat?kodlar=AFT")
    assert r1.status_code == 200
    assert r1.get_json() == {"AFT": 1.05}
    assert calls["count"] == 1

    # İkinci istek cache'ten gelmeli
    r2 = client.get("/toplu_fiyat?kodlar=AFT")
    assert r2.status_code == 200
    assert r2.get_json() == {"AFT": 1.05}
    assert calls["count"] == 1

    # force=1 cache'i atlamalı
    r3 = client.get("/toplu_fiyat?kodlar=AFT&force=1")
    assert r3.status_code == 200
    assert calls["count"] == 2


def test_partial_outage_returns_valid_funds(monkeypatch):
    def fake_fetch(start, end, kind="YAT"):
        if kind == "YAT":
            return mock_df([
                {"fund_code": "AFT", "date": "2026-12-15", "price": 2.50}
            ])
        raise RuntimeError("EMK/BYF geçici kesinti")

    monkeypatch.setattr(bridge.tefas_crawler, "fetch", fake_fetch)
    client = bridge.app.test_client()

    res = client.get("/toplu_fiyat?kodlar=AFT,XYZ")
    assert res.status_code == 200
    body = res.get_json()
    assert body["AFT"] == 2.50
    assert body["XYZ"] == "HATA"


def test_full_outage_returns_503(monkeypatch):
    def fake_fetch(start, end, kind="YAT"):
        raise RuntimeError("TEFAS kapalı")

    monkeypatch.setattr(bridge.tefas_crawler, "fetch", fake_fetch)
    client = bridge.app.test_client()

    res = client.get("/toplu_fiyat?kodlar=AFT")
    assert res.status_code == 503


def test_invalid_code_returns_kod_yok(monkeypatch):
    def fake_fetch(start, end, kind="YAT"):
        return mock_df([
            {"fund_code": "AFT", "date": "2026-12-15", "price": 1.25}
        ])

    monkeypatch.setattr(bridge.tefas_crawler, "fetch", fake_fetch)
    client = bridge.app.test_client()

    res = client.get("/toplu_fiyat?kodlar=OLMAYAN")
    assert res.status_code == 200
    assert res.get_json() == {"OLMAYAN": "KOD YOK"}


def test_auth_header_only_and_utf8(monkeypatch):
    monkeypatch.setattr(bridge, "ADMIN_TOKEN", "Şifre_123!")
    monkeypatch.setitem(bridge.TEFAS_DURUM, "aktif", True)
    client = bridge.app.test_client()

    # Query param reddedilmeli
    r_query = client.get("/api/sistem_durumu?api_key=Şifre_123!")
    assert r_query.status_code == 403

    # URL-encoded header kabul edilmeli
    r_ok = client.get("/api/sistem_durumu", headers={"X-Api-Key": "%C5%9Eifre_123%21"})
    assert r_ok.status_code == 200


def test_rate_limit_blocks_excess_requests(monkeypatch):
    bridge.RATE_LIMIT_BUCKETS.clear()
    monkeypatch.setattr(bridge, "ADMIN_TOKEN", "")
    monkeypatch.setattr(bridge, "UNAUTH_RATE_LIMIT_PER_MIN", 3)
    client = bridge.app.test_client()

    # Proxy arkasında istemci IP'si X-Forwarded-For zincirinin sonuna eklenir
    for _ in range(3):
        res = client.get(
            "/toplu_fiyat",
            headers={"X-Forwarded-For": "5.5.5.5"},
            environ_base={"REMOTE_ADDR": "10.0.0.1"},
        )
        assert res.status_code == 200

    # İstemci başa sahte IP eklese bile sondaki gerçek IP (5.5.5.5) sabit kaldığı için limit aşılmalı
    blocked = client.get(
        "/toplu_fiyat",
        headers={"X-Forwarded-For": "1.2.3.4, 5.5.5.5"},
        environ_base={"REMOTE_ADDR": "10.0.0.1"},
    )
    assert blocked.status_code == 429
