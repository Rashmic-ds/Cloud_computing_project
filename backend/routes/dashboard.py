"""Core monitoring API routes: overview, CPU, memory, storage, network, and VMs."""

from flask import Blueprint, jsonify, request
from backend.db import db_cursor
from backend.host_collector import persist_host_collection

dashboard_bp = Blueprint("dashboard", __name__, url_prefix="/api")

VALID_POOLS = {"ALL", "fastStorage", "rnd"}


def _parse_pool() -> str:
    pool = request.args.get("pool", "ALL")
    return pool if pool in VALID_POOLS else "ALL"


def _build_date_filter(col_name: str = "bucket_utc") -> tuple[str, list]:
    clauses = []
    params = []
    start = request.args.get("start")
    end = request.args.get("end")
    if start:
        clauses.append(f"{col_name} >= %s")
        params.append(start)
    if end:
        clauses.append(f"{col_name} <= %s")
        params.append(f"{end} 23:59:59" if len(end) == 10 else end)
    return (" AND " + " AND ".join(clauses)) if clauses else "", params


def _granularity_expr(granularity: str, col: str = "bucket_utc") -> str:
    if granularity == "daily":
        return f"DATE_FORMAT({col}, '%%Y-%%m-%%d 00:00:00')"
    if granularity == "weekly":
        return f"DATE_FORMAT(DATE_SUB({col}, INTERVAL WEEKDAY({col}) DAY), '%%Y-%%m-%%d 00:00:00')"
    return f"DATE_FORMAT({col}, '%%Y-%%m-%%d %%H:00:00')"


@dashboard_bp.route("/health", methods=["GET"])
def api_health():
    """Return service, database, and Bitbrains dataset audit status."""
    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM etl_audit_log ORDER BY id DESC LIMIT 1")
        audit = cur.fetchone()
        cur.execute("SELECT MIN(first_ts) AS min_ts, MAX(last_ts) AS max_ts, COUNT(*) AS vm_count FROM virtual_machines")
        vm_meta = cur.fetchone()
    return jsonify(
        {
            "status": "ok",
            "mode": "Historical Trace Monitoring (Bitbrains GWA-T-12) + Live Host Storage (psutil)",
            "dataset_window": {
                "start": vm_meta["min_ts"].isoformat() if vm_meta and vm_meta["min_ts"] else None,
                "end": vm_meta["max_ts"].isoformat() if vm_meta and vm_meta["max_ts"] else None,
                "vm_count": vm_meta["vm_count"] if vm_meta else 0,
            },
            "etl_audit": audit,
        }
    )


@dashboard_bp.route("/overview", methods=["GET"])
def api_overview():
    """Return fleet KPIs, time-series trends, status distribution, pool breakdown, and recent alerts."""
    pool = _parse_pool()
    granularity = request.args.get("granularity", "hourly")
    date_sql, date_params = _build_date_filter("bucket_utc")

    with db_cursor() as (cur, _conn):
        pool_filter = "" if pool == "ALL" else "WHERE trace_pool = %s"
        pool_params = [] if pool == "ALL" else [pool]

        cur.execute(
            f"""
            SELECT
                COUNT(*) AS total_vms,
                SUM(CASE WHEN simulated_availability = 'Online' THEN 1 ELSE 0 END) AS online_vms,
                SUM(CASE WHEN simulated_availability = 'Offline' THEN 1 ELSE 0 END) AS offline_vms,
                SUM(CASE WHEN simulated_availability = 'Unknown' THEN 1 ELSE 0 END) AS unknown_vms,
                SUM(CASE WHEN measured_trace_status = 'Active in Trace' THEN 1 ELSE 0 END) AS active_trace_vms,
                SUM(CASE WHEN measured_trace_status != 'Active in Trace' THEN 1 ELSE 0 END) AS inactive_trace_vms,
                AVG(avg_cpu_pct) AS avg_cpu_pct,
                MAX(max_cpu_pct) AS max_cpu_pct,
                AVG(avg_mem_pct) AS avg_mem_pct,
                MAX(max_mem_pct) AS max_mem_pct,
                AVG(avg_net_rx_kbps) AS avg_net_rx_kbps,
                AVG(avg_net_tx_kbps) AS avg_net_tx_kbps,
                SUM(avg_net_rx_kbps) AS total_net_rx_kbps,
                SUM(avg_net_tx_kbps) AS total_net_tx_kbps,
                AVG(avg_disk_read_kbps) AS avg_disk_read_kbps,
                AVG(avg_disk_write_kbps) AS avg_disk_write_kbps,
                AVG(health_score) AS avg_vm_health
            FROM virtual_machines
            {pool_filter}
            """,
            pool_params,
        )
        kpis = cur.fetchone()

        # Genuine storage summary from live host (psutil)
        cur.execute(
            """
            SELECT SUM(total_gb) AS total_gb, SUM(used_gb) AS used_gb, SUM(free_gb) AS free_gb
            FROM storage_volumes
            """
        )
        sto = cur.fetchone()
        sto_total = float(sto["total_gb"] or 0)
        sto_used = float(sto["used_gb"] or 0)
        sto_free = float(sto["free_gb"] or 0)
        sto_pct = round((sto_used / sto_total) * 100.0, 2) if sto_total > 0 else 0.0

        # Latest Cloud Health Score
        cur.execute("SELECT * FROM health_score_history ORDER BY bucket_utc DESC LIMIT 1")
        health_latest = cur.fetchone()

        # Time-series trend
        b_expr = _granularity_expr(granularity, "bucket_utc")
        cur.execute(
            f"""
            SELECT {b_expr} AS bucket,
                   AVG(avg_cpu_pct) AS avg_cpu_pct,
                   MAX(max_cpu_pct) AS max_cpu_pct,
                   AVG(avg_mem_pct) AS avg_mem_pct,
                   MAX(max_mem_pct) AS max_mem_pct,
                   AVG(avg_net_rx_kbps) AS avg_net_rx_kbps,
                   AVG(avg_net_tx_kbps) AS avg_net_tx_kbps,
                   AVG(total_net_rx_kbps) AS total_net_rx_kbps,
                   AVG(total_net_tx_kbps) AS total_net_tx_kbps,
                   AVG(avg_disk_read_kbps) AS avg_disk_read_kbps,
                   AVG(avg_disk_write_kbps) AS avg_disk_write_kbps,
                   AVG(active_vms) AS active_vms
            FROM cluster_telemetry_hourly
            WHERE trace_pool = %s {date_sql}
            GROUP BY bucket
            ORDER BY bucket ASC
            """,
            [pool] + date_params,
        )
        timeseries = cur.fetchall()

        # Pool comparison
        cur.execute(
            """
            SELECT trace_pool,
                   COUNT(*) AS vm_count,
                   AVG(avg_cpu_pct) AS avg_cpu_pct,
                   AVG(avg_mem_pct) AS avg_mem_pct,
                   AVG(avg_disk_read_kbps + avg_disk_write_kbps) AS avg_disk_io_kbps,
                   AVG(avg_net_rx_kbps + avg_net_tx_kbps) AS avg_net_kbps,
                   AVG(health_score) AS avg_health
            FROM virtual_machines
            GROUP BY trace_pool
            """
        )
        pool_stats = cur.fetchall()

        # Storage volumes for mini-chart
        cur.execute("SELECT * FROM storage_volumes ORDER BY mountpoint ASC")
        storage_vols = cur.fetchall()

        # Recent alerts
        cur.execute(
            """
            SELECT id, vm_code, severity, category, title, description, status, detected_at, source
            FROM alerts
            ORDER BY FIELD(severity, 'Critical', 'Warning', 'Info'), detected_at DESC
            LIMIT 8
            """
        )
        recent_alerts = cur.fetchall()

    return jsonify(
        {
            "pool": pool,
            "kpis": {
                **kpis,
                "storage_total_gb": round(sto_total, 2),
                "storage_used_gb": round(sto_used, 2),
                "storage_free_gb": round(sto_free, 2),
                "storage_used_pct": sto_pct,
                "health_score": float(health_latest["overall_score"]) if health_latest else float(kpis["avg_vm_health"] or 0),
            },
            "health_breakdown": health_latest,
            "timeseries": timeseries,
            "pool_comparison": pool_stats,
            "storage_volumes": storage_vols,
            "recent_alerts": recent_alerts,
            "data_provenance": {
                "compute_memory_network": "Original + Calculated from Bitbrains GWA-T-12 Historical Traces",
                "storage_capacity": "Additional Collected Live Local Host Volumes (psutil)",
                "disk_io": "Original Bitbrains Disk Read/Write Throughput (not storage consumption)",
                "vm_availability": "Simulated Demo (Derived from Bitbrains Trace End-State & Uptime Coverage)",
            },
        }
    )


@dashboard_bp.route("/metrics/cpu", methods=["GET"])
def api_cpu_metrics():
    """Return fleet CPU monitoring metrics, trends, top VMs, and thresholds."""
    pool = _parse_pool()
    granularity = request.args.get("granularity", "hourly")
    date_sql, date_params = _build_date_filter("bucket_utc")
    b_expr = _granularity_expr(granularity, "bucket_utc")

    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM alert_thresholds WHERE metric_name = 'cpu_usage_pct'")
        threshold = cur.fetchone()
        warn_th = float(threshold["warning_threshold"]) if threshold else 75.0
        crit_th = float(threshold["critical_threshold"]) if threshold else 85.0

        pool_where = "" if pool == "ALL" else "WHERE trace_pool = %s"
        pool_params = [] if pool == "ALL" else [pool]

        cur.execute(
            f"""
            SELECT COUNT(*) AS total_vms,
                   AVG(avg_cpu_pct) AS avg_cpu_pct,
                   MAX(max_cpu_pct) AS max_cpu_pct,
                   AVG(p95_cpu_pct) AS avg_p95_cpu_pct,
                   SUM(CASE WHEN max_cpu_pct >= %s THEN 1 ELSE 0 END) AS critical_cpu_vms,
                   SUM(CASE WHEN max_cpu_pct >= %s AND max_cpu_pct < %s THEN 1 ELSE 0 END) AS warning_cpu_vms
            FROM virtual_machines
            {pool_where}
            """,
            [crit_th, warn_th, crit_th] + pool_params,
        )
        summary = cur.fetchone()

        cur.execute(
            f"""
            SELECT {b_expr} AS bucket,
                   AVG(avg_cpu_pct) AS avg_cpu_pct,
                   MAX(max_cpu_pct) AS max_cpu_pct
            FROM cluster_telemetry_hourly
            WHERE trace_pool = %s {date_sql}
            GROUP BY bucket
            ORDER BY bucket ASC
            """,
            [pool] + date_params,
        )
        timeseries = cur.fetchall()

        cur.execute(
            f"""
            SELECT vm_code, trace_pool, cpu_cores, cpu_capacity_mhz, avg_cpu_pct, p95_cpu_pct, max_cpu_pct, simulated_availability
            FROM virtual_machines
            {pool_where}
            ORDER BY max_cpu_pct DESC
            LIMIT 25
            """,
            pool_params,
        )
        top_vms = cur.fetchall()

    return jsonify(
        {
            "summary": summary,
            "threshold": threshold,
            "timeseries": timeseries,
            "top_vms": top_vms,
        }
    )


@dashboard_bp.route("/metrics/memory", methods=["GET"])
def api_memory_metrics():
    """Return memory utilization, allocated vs used, trends, top VMs, and alerts."""
    pool = _parse_pool()
    granularity = request.args.get("granularity", "hourly")
    date_sql, date_params = _build_date_filter("bucket_utc")
    b_expr = _granularity_expr(granularity, "bucket_utc")

    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM alert_thresholds WHERE metric_name = 'mem_usage_pct'")
        threshold = cur.fetchone()
        warn_th = float(threshold["warning_threshold"]) if threshold else 80.0
        crit_th = float(threshold["critical_threshold"]) if threshold else 90.0

        pool_where = "" if pool == "ALL" else "WHERE trace_pool = %s"
        pool_params = [] if pool == "ALL" else [pool]

        cur.execute(
            f"""
            SELECT COUNT(*) AS total_vms,
                   AVG(avg_mem_pct) AS avg_mem_pct,
                   MAX(max_mem_pct) AS max_mem_pct,
                   SUM(mem_capacity_kb) / (1024 * 1024) AS total_allocated_gb,
                   SUM((mem_capacity_kb * COALESCE(avg_mem_pct, 0) / 100.0)) / (1024 * 1024) AS estimated_used_gb,
                   SUM(CASE WHEN max_mem_pct >= %s THEN 1 ELSE 0 END) AS critical_mem_vms,
                   SUM(CASE WHEN max_mem_pct >= %s AND max_mem_pct < %s THEN 1 ELSE 0 END) AS warning_mem_vms
            FROM virtual_machines
            {pool_where}
            """,
            [crit_th, warn_th, crit_th] + pool_params,
        )
        summary = cur.fetchone()

        cur.execute(
            f"""
            SELECT {b_expr} AS bucket,
                   AVG(avg_mem_pct) AS avg_mem_pct,
                   MAX(max_mem_pct) AS max_mem_pct,
                   AVG(total_mem_cap_gb) AS total_mem_cap_gb,
                   AVG(total_mem_used_gb) AS total_mem_used_gb
            FROM cluster_telemetry_hourly
            WHERE trace_pool = %s {date_sql}
            GROUP BY bucket
            ORDER BY bucket ASC
            """,
            [pool] + date_params,
        )
        timeseries = cur.fetchall()

        cur.execute(
            f"""
            SELECT vm_code, trace_pool,
                   ROUND(mem_capacity_kb / (1024 * 1024), 2) AS mem_capacity_gb,
                   avg_mem_pct, max_mem_pct, simulated_availability
            FROM virtual_machines
            {pool_where}
            ORDER BY max_mem_pct DESC
            LIMIT 25
            """,
            pool_params,
        )
        top_vms = cur.fetchall()

        cur.execute(
            """
            SELECT id, vm_code, severity, title, description, detected_at, status
            FROM alerts WHERE category = 'Memory'
            ORDER BY detected_at DESC LIMIT 10
            """
        )
        mem_alerts = cur.fetchall()

    return jsonify(
        {
            "summary": summary,
            "threshold": threshold,
            "timeseries": timeseries,
            "top_vms": top_vms,
            "alerts": mem_alerts,
        }
    )


@dashboard_bp.route("/metrics/storage", methods=["GET"])
def api_storage_metrics():
    """Return genuine host storage capacity (psutil), snapshots, alerts, and clearly separated Bitbrains Disk I/O."""
    if request.args.get("refresh") == "1":
        persist_host_collection()

    pool = _parse_pool()
    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM storage_volumes ORDER BY mountpoint ASC")
        volumes = cur.fetchall()

        cur.execute(
            """
            SELECT recorded_at, mountpoint, total_gb, used_gb, free_gb, used_pct
            FROM storage_snapshots
            ORDER BY recorded_at ASC
            LIMIT 300
            """
        )
        snapshots = cur.fetchall()

        cur.execute("SELECT * FROM alert_thresholds WHERE metric_name = 'storage_used_pct'")
        threshold = cur.fetchone()

        cur.execute(
            """
            SELECT id, vm_code, severity, title, description, detected_at, status
            FROM alerts WHERE category IN ('Storage', 'Disk I/O')
            ORDER BY detected_at DESC LIMIT 15
            """
        )
        storage_alerts = cur.fetchall()

        # Bitbrains Disk I/O throughput (NEVER presented as storage consumption!)
        cur.execute(
            """
            SELECT DATE_FORMAT(bucket_utc, '%%Y-%%m-%%d %%H:00:00') AS bucket,
                   AVG(avg_disk_read_kbps) AS avg_disk_read_kbps,
                   AVG(avg_disk_write_kbps) AS avg_disk_write_kbps
            FROM cluster_telemetry_hourly
            WHERE trace_pool = %s
            GROUP BY bucket
            ORDER BY bucket ASC
            """,
            [pool],
        )
        disk_io_series = cur.fetchall()

        pool_where = "" if pool == "ALL" else "WHERE trace_pool = %s"
        pool_params = [] if pool == "ALL" else [pool]
        cur.execute(
            f"""
            SELECT vm_code, trace_pool, storage_tier,
                   avg_disk_read_kbps, avg_disk_write_kbps, max_disk_io_kbps,
                   sim_disk_capacity_gb, sim_disk_used_gb,
                   ROUND((sim_disk_used_gb / sim_disk_capacity_gb) * 100, 1) AS sim_disk_used_pct
            FROM virtual_machines
            {pool_where}
            ORDER BY max_disk_io_kbps DESC
            LIMIT 30
            """,
            pool_params,
        )
        per_vm_storage = cur.fetchall()

    total_gb = round(sum(float(v["total_gb"]) for v in volumes), 2)
    used_gb = round(sum(float(v["used_gb"]) for v in volumes), 2)
    free_gb = round(sum(float(v["free_gb"]) for v in volumes), 2)
    used_pct = round((used_gb / total_gb) * 100.0, 2) if total_gb > 0 else 0.0

    return jsonify(
        {
            "summary": {
                "total_gb": total_gb,
                "used_gb": used_gb,
                "free_gb": free_gb,
                "used_pct": used_pct,
                "volume_count": len(volumes),
                "data_source": "Live Local Host Volumes via psutil (Genuine Capacity)",
            },
            "volumes": volumes,
            "snapshots": snapshots,
            "threshold": threshold,
            "alerts": storage_alerts,
            "disk_io_timeseries": disk_io_series,
            "per_vm_storage": per_vm_storage,
            "disclosure": (
                "Bitbrains GWA-T-12 contains disk read/write throughput (KB/s) and storage tier metadata (SAN vs NAS), "
                "not disk capacity or used GB. Host capacity panels above show genuine live volumes collected via psutil; "
                "per-VM disk capacity columns are explicitly marked Simulated Demo."
            ),
        }
    )


@dashboard_bp.route("/metrics/network", methods=["GET"])
def api_network_metrics():
    """Return network Rx/Tx throughput, trends, top VMs, and network anomalies."""
    pool = _parse_pool()
    granularity = request.args.get("granularity", "hourly")
    date_sql, date_params = _build_date_filter("bucket_utc")
    b_expr = _granularity_expr(granularity, "bucket_utc")

    with db_cursor() as (cur, _conn):
        pool_where = "" if pool == "ALL" else "WHERE trace_pool = %s"
        pool_params = [] if pool == "ALL" else [pool]

        cur.execute(
            f"""
            SELECT AVG(avg_net_rx_kbps) AS avg_rx_kbps,
                   AVG(avg_net_tx_kbps) AS avg_tx_kbps,
                   SUM(avg_net_rx_kbps) AS fleet_rx_kbps,
                   SUM(avg_net_tx_kbps) AS fleet_tx_kbps,
                   MAX(max_net_kbps) AS peak_vm_net_kbps
            FROM virtual_machines
            {pool_where}
            """,
            pool_params,
        )
        summary = cur.fetchone()

        cur.execute(
            f"""
            SELECT {b_expr} AS bucket,
                   AVG(avg_net_rx_kbps) AS avg_net_rx_kbps,
                   AVG(avg_net_tx_kbps) AS avg_net_tx_kbps,
                   AVG(total_net_rx_kbps) AS total_net_rx_kbps,
                   AVG(total_net_tx_kbps) AS total_net_tx_kbps
            FROM cluster_telemetry_hourly
            WHERE trace_pool = %s {date_sql}
            GROUP BY bucket
            ORDER BY bucket ASC
            """,
            [pool] + date_params,
        )
        timeseries = cur.fetchall()

        cur.execute(
            f"""
            SELECT vm_code, trace_pool, avg_net_rx_kbps, avg_net_tx_kbps,
                   (avg_net_rx_kbps + avg_net_tx_kbps) AS avg_total_kbps,
                   max_net_kbps, simulated_availability
            FROM virtual_machines
            {pool_where}
            ORDER BY max_net_kbps DESC
            LIMIT 25
            """,
            pool_params,
        )
        top_vms = cur.fetchall()

        cur.execute(
            """
            SELECT vm_code, bucket_utc, anomaly_score, anomaly_type, severity, net_total_kbps, explanation
            FROM ml_anomalies
            WHERE anomaly_type IN ('Network Burst', 'Multi-Resource Anomaly')
            ORDER BY anomaly_score DESC
            LIMIT 20
            """
        )
        net_anomalies = cur.fetchall()

    return jsonify(
        {
            "summary": summary,
            "timeseries": timeseries,
            "top_vms": top_vms,
            "anomalies": net_anomalies,
        }
    )


@dashboard_bp.route("/vms", methods=["GET"])
def api_vms():
    """Paginated, searchable, filterable, sortable VM inventory (all 1,750 VMs)."""
    search = request.args.get("search", "").strip()
    pool = request.args.get("pool", "ALL")
    avail = request.args.get("availability", "ALL")
    risk = request.args.get("risk", "ALL")
    sort_by = request.args.get("sort_by", "vm_id")
    sort_dir = "DESC" if request.args.get("sort_dir", "asc").lower() == "desc" else "ASC"
    page = max(1, int(request.args.get("page", 1)))
    limit = min(100, max(5, int(request.args.get("limit", 25))))
    offset = (page - 1) * limit

    allowed_sorts = {
        "vm_id",
        "vm_code",
        "avg_cpu_pct",
        "max_cpu_pct",
        "avg_mem_pct",
        "max_mem_pct",
        "max_net_kbps",
        "max_disk_io_kbps",
        "uptime_coverage_pct",
        "health_score",
        "last_ts",
    }
    if sort_by not in allowed_sorts:
        sort_by = "vm_id"

    where_clauses = []
    params = []
    if search:
        where_clauses.append("(vm_code LIKE %s OR original_file LIKE %s OR bottleneck_type LIKE %s)")
        like = f"%{search}%"
        params.extend([like, like, like])
    if pool in ("fastStorage", "rnd"):
        where_clauses.append("trace_pool = %s")
        params.append(pool)
    if avail in ("Online", "Offline", "Unknown"):
        where_clauses.append("simulated_availability = %s")
        params.append(avail)
    if risk in ("Low", "Medium", "High", "Critical"):
        where_clauses.append("risk_level = %s")
        params.append(risk)

    where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

    with db_cursor() as (cur, _conn):
        cur.execute(f"SELECT COUNT(*) AS cnt FROM virtual_machines {where_sql}", params)
        total = int(cur.fetchone()["cnt"])

        cur.execute(
            f"""
            SELECT *
            FROM virtual_machines
            {where_sql}
            ORDER BY {sort_by} {sort_dir}
            LIMIT %s OFFSET %s
            """,
            params + [limit, offset],
        )
        items = cur.fetchall()

        cur.execute(
            """
            SELECT simulated_availability, COUNT(*) AS cnt
            FROM virtual_machines
            GROUP BY simulated_availability
            """
        )
        avail_counts = {r["simulated_availability"]: r["cnt"] for r in cur.fetchall()}

    return jsonify(
        {
            "total": total,
            "page": page,
            "limit": limit,
            "pages": max(1, (total + limit - 1) // limit),
            "availability_counts": avail_counts,
            "items": items,
        }
    )


@dashboard_bp.route("/vms/<vm_code>", methods=["GET"])
def api_vm_detail(vm_code: str):
    """Return full telemetry (hourly or raw 5-minute), anomalies, alerts, and recommendations for a VM."""
    resolution = request.args.get("resolution", "hourly")
    start = request.args.get("start")
    end = request.args.get("end")

    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM virtual_machines WHERE vm_code = %s", (vm_code,))
        vm = cur.fetchone()
        if not vm:
            return jsonify({"error": f"Virtual machine '{vm_code}' not found"}), 404

        vm_id = vm["vm_id"]

        if resolution == "raw":
            clauses = ["vm_id = %s"]
            params = [vm_id]
            if start:
                clauses.append("ts_utc >= %s")
                params.append(start)
            if end:
                clauses.append("ts_utc <= %s")
                params.append(f"{end} 23:59:59" if len(end) == 10 else end)
            cur.execute(
                f"""
                SELECT DATE_FORMAT(ts_utc, '%%Y-%%m-%%d %%H:%%i:%%s') AS bucket,
                       cpu_usage_pct AS avg_cpu_pct,
                       cpu_usage_pct AS max_cpu_pct,
                       mem_usage_pct AS avg_mem_pct,
                       disk_read_kbps AS avg_disk_read_kbps,
                       disk_write_kbps AS avg_disk_write_kbps,
                       net_rx_kbps AS avg_net_rx_kbps,
                       net_tx_kbps AS avg_net_tx_kbps
                FROM vm_telemetry_raw
                WHERE {' AND '.join(clauses)}
                ORDER BY ts_epoch DESC
                LIMIT 600
                """,
                params,
            )
            series = list(reversed(cur.fetchall()))
        else:
            clauses = ["vm_id = %s"]
            params = [vm_id]
            if start:
                clauses.append("bucket_utc >= %s")
                params.append(start)
            if end:
                clauses.append("bucket_utc <= %s")
                params.append(f"{end} 23:59:59" if len(end) == 10 else end)
            cur.execute(
                f"""
                SELECT DATE_FORMAT(bucket_utc, '%%Y-%%m-%%d %%H:00:00') AS bucket,
                       avg_cpu_pct, max_cpu_pct, avg_mem_pct, max_mem_pct,
                       avg_disk_read_kbps, avg_disk_write_kbps,
                       avg_net_rx_kbps, avg_net_tx_kbps
                FROM vm_telemetry_hourly
                WHERE {' AND '.join(clauses)}
                ORDER BY bucket_utc ASC
                """,
                params,
            )
            series = cur.fetchall()

        cur.execute("SELECT * FROM ml_anomalies WHERE vm_id = %s ORDER BY anomaly_score DESC LIMIT 20", (vm_id,))
        anomalies = cur.fetchall()

        cur.execute("SELECT * FROM alerts WHERE vm_id = %s ORDER BY detected_at DESC LIMIT 20", (vm_id,))
        alerts = cur.fetchall()

        cur.execute("SELECT * FROM ml_recommendations WHERE vm_id = %s ORDER BY id ASC", (vm_id,))
        recommendations = cur.fetchall()

    return jsonify(
        {
            "vm": vm,
            "resolution": resolution,
            "timeseries": series,
            "anomalies": anomalies,
            "alerts": alerts,
            "recommendations": recommendations,
        }
    )
