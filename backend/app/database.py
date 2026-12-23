from __future__ import annotations

import json
import math
import os
import random
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Generator, List

_default_db = (
    "/tmp/cloud_monitor.db"
    if os.environ.get("VERCEL")
    else str(Path(__file__).resolve().parent.parent / "cloud_monitor.db")
)
DB_PATH = Path(os.environ.get("CLOUD_MONITOR_DB_PATH", _default_db))

DEFAULT_SETTINGS: Dict[str, Any] = {
    "cpu_threshold": 80.0,
    "memory_threshold": 85.0,
    "storage_threshold": 90.0,
    "network_threshold_mbps": 750.0,
    "refresh_interval_sec": 5,
    "provider_mode": "simulated",
    "auto_alerts_enabled": True,
}

SEED_RESOURCES = [
    {
        "id": "res-web-01",
        "name": "prod-web-gateway-01",
        "resource_type": "Web Server",
        "region": "us-east-1",
        "ip_address": "10.24.1.10",
        "cpu_cores": 8,
        "memory_total_gb": 32.0,
        "storage_total_gb": 250.0,
        "bandwidth_capacity_mbps": 2500.0,
        "base_cpu": 46.0,
        "base_mem": 58.0,
        "base_stor": 48.0,
        "base_net_in": 320.0,
        "base_net_out": 410.0,
    },
    {
        "id": "res-web-02",
        "name": "prod-web-edge-02",
        "resource_type": "Web Server",
        "region": "eu-west-1",
        "ip_address": "10.24.2.14",
        "cpu_cores": 8,
        "memory_total_gb": 32.0,
        "storage_total_gb": 250.0,
        "bandwidth_capacity_mbps": 2500.0,
        "base_cpu": 39.0,
        "base_mem": 52.0,
        "base_stor": 42.0,
        "base_net_in": 280.0,
        "base_net_out": 360.0,
    },
    {
        "id": "res-app-01",
        "name": "core-api-engine-01",
        "resource_type": "Application Server",
        "region": "us-east-1",
        "ip_address": "10.24.3.21",
        "cpu_cores": 16,
        "memory_total_gb": 64.0,
        "storage_total_gb": 500.0,
        "bandwidth_capacity_mbps": 5000.0,
        "base_cpu": 68.0,
        "base_mem": 72.0,
        "base_stor": 55.0,
        "base_net_in": 490.0,
        "base_net_out": 520.0,
    },
    {
        "id": "res-app-02",
        "name": "ml-inference-worker-02",
        "resource_type": "Application Server",
        "region": "us-west-2",
        "ip_address": "10.24.3.48",
        "cpu_cores": 32,
        "memory_total_gb": 128.0,
        "storage_total_gb": 1000.0,
        "bandwidth_capacity_mbps": 10000.0,
        "base_cpu": 82.0,
        "base_mem": 79.0,
        "base_stor": 61.0,
        "base_net_in": 610.0,
        "base_net_out": 440.0,
    },
    {
        "id": "res-db-01",
        "name": "primary-postgres-cluster",
        "resource_type": "Database Server",
        "region": "us-east-1",
        "ip_address": "10.24.4.11",
        "cpu_cores": 16,
        "memory_total_gb": 128.0,
        "storage_total_gb": 2000.0,
        "bandwidth_capacity_mbps": 10000.0,
        "base_cpu": 62.0,
        "base_mem": 86.0,
        "base_stor": 74.0,
        "base_net_in": 430.0,
        "base_net_out": 680.0,
    },
    {
        "id": "res-db-02",
        "name": "analytics-replica-db",
        "resource_type": "Database Server",
        "region": "ap-south-1",
        "ip_address": "10.24.4.19",
        "cpu_cores": 16,
        "memory_total_gb": 64.0,
        "storage_total_gb": 2000.0,
        "bandwidth_capacity_mbps": 5000.0,
        "base_cpu": 48.0,
        "base_mem": 66.0,
        "base_stor": 69.0,
        "base_net_in": 310.0,
        "base_net_out": 270.0,
    },
    {
        "id": "res-stor-01",
        "name": "object-vault-s3-node",
        "resource_type": "Storage Instance",
        "region": "us-east-1",
        "ip_address": "10.24.5.30",
        "cpu_cores": 4,
        "memory_total_gb": 16.0,
        "storage_total_gb": 5000.0,
        "bandwidth_capacity_mbps": 10000.0,
        "base_cpu": 24.0,
        "base_mem": 41.0,
        "base_stor": 91.5,
        "base_net_in": 780.0,
        "base_net_out": 640.0,
    },
    {
        "id": "res-stor-02",
        "name": "backup-archive-san-02",
        "resource_type": "Storage Instance",
        "region": "eu-central-1",
        "ip_address": "10.24.5.35",
        "cpu_cores": 4,
        "memory_total_gb": 16.0,
        "storage_total_gb": 4000.0,
        "bandwidth_capacity_mbps": 5000.0,
        "base_cpu": 18.0,
        "base_mem": 34.0,
        "base_stor": 63.0,
        "base_net_in": 210.0,
        "base_net_out": 150.0,
    },
    {
        "id": "res-vm-01",
        "name": "k8s-worker-pool-alpha",
        "resource_type": "Virtual Machine",
        "region": "us-west-2",
        "ip_address": "10.24.6.101",
        "cpu_cores": 16,
        "memory_total_gb": 64.0,
        "storage_total_gb": 750.0,
        "bandwidth_capacity_mbps": 5000.0,
        "base_cpu": 57.0,
        "base_mem": 64.0,
        "base_stor": 52.0,
        "base_net_in": 350.0,
        "base_net_out": 390.0,
    },
    {
        "id": "res-vm-02",
        "name": "staging-sandbox-vm-02",
        "resource_type": "Virtual Machine",
        "region": "ap-south-1",
        "ip_address": "10.24.6.112",
        "cpu_cores": 8,
        "memory_total_gb": 32.0,
        "storage_total_gb": 500.0,
        "bandwidth_capacity_mbps": 2500.0,
        "base_cpu": 31.0,
        "base_mem": 44.0,
        "base_stor": 38.0,
        "base_net_in": 120.0,
        "base_net_out": 110.0,
    },
]


def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session() -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def clamp(val: float, low: float = 0.0, high: float = 100.0) -> float:
    return round(max(low, min(high, val)), 2)


def compute_status(
    cpu: float,
    mem: float,
    stor: float,
    net_in: float,
    net_out: float,
    avail_state: str,
    settings: Dict[str, Any],
) -> str:
    if avail_state != "Active":
        return "Critical"
    cpu_t = float(settings["cpu_threshold"])
    mem_t = float(settings["memory_threshold"])
    stor_t = float(settings["storage_threshold"])
    net_t = float(settings["network_threshold_mbps"])
    max_net = max(net_in, net_out)

    if cpu >= cpu_t or mem >= mem_t or stor >= stor_t or max_net >= net_t:
        return "Critical"
    if (
        cpu >= cpu_t - 10.0
        or mem >= mem_t - 10.0
        or stor >= stor_t - 10.0
        or max_net >= net_t * 0.85
    ):
        return "Warning"
    return "Healthy"


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS resources (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                resource_type TEXT NOT NULL,
                region TEXT NOT NULL,
                ip_address TEXT NOT NULL,
                cpu_cores INTEGER NOT NULL,
                memory_total_gb REAL NOT NULL,
                storage_total_gb REAL NOT NULL,
                bandwidth_capacity_mbps REAL NOT NULL,
                status TEXT NOT NULL,
                availability_state TEXT NOT NULL,
                cpu_usage REAL NOT NULL,
                memory_usage REAL NOT NULL,
                storage_usage REAL NOT NULL,
                network_in_mbps REAL NOT NULL,
                network_out_mbps REAL NOT NULL,
                uptime_pct REAL NOT NULL,
                last_monitored TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS metric_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                resource_id TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                cpu_usage REAL NOT NULL,
                memory_usage REAL NOT NULL,
                storage_usage REAL NOT NULL,
                network_in_mbps REAL NOT NULL,
                network_out_mbps REAL NOT NULL,
                availability_pct REAL NOT NULL,
                is_active INTEGER NOT NULL,
                core_loads_json TEXT NOT NULL,
                FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_snapshots_ts_res
                ON metric_snapshots(timestamp, resource_id);
            CREATE INDEX IF NOT EXISTS idx_snapshots_res_ts
                ON metric_snapshots(resource_id, timestamp);

            CREATE TABLE IF NOT EXISTS alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                resource_id TEXT NOT NULL,
                resource_name TEXT NOT NULL,
                metric_type TEXT NOT NULL,
                severity TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                current_value REAL NOT NULL,
                threshold_value REAL NOT NULL,
                acknowledged INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_alerts_created
                ON alerts(created_at DESC);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )

        # Ensure default settings exist
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (k, json.dumps(v)),
            )

        existing = conn.execute("SELECT COUNT(*) FROM resources").fetchone()[0]
        if existing == 0:
            _seed_initial_data(conn)


def _seed_initial_data(conn: sqlite3.Connection) -> None:
    now = datetime.now(timezone.utc).replace(microsecond=0)
    rng = random.Random(42)

    # Build timeline points covering 30d, 7d, 24h, and 1h smoothly
    offsets_minutes: List[int] = []
    # 30d..7d: every 360 min (6h)
    for m in range(30 * 24 * 60, 7 * 24 * 60, -360):
        offsets_minutes.append(m)
    # 7d..1d: every 120 min (2h)
    for m in range(7 * 24 * 60, 24 * 60, -120):
        offsets_minutes.append(m)
    # 24h..1h: every 30 min
    for m in range(24 * 60, 60, -30):
        offsets_minutes.append(m)
    # 1h..now: every 2 min
    for m in range(60, -1, -2):
        offsets_minutes.append(m)

    snapshots_batch = []

    for idx, spec in enumerate(SEED_RESOURCES):
        last_cpu = spec["base_cpu"]
        last_mem = spec["base_mem"]
        last_stor = spec["base_stor"]
        last_in = spec["base_net_in"]
        last_out = spec["base_net_out"]
        last_cores: List[float] = []
        last_ts = now.isoformat()

        for step_idx, mins_ago in enumerate(offsets_minutes):
            ts = (now - timedelta(minutes=mins_ago)).isoformat()
            wave = math.sin((step_idx + idx * 3) * 0.25) * 6.5
            diurnal = math.cos((mins_ago / 60.0) * (math.pi / 12.0) + idx) * 5.0

            cpu = clamp(spec["base_cpu"] + wave + diurnal + rng.uniform(-4.5, 4.5), 5.0, 98.5)
            mem = clamp(spec["base_mem"] + wave * 0.5 + diurnal * 0.4 + rng.uniform(-2.5, 2.5), 10.0, 97.0)
            # Storage slowly drifts upward over 30 days
            stor_drift = (1.0 - (mins_ago / (30.0 * 24.0 * 60.0))) * 2.5
            stor = clamp(spec["base_stor"] - 1.5 + stor_drift + rng.uniform(-0.3, 0.3), 5.0, 98.0)

            net_in = round(max(20.0, spec["base_net_in"] + wave * 18.0 + diurnal * 15.0 + rng.uniform(-45, 45)), 1)
            net_out = round(max(20.0, spec["base_net_out"] + wave * 15.0 + diurnal * 14.0 + rng.uniform(-40, 40)), 1)

            # Simulate brief historical dip on staging-sandbox-vm-02 or primary cluster for realistic availability trend
            is_active = 1
            avail_pct = 100.0
            if spec["id"] == "res-vm-02" and mins_ago in (180, 150, 120):
                is_active = 0
                avail_pct = 0.0
            elif spec["id"] == "res-web-02" and mins_ago == 2880:
                is_active = 1
                avail_pct = 98.4
            else:
                avail_pct = round(rng.uniform(99.85, 100.0), 2)

            cores = [
                clamp(cpu + rng.uniform(-11.0, 11.0), 2.0, 99.5)
                for _ in range(spec["cpu_cores"])
            ]

            snapshots_batch.append(
                (
                    spec["id"],
                    ts,
                    cpu,
                    mem,
                    stor,
                    net_in,
                    net_out,
                    avail_pct,
                    is_active,
                    json.dumps(cores),
                )
            )

            last_cpu, last_mem, last_stor = cpu, mem, stor
            last_in, last_out = net_in, net_out
            last_cores = cores
            last_ts = ts

        # Keep latest state aligned with base profile so initial alerts look meaningful
        last_cpu = clamp(spec["base_cpu"] + rng.uniform(-1.5, 1.5), 5.0, 98.5)
        last_mem = clamp(spec["base_mem"] + rng.uniform(-1.0, 1.0), 10.0, 97.0)
        last_stor = clamp(spec["base_stor"], 5.0, 98.0)
        last_in = round(spec["base_net_in"] + rng.uniform(-15, 15), 1)
        last_out = round(spec["base_net_out"] + rng.uniform(-15, 15), 1)
        avail_state = "Active"
        uptime_pct = 99.98 if spec["id"] != "res-vm-02" else 98.74
        status = compute_status(
            last_cpu, last_mem, last_stor, last_in, last_out, avail_state, DEFAULT_SETTINGS
        )

        conn.execute(
            """
            INSERT INTO resources (
                id, name, resource_type, region, ip_address,
                cpu_cores, memory_total_gb, storage_total_gb, bandwidth_capacity_mbps,
                status, availability_state, cpu_usage, memory_usage, storage_usage,
                network_in_mbps, network_out_mbps, uptime_pct, last_monitored, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                spec["id"],
                spec["name"],
                spec["resource_type"],
                spec["region"],
                spec["ip_address"],
                spec["cpu_cores"],
                spec["memory_total_gb"],
                spec["storage_total_gb"],
                spec["bandwidth_capacity_mbps"],
                status,
                avail_state,
                last_cpu,
                last_mem,
                last_stor,
                last_in,
                last_out,
                uptime_pct,
                last_ts,
                (now - timedelta(days=45)).isoformat(),
            ),
        )

    conn.executemany(
        """
        INSERT INTO metric_snapshots (
            resource_id, timestamp, cpu_usage, memory_usage, storage_usage,
            network_in_mbps, network_out_mbps, availability_pct, is_active, core_loads_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        snapshots_batch,
    )

    # Seed realistic initial alerts matching current resource states
    seed_alerts = [
        (
            "res-app-02",
            "ml-inference-worker-02",
            "CPU",
            "Critical",
            "High CPU Utilization Detected",
            "CPU load reached 82.4%, exceeding the configured 80.0% threshold on ml-inference-worker-02.",
            82.4,
            80.0,
            0,
            (now - timedelta(minutes=4)).isoformat(),
        ),
        (
            "res-db-01",
            "primary-postgres-cluster",
            "Memory",
            "Critical",
            "Memory Pressure Threshold Exceeded",
            "Memory consumption climbed to 86.2%, exceeding the 85.0% critical limit.",
            86.2,
            85.0,
            0,
            (now - timedelta(minutes=7)).isoformat(),
        ),
        (
            "res-stor-01",
            "object-vault-s3-node",
            "Storage",
            "Critical",
            "Storage Volume Approaching Capacity",
            "Disk utilization reached 91.5% on object-vault-s3-node (threshold: 90.0%).",
            91.5,
            90.0,
            0,
            (now - timedelta(minutes=12)).isoformat(),
        ),
        (
            "res-stor-01",
            "object-vault-s3-node",
            "Network",
            "Critical",
            "Incoming Network Traffic Spike",
            "Ingress bandwidth reached 780.0 Mbps, exceeding the 750.0 Mbps threshold.",
            780.0,
            750.0,
            0,
            (now - timedelta(minutes=15)).isoformat(),
        ),
        (
            "res-app-01",
            "core-api-engine-01",
            "Memory",
            "Warning",
            "Elevated Memory Allocation",
            "Memory usage at 76.1% is approaching the 85.0% threshold.",
            76.1,
            85.0,
            0,
            (now - timedelta(minutes=24)).isoformat(),
        ),
        (
            "res-web-01",
            "prod-web-gateway-01",
            "Availability",
            "Healthy",
            "Edge Gateway Health Verified",
            "All health checks passed with 99.98% availability across us-east-1.",
            99.98,
            99.0,
            1,
            (now - timedelta(minutes=40)).isoformat(),
        ),
    ]
    conn.executemany(
        """
        INSERT INTO alerts (
            resource_id, resource_name, metric_type, severity, title,
            description, current_value, threshold_value, acknowledged, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        seed_alerts,
    )


def load_settings(conn: sqlite3.Connection) -> Dict[str, Any]:
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    result = dict(DEFAULT_SETTINGS)
    for row in rows:
        try:
            result[row["key"]] = json.loads(row["value"])
        except Exception:
            result[row["key"]] = row["value"]
    return result
