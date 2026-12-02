"""End-to-end verification tests for MySQL data integrity, ML tables, and Flask REST API."""

import json
import unittest
from backend.app import create_app
from backend.db import db_cursor


class TestCloudDashboardE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

    def test_01_etl_manifest_and_mysql_counts(self):
        with open("processed/etl_manifest.json", "r", encoding="utf-8") as f:
            manifest = json.load(f)
        self.assertTrue(manifest["verified_exact_match"])
        self.assertEqual(manifest["csv_files_count"], 2750)
        self.assertEqual(manifest["vm_count"], 1750)
        self.assertEqual(manifest["raw_rows_read"], 23718528)
        self.assertEqual(manifest["mysql_raw_rows_loaded"], 23718528)

        with db_cursor() as (cur, _conn):
            cur.execute("SELECT COUNT(*) AS cnt FROM virtual_machines")
            self.assertEqual(cur.fetchone()["cnt"], 1750)
            cur.execute("SELECT COUNT(*) AS cnt FROM storage_volumes")
            self.assertGreaterEqual(cur.fetchone()["cnt"], 1)

    def test_02_health_and_overview(self):
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["dataset_window"]["vm_count"], 1750)

        r2 = self.client.get("/api/overview?pool=ALL&granularity=daily")
        self.assertEqual(r2.status_code, 200)
        ov = r2.get_json()
        self.assertEqual(ov["kpis"]["total_vms"], 1750)
        self.assertGreater(len(ov["timeseries"]), 20)
        self.assertGreater(ov["kpis"]["storage_total_gb"], 0)

    def test_03_resource_pages(self):
        for ep in ["/api/metrics/cpu", "/api/metrics/memory", "/api/metrics/storage", "/api/metrics/network"]:
            res = self.client.get(ep)
            self.assertEqual(res.status_code, 200, f"Failed {ep}")
            data = res.get_json()
            self.assertIn("summary", data)

    def test_04_vms_search_filter_and_detail(self):
        res = self.client.get("/api/vms?search=fs-0001&page=1&limit=10")
        self.assertEqual(res.status_code, 200)
        items = res.get_json()["items"]
        self.assertGreaterEqual(len(items), 1)
        self.assertEqual(items[0]["vm_code"], "fs-0001")

        det = self.client.get("/api/vms/fs-0001?resolution=hourly")
        self.assertEqual(det.status_code, 200)
        self.assertGreater(len(det.get_json()["timeseries"]), 100)

        det_raw = self.client.get("/api/vms/fs-0001?resolution=raw")
        self.assertEqual(det_raw.status_code, 200)
        self.assertGreater(len(det_raw.get_json()["timeseries"]), 100)

    def test_05_intelligence_center_and_vm_forecast(self):
        res = self.client.get("/api/intelligence")
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertGreater(len(body["anomalies"]), 10)
        self.assertGreater(len(body["forecasting"]["model_metrics"]), 0)
        self.assertGreater(len(body["recommendations"]), 10)
        self.assertIsNotNone(body["health"]["latest"])

        vmf = self.client.get("/api/intelligence/vm-forecast/fs-0001")
        self.assertEqual(vmf.status_code, 200)
        self.assertEqual(len(vmf.get_json()["forecast"]), 24)

    def test_06_alerts_reports_settings_and_exports(self):
        alerts = self.client.get("/api/alerts?limit=5")
        self.assertEqual(alerts.status_code, 200)
        items = alerts.get_json()["items"]
        self.assertGreater(len(items), 0)

        rep = self.client.get("/api/reports/analytics?granularity=weekly&compare_vms=fs-0001,rnd-0001")
        self.assertEqual(rep.status_code, 200)
        self.assertEqual(len(rep.get_json()["comparison"]), 2)

        csv_res = self.client.get("/api/reports/export/csv?type=vms")
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn(b"fs-0001", csv_res.data)

        pdf_res = self.client.get("/api/reports/export/pdf")
        self.assertEqual(pdf_res.status_code, 200)
        self.assertTrue(pdf_res.data.startswith(b"%PDF"))

        bad_th = self.client.put(
            "/api/settings/thresholds",
            json={"thresholds": [{"metric_name": "cpu_usage_pct", "warning_threshold": 90, "critical_threshold": 80}]},
        )
        self.assertEqual(bad_th.status_code, 400)


if __name__ == "__main__":
    unittest.main(verbosity=2)
