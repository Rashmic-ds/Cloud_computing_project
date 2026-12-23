from __future__ import annotations

import asyncio
import csv
import io
import json
import os
import random
import sqlite3
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .database import clamp, compute_status, db_session, init_db, load_settings
from .models import ResourceCreate, ResourceUpdate, SettingsPayload, SimulateSpikeRequest, TimeRange
from .monitor_engine import run_monitoring_tick


RANGE_DELTA_MAP = {
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
}


def _range_cutoff(range_key: TimeRange) -> str:
    return (datetime.now(timezone.utc) - RANGE_DELTA_MAP[range_key]).isoformat()


def _bucket_label(ts_iso: str, range_key: TimeRange) -> str:
    dt = datetime.fromisoformat(ts_iso)
    if range_key == "1h":
        return dt.strftime("%H:%M")
    if range_key == "24h":
        return dt.strftime("%H:%M")
    if range_key == "7d":
        return dt.strftime("%b %d %H:00")
    return dt.strftime("%b %d")


def _downsample(points: List[Dict[str, Any]], max_points: int = 36) -> List[Dict[str, Any]]:
    if len(points) <= max_points:
        return points
    step = len(points) / max_points
    sampled = [points[int(i * step)] for i in range(max_points - 1)]
    sampled.append(points[-1])
    return sampled


def _query_aggregated_timeseries(
    conn: sqlite3.Connection,
    range_key: TimeRange,
    resource_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    cutoff = _range_cutoff(range_key)
    # Group timestamps cleanly by bucket depending on range
    if range_key == "1h":
        bucket_expr = "substr(timestamp, 1, 16)"  # YYYY-MM-DDTHH:MM
    elif range_key == "24h":
        bucket_expr = "substr(timestamp, 1, 13) || ':' || printf('%02d', (CAST(substr(timestamp, 15, 2) AS INTEGER) / 30) * 30)"
    elif range_key == "7d":
        bucket_expr = "substr(timestamp, 1, 13) || ':00'"
    else:
        bucket_expr = "substr(timestamp, 1, 10)"  # YYYY-MM-DD

    params: List[Any] = [cutoff]
    res_filter = ""
    if resource_id and resource_id != "all":
        res_filter = "AND resource_id = ?"
        params.append(resource_id)

    sql = f"""
        SELECT
            MIN(timestamp) AS ts,
            {bucket_expr} AS bucket,
            ROUND(AVG(cpu_usage), 2) AS cpu,
            ROUND(MAX(cpu_usage), 2) AS cpu_peak,
            ROUND(AVG(memory_usage), 2) AS memory,
            ROUND(AVG(storage_usage), 2) AS storage,
            ROUND(SUM(network_in_mbps), 1) AS network_in,
            ROUND(SUM(network_out_mbps), 1) AS network_out,
            ROUND(AVG(network_in_mbps), 1) AS network_in_avg,
            ROUND(AVG(network_out_mbps), 1) AS network_out_avg,
            ROUND(AVG(availability_pct), 2) AS availability,
            SUM(is_active) AS active_count
        FROM metric_snapshots
        WHERE timestamp >= ? {res_filter}
        GROUP BY bucket
        ORDER BY ts ASC
    """
    rows = conn.execute(sql, params).fetchall()
    series = []
    for row in rows:
        series.append(
            {
                "timestamp": row["ts"],
                "label": _bucket_label(row["ts"], range_key),
                "cpu": float(row["cpu"]),
                "cpu_peak": float(row["cpu_peak"]),
                "memory": float(row["memory"]),
                "storage": float(row["storage"]),
                "network_in": float(row["network_in"]),
                "network_out": float(row["network_out"]),
                "network_in_avg": float(row["network_in_avg"]),
                "network_out_avg": float(row["network_out_avg"]),
                "availability": float(row["availability"]),
            }
        )
    return _downsample(series, 40)


async def _background_monitor_loop(stop_event: asyncio.Event) -> None:
    while not stop_event.is_set():
        interval = 5
        try:
            with db_session() as conn:
                settings = load_settings(conn)
                interval = max(2, int(settings.get("refresh_interval_sec", 5)))
                run_monitoring_tick(conn)
        except Exception:
            pass

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
        except asyncio.TimeoutError:
            continue


_bg_task = None
_stop_event = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _bg_task, _stop_event
    init_db()
    if os.environ.get("VERCEL"):
        yield
        return
    _stop_event = asyncio.Event()
    _bg_task = asyncio.create_task(_background_monitor_loop(_stop_event))
    try:
        yield
    finally:
        _stop_event.set()
        _bg_task.cancel()
        try:
            await asyncio.wait_for(_bg_task, timeout=2.0)
        except (asyncio.CancelledError, asyncio.TimeoutError):
            pass


app = FastAPI(
    title="StratosCloud Resource Monitoring API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> Dict[str, Any]:
    with db_session() as conn:
        count = conn.execute("SELECT COUNT(*) FROM resources").fetchone()[0]
    return {"status": "ok", "resources": count, "timestamp": datetime.now(timezone.utc).isoformat()}


@app.get("/api/overview")
def get_overview(range: TimeRange = Query(default="24h")) -> Dict[str, Any]:
    with db_session() as conn:
        settings = load_settings(conn)
        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY id").fetchall()]
        total_resources = len(resources)
        active_resources = [r for r in resources if r["availability_state"] == "Active"]
        active_count = len(active_resources)

        avg_cpu = round(sum(r["cpu_usage"] for r in active_resources) / active_count, 1) if active_count else 0.0
        avg_mem = round(sum(r["memory_usage"] for r in active_resources) / active_count, 1) if active_count else 0.0

        total_stor_cap = sum(r["storage_total_gb"] for r in resources)
        used_stor_gb = sum(r["storage_total_gb"] * (r["storage_usage"] / 100.0) for r in resources)
        stor_pct = round((used_stor_gb / total_stor_cap) * 100.0, 1) if total_stor_cap else 0.0

        net_in_total = round(sum(r["network_in_mbps"] for r in active_resources), 1)
        net_out_total = round(sum(r["network_out_mbps"] for r in active_resources), 1)
        total_bw_cap = sum(r["bandwidth_capacity_mbps"] for r in resources) or 1.0
        net_util_pct = round(min(100.0, ((net_in_total + net_out_total) / total_bw_cap) * 100.0), 1)

        system_avail = round(
            sum(r["uptime_pct"] for r in resources) / total_resources, 2
        ) if total_resources else 100.0

        critical_alerts_count = conn.execute(
            "SELECT COUNT(*) FROM alerts WHERE severity = 'Critical' AND acknowledged = 0"
        ).fetchone()[0]
        warning_alerts_count = conn.execute(
            "SELECT COUNT(*) FROM alerts WHERE severity = 'Warning' AND acknowledged = 0"
        ).fetchone()[0]

        series = _query_aggregated_timeseries(conn, range)
        prev_point = series[-2] if len(series) >= 2 else (series[-1] if series else None)

        prev_cpu = float(prev_point["cpu"]) if prev_point else avg_cpu
        prev_mem = float(prev_point["memory"]) if prev_point else avg_mem
        prev_stor = float(prev_point["storage"]) if prev_point else stor_pct
        prev_net_in = float(prev_point["network_in"]) if prev_point else net_in_total
        prev_net_out = float(prev_point["network_out"]) if prev_point else net_out_total
        prev_avail = float(prev_point["availability"]) if prev_point else system_avail

        health_counts = {
            "Healthy": sum(1 for r in resources if r["status"] == "Healthy"),
            "Warning": sum(1 for r in resources if r["status"] == "Warning"),
            "Critical": sum(1 for r in resources if r["status"] in ("Critical", "Offline")),
        }

        recent_alerts = [
            dict(a)
            for a in conn.execute(
                "SELECT * FROM alerts ORDER BY created_at DESC, id DESC LIMIT 6"
            ).fetchall()
        ]

        kpis = [
            {
                "key": "total_resources",
                "label": "Total Cloud Resources",
                "value": total_resources,
                "display_value": str(total_resources),
                "unit": "nodes",
                "percentage": round((active_count / total_resources) * 100.0, 1) if total_resources else 0.0,
                "previous_value": total_resources,
                "delta": 0.0,
                "delta_label": f"{len(set(r['region'] for r in resources))} regions",
                "status": "Healthy",
            },
            {
                "key": "cpu_utilization",
                "label": "CPU Utilization",
                "value": avg_cpu,
                "display_value": f"{avg_cpu}%",
                "unit": "%",
                "percentage": avg_cpu,
                "previous_value": prev_cpu,
                "delta": round(avg_cpu - prev_cpu, 1),
                "delta_label": f"vs prev {prev_cpu:.1f}%",
                "status": "Critical" if avg_cpu >= settings["cpu_threshold"] else ("Warning" if avg_cpu >= settings["cpu_threshold"] - 10 else "Healthy"),
            },
            {
                "key": "memory_utilization",
                "label": "Memory Utilization",
                "value": avg_mem,
                "display_value": f"{avg_mem}%",
                "unit": "%",
                "percentage": avg_mem,
                "previous_value": prev_mem,
                "delta": round(avg_mem - prev_mem, 1),
                "delta_label": f"vs prev {prev_mem:.1f}%",
                "status": "Critical" if avg_mem >= settings["memory_threshold"] else ("Warning" if avg_mem >= settings["memory_threshold"] - 10 else "Healthy"),
            },
            {
                "key": "storage_usage",
                "label": "Storage Usage",
                "value": stor_pct,
                "display_value": f"{stor_pct}%",
                "unit": "%",
                "percentage": stor_pct,
                "previous_value": prev_stor,
                "delta": round(stor_pct - prev_stor, 1),
                "delta_label": f"{round(used_stor_gb / 1024, 2)} / {round(total_stor_cap / 1024, 2)} TB",
                "status": "Critical" if stor_pct >= settings["storage_threshold"] else ("Warning" if stor_pct >= settings["storage_threshold"] - 10 else "Healthy"),
            },
            {
                "key": "network_traffic",
                "label": "Network Traffic",
                "value": round(net_in_total + net_out_total, 1),
                "display_value": f"{net_in_total / 1000:.2f} / {net_out_total / 1000:.2f} Gbps",
                "in_mbps": net_in_total,
                "out_mbps": net_out_total,
                "unit": "Mbps",
                "percentage": net_util_pct,
                "previous_value": round(prev_net_in + prev_net_out, 1),
                "delta": round((net_in_total + net_out_total) - (prev_net_in + prev_net_out), 1),
                "delta_label": f"In {net_in_total:.0f} | Out {net_out_total:.0f} Mbps",
                "status": "Critical" if max(net_in_total, net_out_total) >= settings["network_threshold_mbps"] * 6 else "Healthy",
            },
            {
                "key": "system_availability",
                "label": "System Availability",
                "value": system_avail,
                "display_value": f"{system_avail}%",
                "unit": "%",
                "percentage": system_avail,
                "previous_value": prev_avail,
                "delta": round(system_avail - prev_avail, 2),
                "delta_label": "SLA target 99.9%",
                "status": "Healthy" if system_avail >= 99.0 else ("Warning" if system_avail >= 95.0 else "Critical"),
            },
            {
                "key": "active_instances",
                "label": "Active Instances",
                "value": active_count,
                "display_value": f"{active_count} / {total_resources}",
                "unit": "online",
                "percentage": round((active_count / total_resources) * 100.0, 1) if total_resources else 0.0,
                "previous_value": total_resources,
                "delta": active_count - total_resources,
                "delta_label": f"{total_resources - active_count} offline",
                "status": "Healthy" if active_count == total_resources else ("Warning" if active_count >= total_resources - 1 else "Critical"),
            },
            {
                "key": "critical_alerts",
                "label": "Critical Alerts",
                "value": critical_alerts_count,
                "display_value": str(critical_alerts_count),
                "unit": "active",
                "percentage": min(100.0, critical_alerts_count * 15.0),
                "previous_value": warning_alerts_count,
                "delta": critical_alerts_count,
                "delta_label": f"+{warning_alerts_count} warnings",
                "status": "Critical" if critical_alerts_count > 0 else ("Warning" if warning_alerts_count > 0 else "Healthy"),
            },
        ]

        return {
            "range": range,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "kpis": kpis,
            "timeseries": series,
            "health_distribution": [
                {"name": "Healthy", "value": health_counts["Healthy"], "color": "#10B981"},
                {"name": "Warning", "value": health_counts["Warning"], "color": "#F59E0B"},
                {"name": "Critical", "value": health_counts["Critical"], "color": "#EF4444"},
            ],
            "resources": resources,
            "recent_alerts": recent_alerts,
            "settings": settings,
        }


@app.get("/api/metrics/cpu")
def get_cpu_metrics(
    range: TimeRange = Query(default="24h"),
    resource_id: str = Query(default="all"),
) -> Dict[str, Any]:
    with db_session() as conn:
        settings = load_settings(conn)
        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY cpu_usage DESC").fetchall()]
        active = [r for r in resources if r["availability_state"] == "Active"]
        selected = next((r for r in resources if r["id"] == resource_id), None)

        series = _query_aggregated_timeseries(conn, range, resource_id)

        # Latest core loads from snapshot
        target_res_id = selected["id"] if selected else (resources[0]["id"] if resources else None)
        cores_data: List[Dict[str, Any]] = []
        if target_res_id:
            snap = conn.execute(
                "SELECT core_loads_json FROM metric_snapshots WHERE resource_id = ? ORDER BY timestamp DESC, id DESC LIMIT 1",
                (target_res_id,),
            ).fetchone()
            if snap:
                core_loads = json.loads(snap["core_loads_json"])
                cores_data = [{"core": f"Core {i + 1}", "usage": round(val, 1)} for i, val in enumerate(core_loads)]

        cpu_vals = [p["cpu"] for p in series] if series else [0.0]
        peak_cpu = round(max([p["cpu_peak"] for p in series], default=0.0), 1)
        avg_cpu = round(sum(cpu_vals) / len(cpu_vals), 1)
        current_cpu = round(
            selected["cpu_usage"]
            if selected
            else (sum(r["cpu_usage"] for r in active) / len(active) if active else 0.0),
            1,
        )
        total_cores = selected["cpu_cores"] if selected else sum(r["cpu_cores"] for r in resources)

        return {
            "range": range,
            "resource_id": resource_id,
            "threshold": settings["cpu_threshold"],
            "summary": {
                "current_cpu": current_cpu,
                "average_cpu": avg_cpu,
                "peak_cpu": peak_cpu,
                "total_cores": total_cores,
            },
            "timeseries": series,
            "core_utilization": cores_data,
            "per_resource": [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "resource_type": r["resource_type"],
                    "region": r["region"],
                    "cpu_cores": r["cpu_cores"],
                    "cpu_usage": r["cpu_usage"],
                    "status": r["status"],
                }
                for r in resources
            ],
        }


@app.get("/api/metrics/memory")
def get_memory_metrics(
    range: TimeRange = Query(default="24h"),
    resource_id: str = Query(default="all"),
) -> Dict[str, Any]:
    with db_session() as conn:
        settings = load_settings(conn)
        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY memory_usage DESC").fetchall()]
        selected = next((r for r in resources if r["id"] == resource_id), None)
        target_list = [selected] if selected else resources

        total_gb = round(sum(r["memory_total_gb"] for r in target_list), 1)
        used_gb = round(
            sum(
                r["memory_total_gb"] * (r["memory_usage"] / 100.0)
                if r["availability_state"] == "Active"
                else 0.0
                for r in target_list
            ),
            1,
        )
        available_gb = round(max(0.0, total_gb - used_gb), 1)
        util_pct = round((used_gb / total_gb) * 100.0, 1) if total_gb else 0.0

        series = _query_aggregated_timeseries(conn, range, resource_id)

        return {
            "range": range,
            "resource_id": resource_id,
            "threshold": settings["memory_threshold"],
            "summary": {
                "total_memory_gb": total_gb,
                "used_memory_gb": used_gb,
                "available_memory_gb": available_gb,
                "utilization_pct": util_pct,
            },
            "timeseries": series,
            "per_resource": [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "resource_type": r["resource_type"],
                    "total_gb": r["memory_total_gb"],
                    "used_gb": round(r["memory_total_gb"] * (r["memory_usage"] / 100.0), 1),
                    "available_gb": round(r["memory_total_gb"] * (1.0 - r["memory_usage"] / 100.0), 1),
                    "memory_usage": r["memory_usage"],
                    "status": r["status"],
                }
                for r in resources
            ],
        }


@app.get("/api/metrics/storage")
def get_storage_metrics(
    range: TimeRange = Query(default="24h"),
    resource_id: str = Query(default="all"),
) -> Dict[str, Any]:
    with db_session() as conn:
        settings = load_settings(conn)
        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY storage_usage DESC").fetchall()]
        selected = next((r for r in resources if r["id"] == resource_id), None)
        target_list = [selected] if selected else resources

        total_gb = round(sum(r["storage_total_gb"] for r in target_list), 1)
        used_gb = round(sum(r["storage_total_gb"] * (r["storage_usage"] / 100.0) for r in target_list), 1)
        free_gb = round(max(0.0, total_gb - used_gb), 1)
        util_pct = round((used_gb / total_gb) * 100.0, 1) if total_gb else 0.0

        series = _query_aggregated_timeseries(conn, range, resource_id)

        # Distribution by resource type
        by_type: Dict[str, float] = {}
        for r in resources:
            used = r["storage_total_gb"] * (r["storage_usage"] / 100.0)
            by_type[r["resource_type"]] = round(by_type.get(r["resource_type"], 0.0) + used, 1)

        colors = ["#06B6D4", "#8B5CF6", "#3B82F6", "#10B981", "#F59E0B"]
        distribution = [
            {"name": rtype, "used_gb": val, "color": colors[i % len(colors)]}
            for i, (rtype, val) in enumerate(by_type.items())
        ]

        return {
            "range": range,
            "resource_id": resource_id,
            "threshold": settings["storage_threshold"],
            "summary": {
                "total_storage_gb": total_gb,
                "used_storage_gb": used_gb,
                "free_storage_gb": free_gb,
                "utilization_pct": util_pct,
            },
            "timeseries": series,
            "distribution": distribution,
            "used_vs_free": [
                {"name": "Used Storage", "value": used_gb, "color": "#8B5CF6"},
                {"name": "Free Storage", "value": free_gb, "color": "#06B6D4"},
            ],
            "per_resource": [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "resource_type": r["resource_type"],
                    "total_gb": r["storage_total_gb"],
                    "used_gb": round(r["storage_total_gb"] * (r["storage_usage"] / 100.0), 1),
                    "free_gb": round(r["storage_total_gb"] * (1.0 - r["storage_usage"] / 100.0), 1),
                    "storage_usage": r["storage_usage"],
                    "status": r["status"],
                }
                for r in resources
            ],
        }


@app.get("/api/metrics/network")
def get_network_metrics(
    range: TimeRange = Query(default="24h"),
    resource_id: str = Query(default="all"),
) -> Dict[str, Any]:
    with db_session() as conn:
        settings = load_settings(conn)
        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY (network_in_mbps + network_out_mbps) DESC").fetchall()]
        selected = next((r for r in resources if r["id"] == resource_id), None)
        target_list = [selected] if selected else [r for r in resources if r["availability_state"] == "Active"]

        total_in = round(sum(r["network_in_mbps"] for r in target_list), 1)
        total_out = round(sum(r["network_out_mbps"] for r in target_list), 1)
        total_cap = sum(r["bandwidth_capacity_mbps"] for r in ( [selected] if selected else resources )) or 1.0
        bw_util_pct = round(min(100.0, ((total_in + total_out) / total_cap) * 100.0), 1)

        series = _query_aggregated_timeseries(conn, range, resource_id)

        return {
            "range": range,
            "resource_id": resource_id,
            "threshold_mbps": settings["network_threshold_mbps"],
            "summary": {
                "incoming_mbps": total_in,
                "outgoing_mbps": total_out,
                "total_throughput_mbps": round(total_in + total_out, 1),
                "bandwidth_capacity_mbps": round(total_cap, 1),
                "bandwidth_utilization_pct": bw_util_pct,
            },
            "timeseries": series,
            "per_resource": [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "resource_type": r["resource_type"],
                    "region": r["region"],
                    "network_in_mbps": r["network_in_mbps"],
                    "network_out_mbps": r["network_out_mbps"],
                    "bandwidth_capacity_mbps": r["bandwidth_capacity_mbps"],
                    "utilization_pct": round(
                        min(100.0, ((r["network_in_mbps"] + r["network_out_mbps"]) / r["bandwidth_capacity_mbps"]) * 100.0),
                        1,
                    ),
                    "status": r["status"],
                }
                for r in resources
            ],
        }


@app.get("/api/metrics/availability")
def get_availability_metrics(
    range: TimeRange = Query(default="24h"),
    resource_id: str = Query(default="all"),
) -> Dict[str, Any]:
    with db_session() as conn:
        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY uptime_pct ASC").fetchall()]
        selected = next((r for r in resources if r["id"] == resource_id), None)
        target_list = [selected] if selected else resources

        total = len(target_list)
        active = sum(1 for r in target_list if r["availability_state"] == "Active")
        inactive = total - active
        avail_pct = round(sum(r["uptime_pct"] for r in target_list) / total, 2) if total else 100.0

        hours_window = {"1h": 1.0, "24h": 24.0, "7d": 168.0, "30d": 720.0}[range]
        uptime_hours = round(hours_window * (avail_pct / 100.0), 2)
        downtime_minutes = round(max(0.0, (hours_window - uptime_hours) * 60.0), 1)

        series = _query_aggregated_timeseries(conn, range, resource_id)

        health_dist = [
            {"name": "Healthy", "value": sum(1 for r in resources if r["status"] == "Healthy"), "color": "#10B981"},
            {"name": "Warning", "value": sum(1 for r in resources if r["status"] == "Warning"), "color": "#F59E0B"},
            {"name": "Critical", "value": sum(1 for r in resources if r["status"] in ("Critical", "Offline")), "color": "#EF4444"},
        ]

        return {
            "range": range,
            "resource_id": resource_id,
            "summary": {
                "overall_availability_pct": avail_pct,
                "uptime_hours": uptime_hours,
                "downtime_minutes": downtime_minutes,
                "active_instances": active,
                "inactive_instances": inactive,
                "total_instances": total,
            },
            "timeseries": series,
            "health_distribution": health_dist,
            "per_resource": [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "resource_type": r["resource_type"],
                    "region": r["region"],
                    "availability_state": r["availability_state"],
                    "uptime_pct": r["uptime_pct"],
                    "status": r["status"],
                    "last_monitored": r["last_monitored"],
                }
                for r in resources
            ],
        }


@app.get("/api/analytics")
def get_analytics(range: TimeRange = Query(default="24h")) -> Dict[str, Any]:
    with db_session() as conn:
        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY id").fetchall()]
        series = _query_aggregated_timeseries(conn, range)

        total_stor = sum(r["storage_total_gb"] for r in resources)
        used_stor = round(sum(r["storage_total_gb"] * (r["storage_usage"] / 100.0) for r in resources), 1)
        free_stor = round(max(0.0, total_stor - used_stor), 1)

        health_counts = {
            "Healthy": sum(1 for r in resources if r["status"] == "Healthy"),
            "Warning": sum(1 for r in resources if r["status"] == "Warning"),
            "Critical": sum(1 for r in resources if r["status"] in ("Critical", "Offline")),
        }

        alert_counts = conn.execute(
            """
            SELECT severity, COUNT(*) as cnt
            FROM alerts
            GROUP BY severity
            """
        ).fetchall()
        alert_summary = {row["severity"]: row["cnt"] for row in alert_counts}

        return {
            "range": range,
            "timeseries": series,
            "storage_doughnut": [
                {"name": "Used Storage (GB)", "value": used_stor, "color": "#8B5CF6"},
                {"name": "Free Storage (GB)", "value": free_stor, "color": "#06B6D4"},
            ],
            "health_distribution": [
                {"name": "Healthy", "value": health_counts["Healthy"], "color": "#10B981"},
                {"name": "Warning", "value": health_counts["Warning"], "color": "#F59E0B"},
                {"name": "Critical", "value": health_counts["Critical"], "color": "#EF4444"},
            ],
            "alert_breakdown": alert_summary,
            "resource_count": len(resources),
        }


@app.get("/api/reports/export")
def export_csv_report(range: TimeRange = Query(default="24h")) -> Response:
    with db_session() as conn:
        cutoff = _range_cutoff(range)
        rows = conn.execute(
            """
            SELECT
                r.id AS resource_id,
                r.name AS resource_name,
                r.resource_type,
                r.region,
                r.status,
                r.availability_state,
                s.timestamp,
                s.cpu_usage,
                s.memory_usage,
                s.storage_usage,
                s.network_in_mbps,
                s.network_out_mbps,
                s.availability_pct
            FROM metric_snapshots s
            JOIN resources r ON r.id = s.resource_id
            WHERE s.timestamp >= ?
            ORDER BY s.timestamp DESC, r.id ASC
            LIMIT 2000
            """,
            (cutoff,),
        ).fetchall()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "Resource ID",
            "Resource Name",
            "Resource Type",
            "Region",
            "Health Status",
            "Availability State",
            "Timestamp (UTC)",
            "CPU Usage (%)",
            "Memory Usage (%)",
            "Storage Usage (%)",
            "Network In (Mbps)",
            "Network Out (Mbps)",
            "Availability (%)",
        ]
    )
    for row in rows:
        writer.writerow(
            [
                row["resource_id"],
                row["resource_name"],
                row["resource_type"],
                row["region"],
                row["status"],
                row["availability_state"],
                row["timestamp"],
                row["cpu_usage"],
                row["memory_usage"],
                row["storage_usage"],
                row["network_in_mbps"],
                row["network_out_mbps"],
                row["availability_pct"],
            ]
        )

    filename = f"cloud-monitoring-report-{range}.csv"
    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/resources")
def list_resources(
    search: str = Query(default=""),
    resource_type: str = Query(default="all"),
    status: str = Query(default="all"),
    sort_by: str = Query(default="id"),
    sort_dir: str = Query(default="asc"),
) -> Dict[str, Any]:
    allowed_sort = {
        "id": "id",
        "name": "name",
        "resource_type": "resource_type",
        "cpu_usage": "cpu_usage",
        "memory_usage": "memory_usage",
        "storage_usage": "storage_usage",
        "status": "status",
        "last_monitored": "last_monitored",
        "uptime_pct": "uptime_pct",
    }
    col = allowed_sort.get(sort_by, "id")
    direction = "DESC" if sort_dir.lower() == "desc" else "ASC"

    clauses: List[str] = []
    params: List[Any] = []
    if search.strip():
        clauses.append("(LOWER(id) LIKE ? OR LOWER(name) LIKE ? OR LOWER(region) LIKE ? OR LOWER(resource_type) LIKE ?)")
        term = f"%{search.strip().lower()}%"
        params.extend([term, term, term, term])
    if resource_type != "all":
        clauses.append("resource_type = ?")
        params.append(resource_type)
    if status != "all":
        if status == "Inactive":
            clauses.append("availability_state = 'Inactive'")
        else:
            clauses.append("status = ?")
            params.append(status)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM resources {where} ORDER BY {col} {direction}", params
        ).fetchall()
    return {"resources": [dict(r) for r in rows], "total": len(rows)}


@app.post("/api/resources", status_code=201)
def create_resource(payload: ResourceCreate) -> Dict[str, Any]:
    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    prefix_map = {
        "Web Server": "web",
        "Application Server": "app",
        "Database Server": "db",
        "Storage Instance": "stor",
        "Virtual Machine": "vm",
    }
    prefix = prefix_map.get(payload.resource_type, "res")
    suffix = random.randint(10, 99)

    with db_session() as conn:
        res_id = f"res-{prefix}-{suffix}"
        while conn.execute("SELECT 1 FROM resources WHERE id = ?", (res_id,)).fetchone():
            res_id = f"res-{prefix}-{random.randint(100, 999)}"

        settings = load_settings(conn)
        cpu = round(random.uniform(22.0, 52.0), 1)
        mem = round(random.uniform(30.0, 62.0), 1)
        stor = round(random.uniform(18.0, 48.0), 1)
        net_in = round(random.uniform(110.0, 320.0), 1)
        net_out = round(random.uniform(100.0, 290.0), 1)
        status = compute_status(cpu, mem, stor, net_in, net_out, "Active", settings)
        ip_addr = f"10.24.{random.randint(7, 250)}.{random.randint(10, 240)}"

        conn.execute(
            """
            INSERT INTO resources (
                id, name, resource_type, region, ip_address,
                cpu_cores, memory_total_gb, storage_total_gb, bandwidth_capacity_mbps,
                status, availability_state, cpu_usage, memory_usage, storage_usage,
                network_in_mbps, network_out_mbps, uptime_pct, last_monitored, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?, 100.0, ?, ?)
            """,
            (
                res_id,
                payload.name.strip(),
                payload.resource_type,
                payload.region.strip(),
                ip_addr,
                payload.cpu_cores,
                payload.memory_total_gb,
                payload.storage_total_gb,
                payload.bandwidth_capacity_mbps,
                status,
                cpu,
                mem,
                stor,
                net_in,
                net_out,
                now_iso,
                now_iso,
            ),
        )
        cores = [clamp(cpu + random.uniform(-6.0, 6.0), 5.0, 95.0) for _ in range(payload.cpu_cores)]
        conn.execute(
            """
            INSERT INTO metric_snapshots (
                resource_id, timestamp, cpu_usage, memory_usage, storage_usage,
                network_in_mbps, network_out_mbps, availability_pct, is_active, core_loads_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 100.0, 1, ?)
            """,
            (res_id, now_iso, cpu, mem, stor, net_in, net_out, json.dumps(cores)),
        )
        created = conn.execute("SELECT * FROM resources WHERE id = ?", (res_id,)).fetchone()
    return {"resource": dict(created)}


@app.patch("/api/resources/{resource_id}")
def update_resource(resource_id: str, payload: ResourceUpdate) -> Dict[str, Any]:
    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    with db_session() as conn:
        res = conn.execute("SELECT * FROM resources WHERE id = ?", (resource_id,)).fetchone()
        if not res:
            raise HTTPException(status_code=404, detail="Resource not found")

        settings = load_settings(conn)
        name = payload.name.strip() if payload.name else res["name"]
        avail = payload.availability_state or res["availability_state"]
        cpu = payload.cpu_usage if payload.cpu_usage is not None else res["cpu_usage"]
        mem = payload.memory_usage if payload.memory_usage is not None else res["memory_usage"]
        stor = payload.storage_usage if payload.storage_usage is not None else res["storage_usage"]
        net_in = 0.0 if avail != "Active" else res["network_in_mbps"]
        net_out = 0.0 if avail != "Active" else res["network_out_mbps"]

        if avail != "Active":
            cpu = 0.0
            mem = 0.0
        elif res["availability_state"] != "Active" and avail == "Active":
            cpu = 34.0
            mem = 42.0
            net_in = 220.0
            net_out = 210.0

        status = compute_status(cpu, mem, stor, net_in, net_out, avail, settings)

        conn.execute(
            """
            UPDATE resources
            SET name = ?, availability_state = ?, cpu_usage = ?, memory_usage = ?,
                storage_usage = ?, network_in_mbps = ?, network_out_mbps = ?,
                status = ?, last_monitored = ?
            WHERE id = ?
            """,
            (name, avail, cpu, mem, stor, net_in, net_out, status, now_iso, resource_id),
        )
        updated = conn.execute("SELECT * FROM resources WHERE id = ?", (resource_id,)).fetchone()
    return {"resource": dict(updated)}


@app.delete("/api/resources/{resource_id}")
def delete_resource(resource_id: str) -> Dict[str, Any]:
    with db_session() as conn:
        res = conn.execute("SELECT id FROM resources WHERE id = ?", (resource_id,)).fetchone()
        if not res:
            raise HTTPException(status_code=404, detail="Resource not found")
        conn.execute("DELETE FROM resources WHERE id = ?", (resource_id,))
    return {"deleted": True, "id": resource_id}


@app.get("/api/alerts")
def list_alerts(
    severity: str = Query(default="all"),
    acknowledged: str = Query(default="all"),
    search: str = Query(default=""),
) -> Dict[str, Any]:
    clauses: List[str] = []
    params: List[Any] = []
    if severity != "all":
        clauses.append("severity = ?")
        params.append(severity)
    if acknowledged == "unread":
        clauses.append("acknowledged = 0")
    elif acknowledged == "acknowledged":
        clauses.append("acknowledged = 1")
    if search.strip():
        clauses.append("(LOWER(resource_name) LIKE ? OR LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(metric_type) LIKE ?)")
        term = f"%{search.strip().lower()}%"
        params.extend([term, term, term, term])

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM alerts {where} ORDER BY created_at DESC, id DESC LIMIT 150",
            params,
        ).fetchall()
        counts_rows = conn.execute(
            "SELECT severity, COUNT(*) as cnt FROM alerts WHERE acknowledged = 0 GROUP BY severity"
        ).fetchall()
        active_counts = {"Critical": 0, "Warning": 0, "Healthy": 0}
        for cr in counts_rows:
            active_counts[cr["severity"]] = cr["cnt"]

    return {
        "alerts": [dict(r) for r in rows],
        "active_counts": active_counts,
        "total": len(rows),
    }


@app.post("/api/alerts/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: int) -> Dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT id FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Alert not found")
        conn.execute("UPDATE alerts SET acknowledged = 1 WHERE id = ?", (alert_id,))
    return {"acknowledged": True, "id": alert_id}


@app.post("/api/alerts/acknowledge-all")
def acknowledge_all_alerts() -> Dict[str, Any]:
    with db_session() as conn:
        conn.execute("UPDATE alerts SET acknowledged = 1 WHERE acknowledged = 0")
    return {"acknowledged_all": True}


@app.get("/api/settings")
def get_settings() -> Dict[str, Any]:
    with db_session() as conn:
        return {"settings": load_settings(conn)}


@app.put("/api/settings")
def update_settings(payload: SettingsPayload) -> Dict[str, Any]:
    data = payload.model_dump()
    with db_session() as conn:
        for k, v in data.items():
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                (k, json.dumps(v)),
            )
        # Re-evaluate existing resources against updated thresholds
        resources = conn.execute("SELECT * FROM resources").fetchall()
        for r in resources:
            new_status = compute_status(
                r["cpu_usage"],
                r["memory_usage"],
                r["storage_usage"],
                r["network_in_mbps"],
                r["network_out_mbps"],
                r["availability_state"],
                data,
            )
            conn.execute("UPDATE resources SET status = ? WHERE id = ?", (new_status, r["id"]))
    return {"settings": data}


@app.post("/api/simulate/tick")
def trigger_simulation_tick(payload: Optional[SimulateSpikeRequest] = None) -> Dict[str, Any]:
    with db_session() as conn:
        result = run_monitoring_tick(conn, spike=payload)
    return result
