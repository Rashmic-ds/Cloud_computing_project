from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_cloud_monitor.db"
    monkeypatch.setenv("CLOUD_MONITOR_DB_PATH", str(db_file))

    # Reload database and main module to pick up test DB path
    import importlib
    import app.database as db_mod
    import app.monitor_engine as eng_mod
    import app.main as main_mod

    importlib.reload(db_mod)
    importlib.reload(eng_mod)
    importlib.reload(main_mod)

    with TestClient(main_mod.app) as test_client:
        yield test_client


def test_health_and_overview_kpis(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
    assert res.json()["resources"] == 10

    for rng in ("1h", "24h", "7d", "30d"):
        ov = client.get(f"/api/overview?range={rng}")
        assert ov.status_code == 200
        data = ov.json()
        assert len(data["kpis"]) == 8
        assert len(data["timeseries"]) > 0
        assert len(data["health_distribution"]) == 3


def test_monitoring_modules_endpoints(client: TestClient):
    for ep in (
        "/api/metrics/cpu?range=24h",
        "/api/metrics/memory?range=24h",
        "/api/metrics/storage?range=7d",
        "/api/metrics/network?range=1h",
        "/api/metrics/availability?range=30d",
        "/api/analytics?range=24h",
    ):
        res = client.get(ep)
        assert res.status_code == 200
        assert "timeseries" in res.json()


def test_resource_crud_and_alert_generation(client: TestClient):
    create_res = client.post(
        "/api/resources",
        json={
            "name": "test-compute-node",
            "resource_type": "Virtual Machine",
            "region": "us-east-1",
            "cpu_cores": 8,
            "memory_total_gb": 32,
            "storage_total_gb": 500,
            "bandwidth_capacity_mbps": 2500,
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()["resource"]
    res_id = created["id"]

    # Trigger CPU spike on the created resource -> should create Critical CPU alert
    tick_res = client.post(
        "/api/simulate/tick",
        json={"resource_id": res_id, "target_metric": "cpu"},
    )
    assert tick_res.status_code == 200

    alerts_res = client.get("/api/alerts?severity=Critical")
    assert alerts_res.status_code == 200
    alerts = alerts_res.json()["alerts"]
    assert any(a["resource_id"] == res_id and a["metric_type"] == "CPU" for a in alerts)

    # Toggle offline via PATCH
    patch_res = client.patch(f"/api/resources/{res_id}", json={"availability_state": "Inactive"})
    assert patch_res.status_code == 200
    assert patch_res.json()["resource"]["availability_state"] == "Inactive"

    # Delete resource
    del_res = client.delete(f"/api/resources/{res_id}")
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True


def test_csv_export_and_settings(client: TestClient):
    csv_res = client.get("/api/reports/export?range=24h")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert "Resource ID,Resource Name" in csv_res.text

    put_res = client.put(
        "/api/settings",
        json={
            "cpu_threshold": 75.0,
            "memory_threshold": 82.0,
            "storage_threshold": 88.0,
            "network_threshold_mbps": 700.0,
            "refresh_interval_sec": 5,
            "provider_mode": "simulated",
            "auto_alerts_enabled": True,
        },
    )
    assert put_res.status_code == 200
    assert put_res.json()["settings"]["cpu_threshold"] == 75.0
