from __future__ import annotations

import json
import random
import sqlite3
from abc import ABC, abstractmethod
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from .database import clamp, compute_status, load_settings
from .models import SimulateSpikeRequest


class CloudMetricsProvider(ABC):
    """Abstract adapter interface for cloud infrastructure metrics providers.

    Future integrations (AWS CloudWatch, Azure Monitor, GCP Cloud Monitoring)
    implement this interface without changing the storage, alerting, or API layers.
    """

    provider_name: str = "abstract"

    @abstractmethod
    def collect_metrics(self, resource: sqlite3.Row) -> Dict[str, Any]:
        """Collect current utilization and availability metrics for a single resource."""
        raise NotImplementedError


class SimulatedCloudProvider(CloudMetricsProvider):
    """Realistic stochastic simulation provider with mean-reverting telemetry."""

    provider_name = "simulated"

    def __init__(self) -> None:
        self._rng = random.Random()
        self._targets = {
            "Web Server": (42.0, 55.0, 45.0, 310.0, 390.0),
            "Application Server": (66.0, 72.0, 58.0, 460.0, 480.0),
            "Database Server": (55.0, 75.0, 71.0, 370.0, 460.0),
            "Storage Instance": (22.0, 38.0, 77.0, 450.0, 380.0),
            "Virtual Machine": (45.0, 54.0, 46.0, 240.0, 260.0),
        }

    def collect_metrics(self, resource: sqlite3.Row) -> Dict[str, Any]:
        if resource["availability_state"] != "Active":
            cores = [0.0 for _ in range(int(resource["cpu_cores"]))]
            return {
                "cpu_usage": 0.0,
                "memory_usage": 0.0,
                "storage_usage": round(float(resource["storage_usage"]), 2),
                "network_in_mbps": 0.0,
                "network_out_mbps": 0.0,
                "availability_pct": 0.0,
                "is_active": 0,
                "core_loads": cores,
            }

        target_cpu, target_mem, target_stor, target_in, target_out = self._targets.get(
            resource["resource_type"], (50.0, 60.0, 55.0, 300.0, 300.0)
        )

        cur_cpu = float(resource["cpu_usage"])
        cur_mem = float(resource["memory_usage"])
        cur_stor = float(resource["storage_usage"])
        cur_in = float(resource["network_in_mbps"])
        cur_out = float(resource["network_out_mbps"])

        # Mean-reverting random walk with occasional bursts
        burst = self._rng.uniform(8.0, 18.0) if self._rng.random() < 0.06 else 0.0
        new_cpu = clamp(cur_cpu + (target_cpu - cur_cpu) * 0.14 + self._rng.uniform(-4.5, 4.5) + burst, 4.0, 98.5)
        new_mem = clamp(cur_mem + (target_mem - cur_mem) * 0.10 + self._rng.uniform(-2.2, 2.4), 10.0, 97.5)
        new_stor = clamp(cur_stor + self._rng.uniform(-0.08, 0.14), 5.0, 98.8)

        max_bw = float(resource["bandwidth_capacity_mbps"])
        new_in = round(max(15.0, min(max_bw * 0.95, cur_in + (target_in - cur_in) * 0.15 + self._rng.uniform(-55.0, 60.0))), 1)
        new_out = round(max(15.0, min(max_bw * 0.95, cur_out + (target_out - cur_out) * 0.15 + self._rng.uniform(-50.0, 55.0))), 1)

        core_count = int(resource["cpu_cores"])
        cores = [clamp(new_cpu + self._rng.uniform(-10.0, 10.0), 1.5, 99.5) for _ in range(core_count)]

        return {
            "cpu_usage": new_cpu,
            "memory_usage": new_mem,
            "storage_usage": new_stor,
            "network_in_mbps": new_in,
            "network_out_mbps": new_out,
            "availability_pct": round(self._rng.uniform(99.85, 100.0), 2),
            "is_active": 1,
            "core_loads": cores,
        }


class ExternalCloudAdapterPlaceholder(SimulatedCloudProvider):
    """Adapter bridge when external cloud provider mode is selected without live credentials."""

    def __init__(self, provider_mode: str) -> None:
        super().__init__()
        self.provider_name = provider_mode


def get_provider(provider_mode: str) -> CloudMetricsProvider:
    if provider_mode == "simulated":
        return SimulatedCloudProvider()
    return ExternalCloudAdapterPlaceholder(provider_mode)


def _insert_alert_if_needed(
    conn: sqlite3.Connection,
    resource_id: str,
    resource_name: str,
    metric_type: str,
    severity: str,
    title: str,
    description: str,
    current_value: float,
    threshold_value: float,
    now_iso: str,
    cooldown_minutes: int = 3,
) -> None:
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=cooldown_minutes)).isoformat()
    recent = conn.execute(
        """
        SELECT id FROM alerts
        WHERE resource_id = ? AND metric_type = ? AND severity = ? AND acknowledged = 0 AND created_at >= ?
        LIMIT 1
        """,
        (resource_id, metric_type, severity, cutoff),
    ).fetchone()
    if recent is not None:
        return

    conn.execute(
        """
        INSERT INTO alerts (
            resource_id, resource_name, metric_type, severity, title,
            description, current_value, threshold_value, acknowledged, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        """,
        (
            resource_id,
            resource_name,
            metric_type,
            severity,
            title,
            description,
            round(current_value, 2),
            round(threshold_value, 2),
            now_iso,
        ),
    )


def evaluate_resource_alerts(
    conn: sqlite3.Connection,
    resource_id: str,
    resource_name: str,
    prev_status: str,
    new_status: str,
    avail_state: str,
    cpu: float,
    mem: float,
    stor: float,
    net_in: float,
    net_out: float,
    settings: Dict[str, Any],
    now_iso: str,
) -> None:
    if not settings.get("auto_alerts_enabled", True):
        return

    cpu_t = float(settings["cpu_threshold"])
    mem_t = float(settings["memory_threshold"])
    stor_t = float(settings["storage_threshold"])
    net_t = float(settings["network_threshold_mbps"])

    if avail_state != "Active":
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Availability",
            "Critical",
            "Cloud Resource Unavailable",
            f"{resource_name} is unreachable / inactive and failing health checks.",
            0.0,
            100.0,
            now_iso,
        )
        return

    if cpu > cpu_t:
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "CPU",
            "Critical",
            "High CPU Utilization Exceeded",
            f"CPU usage reached {cpu:.1f}%, exceeding threshold ({cpu_t:.1f}%).",
            cpu,
            cpu_t,
            now_iso,
        )
    elif cpu >= cpu_t - 10.0:
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "CPU",
            "Warning",
            "Elevated CPU Load Warning",
            f"CPU usage at {cpu:.1f}% is approaching threshold ({cpu_t:.1f}%).",
            cpu,
            cpu_t,
            now_iso,
        )

    if mem > mem_t:
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Memory",
            "Critical",
            "Memory Usage Threshold Exceeded",
            f"Memory consumption reached {mem:.1f}%, exceeding threshold ({mem_t:.1f}%).",
            mem,
            mem_t,
            now_iso,
        )
    elif mem >= mem_t - 10.0:
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Memory",
            "Warning",
            "Memory Utilization Approaching Limit",
            f"Memory consumption at {mem:.1f}% is nearing threshold ({mem_t:.1f}%).",
            mem,
            mem_t,
            now_iso,
        )

    if stor > stor_t:
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Storage",
            "Critical",
            "Storage Capacity Critical",
            f"Storage usage reached {stor:.1f}%, exceeding threshold ({stor_t:.1f}%).",
            stor,
            stor_t,
            now_iso,
        )
    elif stor >= stor_t - 10.0:
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Storage",
            "Warning",
            "Storage Capacity Warning",
            f"Storage usage at {stor:.1f}% is nearing threshold ({stor_t:.1f}%).",
            stor,
            stor_t,
            now_iso,
        )

    peak_net = max(net_in, net_out)
    if peak_net > net_t:
        direction = "Incoming" if net_in >= net_out else "Outgoing"
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Network",
            "Critical",
            f"{direction} Network Traffic Spike",
            f"{direction} traffic reached {peak_net:.1f} Mbps, exceeding {net_t:.1f} Mbps limit.",
            peak_net,
            net_t,
            now_iso,
        )
    elif peak_net >= net_t * 0.85:
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Network",
            "Warning",
            "High Network Bandwidth Utilization",
            f"Network throughput reached {peak_net:.1f} Mbps (threshold: {net_t:.1f} Mbps).",
            peak_net,
            net_t,
            now_iso,
        )

    if prev_status in ("Critical", "Warning") and new_status == "Healthy":
        _insert_alert_if_needed(
            conn,
            resource_id,
            resource_name,
            "Availability",
            "Healthy",
            "Resource Recovered to Healthy State",
            f"{resource_name} stabilized within all configured thresholds.",
            100.0,
            100.0,
            now_iso,
            cooldown_minutes=1,
        )


def run_monitoring_tick(
    conn: sqlite3.Connection,
    spike: Optional[SimulateSpikeRequest] = None,
) -> Dict[str, Any]:
    settings = load_settings(conn)
    provider = get_provider(str(settings.get("provider_mode", "simulated")))
    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()

    resources = conn.execute("SELECT * FROM resources ORDER BY id").fetchall()
    updated_count = 0

    for res in resources:
        avail_state = str(res["availability_state"])
        metrics = provider.collect_metrics(res)

        apply_spike = spike is not None and (spike.resource_id is None or spike.resource_id == res["id"])
        if apply_spike and spike is not None:
            if spike.target_metric == "outage":
                avail_state = "Inactive"
                metrics.update(
                    {
                        "cpu_usage": 0.0,
                        "memory_usage": 0.0,
                        "network_in_mbps": 0.0,
                        "network_out_mbps": 0.0,
                        "availability_pct": 0.0,
                        "is_active": 0,
                        "core_loads": [0.0 for _ in range(int(res["cpu_cores"]))],
                    }
                )
            elif spike.target_metric == "recover":
                avail_state = "Active"
                metrics["cpu_usage"] = 38.0
                metrics["memory_usage"] = 48.0
                metrics["storage_usage"] = min(float(metrics["storage_usage"]), 65.0)
                metrics["network_in_mbps"] = 240.0
                metrics["network_out_mbps"] = 260.0
                metrics["availability_pct"] = 100.0
                metrics["is_active"] = 1
                metrics["core_loads"] = [38.0 for _ in range(int(res["cpu_cores"]))]
            elif spike.target_metric == "cpu":
                avail_state = "Active"
                metrics["cpu_usage"] = round(random.uniform(86.0, 96.5), 2)
                metrics["is_active"] = 1
                metrics["availability_pct"] = 99.9
                metrics["core_loads"] = [
                    clamp(metrics["cpu_usage"] + random.uniform(-6.0, 5.0), 50.0, 99.5)
                    for _ in range(int(res["cpu_cores"]))
                ]
            elif spike.target_metric == "memory":
                avail_state = "Active"
                metrics["memory_usage"] = round(random.uniform(88.0, 96.0), 2)
                metrics["is_active"] = 1
                metrics["availability_pct"] = 99.9
            elif spike.target_metric == "storage":
                avail_state = "Active"
                metrics["storage_usage"] = round(random.uniform(91.5, 97.5), 2)
                metrics["is_active"] = 1
                metrics["availability_pct"] = 99.9
            elif spike.target_metric == "network":
                avail_state = "Active"
                thresh = float(settings["network_threshold_mbps"])
                metrics["network_in_mbps"] = round(thresh + random.uniform(120.0, 320.0), 1)
                metrics["network_out_mbps"] = round(thresh + random.uniform(80.0, 260.0), 1)
                metrics["is_active"] = 1
                metrics["availability_pct"] = 99.9

        new_status = compute_status(
            metrics["cpu_usage"],
            metrics["memory_usage"],
            metrics["storage_usage"],
            metrics["network_in_mbps"],
            metrics["network_out_mbps"],
            avail_state,
            settings,
        )

        # Exponential moving average for uptime percentage
        prev_uptime = float(res["uptime_pct"])
        sample_avail = 100.0 if avail_state == "Active" else 0.0
        new_uptime = round(prev_uptime * 0.96 + sample_avail * 0.04, 2)

        conn.execute(
            """
            UPDATE resources
            SET status = ?, availability_state = ?, cpu_usage = ?, memory_usage = ?,
                storage_usage = ?, network_in_mbps = ?, network_out_mbps = ?,
                uptime_pct = ?, last_monitored = ?
            WHERE id = ?
            """,
            (
                new_status,
                avail_state,
                metrics["cpu_usage"],
                metrics["memory_usage"],
                metrics["storage_usage"],
                metrics["network_in_mbps"],
                metrics["network_out_mbps"],
                new_uptime,
                now_iso,
                res["id"],
            ),
        )

        conn.execute(
            """
            INSERT INTO metric_snapshots (
                resource_id, timestamp, cpu_usage, memory_usage, storage_usage,
                network_in_mbps, network_out_mbps, availability_pct, is_active, core_loads_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                res["id"],
                now_iso,
                metrics["cpu_usage"],
                metrics["memory_usage"],
                metrics["storage_usage"],
                metrics["network_in_mbps"],
                metrics["network_out_mbps"],
                metrics["availability_pct"],
                metrics["is_active"],
                json.dumps(metrics["core_loads"]),
            ),
        )

        evaluate_resource_alerts(
            conn=conn,
            resource_id=res["id"],
            resource_name=res["name"],
            prev_status=str(res["status"]),
            new_status=new_status,
            avail_state=avail_state,
            cpu=metrics["cpu_usage"],
            mem=metrics["memory_usage"],
            stor=metrics["storage_usage"],
            net_in=metrics["network_in_mbps"],
            net_out=metrics["network_out_mbps"],
            settings=settings,
            now_iso=now_iso,
        )
        updated_count += 1

    # Keep snapshot table lean (retain up to 35 days)
    prune_cutoff = (datetime.now(timezone.utc) - timedelta(days=35)).isoformat()
    conn.execute("DELETE FROM metric_snapshots WHERE timestamp < ?", (prune_cutoff,))

    return {"timestamp": now_iso, "updated_resources": updated_count, "provider": provider.provider_name}
