"""Alerts, Reports & Analytics, Settings, and Live Host Collection routes."""

from flask import Blueprint, Response, jsonify, request
from backend.db import db_cursor
from backend.host_collector import persist_host_collection
from backend.ml_engine import evaluate_alerts
from backend.report_generator import build_csv_report, build_pdf_health_report

management_bp = Blueprint("management", __name__, url_prefix="/api")


@management_bp.route("/alerts", methods=["GET"])
def api_get_alerts():
    """Return filterable, paginated alert records and summary counts."""
    severity = request.args.get("severity", "ALL")
    status = request.args.get("status", "ALL")
    category = request.args.get("category", "ALL")
    search = request.args.get("search", "").strip()
    page = max(1, int(request.args.get("page", 1)))
    limit = min(100, max(5, int(request.args.get("limit", 40))))
    offset = (page - 1) * limit

    clauses = []
    params = []
    if severity in ("Critical", "Warning", "Info"):
        clauses.append("severity = %s")
        params.append(severity)
    if status in ("Active", "Acknowledged", "Resolved"):
        clauses.append("status = %s")
        params.append(status)
    if category and category != "ALL":
        clauses.append("category = %s")
        params.append(category)
    if search:
        clauses.append("(vm_code LIKE %s OR title LIKE %s OR description LIKE %s)")
        like = f"%{search}%"
        params.extend([like, like, like])

    where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""

    with db_cursor() as (cur, _conn):
        cur.execute(f"SELECT COUNT(*) AS cnt FROM alerts {where_sql}", params)
        total = int(cur.fetchone()["cnt"])

        cur.execute(
            f"""
            SELECT * FROM alerts
            {where_sql}
            ORDER BY FIELD(status, 'Active', 'Acknowledged', 'Resolved'),
                     FIELD(severity, 'Critical', 'Warning', 'Info'),
                     detected_at DESC
            LIMIT %s OFFSET %s
            """,
            params + [limit, offset],
        )
        items = cur.fetchall()

        cur.execute("SELECT severity, COUNT(*) AS cnt FROM alerts WHERE status = 'Active' GROUP BY severity")
        active_by_sev = {r["severity"]: r["cnt"] for r in cur.fetchall()}

        cur.execute("SELECT status, COUNT(*) AS cnt FROM alerts GROUP BY status")
        by_status = {r["status"]: r["cnt"] for r in cur.fetchall()}

    return jsonify(
        {
            "total": total,
            "page": page,
            "limit": limit,
            "pages": max(1, (total + limit - 1) // limit),
            "active_by_severity": active_by_sev,
            "by_status": by_status,
            "items": items,
        }
    )


@management_bp.route("/alerts/<int:alert_id>/acknowledge", methods=["PATCH", "POST"])
def api_acknowledge_alert(alert_id: int):
    """Acknowledge an alert."""
    with db_cursor() as (cur, _conn):
        cur.execute(
            "UPDATE alerts SET status = 'Acknowledged', acknowledged_at = NOW() WHERE id = %s",
            (alert_id,),
        )
        if cur.rowcount == 0:
            return jsonify({"error": "Alert not found"}), 404
    return jsonify({"status": "acknowledged", "id": alert_id})


@management_bp.route("/alerts/<int:alert_id>/resolve", methods=["PATCH", "POST"])
def api_resolve_alert(alert_id: int):
    """Resolve an alert."""
    with db_cursor() as (cur, _conn):
        cur.execute(
            "UPDATE alerts SET status = 'Resolved', acknowledged_at = COALESCE(acknowledged_at, NOW()) WHERE id = %s",
            (alert_id,),
        )
        if cur.rowcount == 0:
            return jsonify({"error": "Alert not found"}), 404
    return jsonify({"status": "resolved", "id": alert_id})


@management_bp.route("/alerts/acknowledge-all", methods=["POST"])
def api_acknowledge_all():
    """Acknowledge all currently Active alerts."""
    with db_cursor() as (cur, _conn):
        cur.execute("UPDATE alerts SET status = 'Acknowledged', acknowledged_at = NOW() WHERE status = 'Active'")
        updated = cur.rowcount
    return jsonify({"status": "acknowledged_all", "updated": updated})


@management_bp.route("/settings", methods=["GET"])
def api_get_settings():
    """Return configurable thresholds, host collector info, and ETL manifest info."""
    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM alert_thresholds ORDER BY id ASC")
        thresholds = cur.fetchall()
        cur.execute("SELECT * FROM etl_audit_log ORDER BY id DESC LIMIT 1")
        etl_audit = cur.fetchone()
        cur.execute("SELECT * FROM host_live_snapshots ORDER BY collected_at DESC LIMIT 10")
        host_snaps = cur.fetchall()
    return jsonify({"thresholds": thresholds, "etl_audit": etl_audit, "host_snapshots": host_snaps})


@management_bp.route("/settings/thresholds", methods=["PUT"])
def api_update_thresholds():
    """Validate and update alert thresholds, then re-evaluate active alerts."""
    payload = request.get_json(silent=True) or {}
    updates = payload.get("thresholds", [])
    if not isinstance(updates, list) or not updates:
        return jsonify({"error": "Request body must include non-empty 'thresholds' list."}), 400

    for item in updates:
        metric = item.get("metric_name")
        try:
            warn = float(item.get("warning_threshold"))
            crit = float(item.get("critical_threshold"))
        except (TypeError, ValueError):
            return jsonify({"error": f"Invalid numeric threshold for {metric}."}), 400
        if warn <= 0 or crit <= warn:
            return jsonify({"error": f"Threshold validation failed for {metric}: require 0 < warning < critical."}), 400

    with db_cursor() as (cur, _conn):
        for item in updates:
            cur.execute(
                """
                UPDATE alert_thresholds
                SET warning_threshold = %s,
                    critical_threshold = %s,
                    enabled = %s,
                    updated_at = NOW()
                WHERE metric_name = %s
                """,
                (
                    float(item["warning_threshold"]),
                    float(item["critical_threshold"]),
                    1 if item.get("enabled", True) else 0,
                    item["metric_name"],
                ),
            )

    new_alert_count = evaluate_alerts()
    return jsonify({"status": "updated", "active_alerts_evaluated": new_alert_count})


@management_bp.route("/host/collect", methods=["POST"])
def api_collect_host():
    """Collect and persist a fresh genuine psutil host storage & system snapshot."""
    snap = persist_host_collection()
    return jsonify({"status": "collected", "snapshot": snap})


@management_bp.route("/reports/analytics", methods=["GET"])
def api_reports_analytics():
    """Return daily, weekly, and monthly trends plus multi-VM comparison data."""
    granularity = request.args.get("granularity", "daily")
    pool = request.args.get("pool", "ALL")
    if pool not in ("ALL", "fastStorage", "rnd"):
        pool = "ALL"

    compare_raw = request.args.get("compare_vms", "fs-0001,fs-0002,rnd-0001")
    compare_codes = [c.strip() for c in compare_raw.split(",") if c.strip()][:8]

    if granularity == "monthly":
        b_expr = "DATE_FORMAT(bucket_utc, '%%Y-%%m')"
    elif granularity == "weekly":
        b_expr = "DATE_FORMAT(DATE_SUB(bucket_utc, INTERVAL WEEKDAY(bucket_utc) DAY), '%%Y-%%m-%%d')"
    else:
        b_expr = "DATE_FORMAT(bucket_utc, '%%Y-%%m-%%d')"

    with db_cursor() as (cur, _conn):
        cur.execute(
            f"""
            SELECT {b_expr} AS period,
                   AVG(avg_cpu_pct) AS avg_cpu_pct,
                   MAX(max_cpu_pct) AS max_cpu_pct,
                   AVG(avg_mem_pct) AS avg_mem_pct,
                   MAX(max_mem_pct) AS max_mem_pct,
                   AVG(avg_disk_read_kbps) AS avg_disk_read_kbps,
                   AVG(avg_disk_write_kbps) AS avg_disk_write_kbps,
                   AVG(avg_net_rx_kbps) AS avg_net_rx_kbps,
                   AVG(avg_net_tx_kbps) AS avg_net_tx_kbps,
                   AVG(active_vms) AS avg_active_vms
            FROM cluster_telemetry_hourly
            WHERE trace_pool = %s
            GROUP BY period
            ORDER BY period ASC
            """,
            [pool],
        )
        trends = cur.fetchall()

        compare_rows = []
        if compare_codes:
            ph = ", ".join(["%s"] * len(compare_codes))
            cur.execute(
                f"""
                SELECT vm_code, trace_pool, cpu_cores,
                       ROUND(mem_capacity_kb / (1024 * 1024), 2) AS mem_capacity_gb,
                       avg_cpu_pct, max_cpu_pct, p95_cpu_pct,
                       avg_mem_pct, max_mem_pct,
                       avg_disk_read_kbps, avg_disk_write_kbps,
                       avg_net_rx_kbps, avg_net_tx_kbps,
                       uptime_coverage_pct, simulated_availability, health_score, risk_level
                FROM virtual_machines
                WHERE vm_code IN ({ph})
                ORDER BY vm_code ASC
                """,
                compare_codes,
            )
            compare_rows = cur.fetchall()

        cur.execute("SELECT vm_code FROM virtual_machines ORDER BY vm_id ASC LIMIT 100")
        sample_vm_codes = [r["vm_code"] for r in cur.fetchall()]

    return jsonify(
        {
            "granularity": granularity,
            "pool": pool,
            "trends": trends,
            "comparison": compare_rows,
            "available_vm_codes": sample_vm_codes,
        }
    )


@management_bp.route("/reports/export/csv", methods=["GET"])
def api_export_csv():
    """Export VMs, alerts, cluster timeseries, or recommendations as downloadable CSV."""
    report_type = request.args.get("type", "vms")
    with db_cursor() as (cur, _conn):
        if report_type == "alerts":
            cur.execute("SELECT id, vm_code, severity, category, title, description, metric_value, threshold_value, status, detected_at, source FROM alerts ORDER BY detected_at DESC")
            rows = cur.fetchall()
            fields = ["id", "vm_code", "severity", "category", "title", "description", "metric_value", "threshold_value", "status", "detected_at", "source"]
            fname = "cloud_alerts_report.csv"
        elif report_type == "timeseries":
            cur.execute("SELECT trace_pool, bucket_utc, active_vms, reporting_vms, avg_cpu_pct, max_cpu_pct, avg_mem_pct, max_mem_pct, avg_disk_read_kbps, avg_disk_write_kbps, avg_net_rx_kbps, avg_net_tx_kbps FROM cluster_telemetry_hourly WHERE trace_pool = 'ALL' ORDER BY bucket_utc ASC")
            rows = cur.fetchall()
            fields = ["trace_pool", "bucket_utc", "active_vms", "reporting_vms", "avg_cpu_pct", "max_cpu_pct", "avg_mem_pct", "max_mem_pct", "avg_disk_read_kbps", "avg_disk_write_kbps", "avg_net_rx_kbps", "avg_net_tx_kbps"]
            fname = "cloud_historical_timeseries.csv"
        elif report_type == "recommendations":
            cur.execute("SELECT vm_code, category, priority, title, rationale, recommended_action, potential_savings_pct FROM ml_recommendations ORDER BY id ASC")
            rows = cur.fetchall()
            fields = ["vm_code", "category", "priority", "title", "rationale", "recommended_action", "potential_savings_pct"]
            fname = "cloud_ai_recommendations.csv"
        else:
            cur.execute(
                """
                SELECT vm_code, trace_pool, storage_tier, cpu_cores, cpu_capacity_mhz,
                       ROUND(mem_capacity_kb / (1024 * 1024), 2) AS mem_capacity_gb,
                       avg_cpu_pct, max_cpu_pct, p95_cpu_pct, avg_mem_pct, max_mem_pct,
                       avg_disk_read_kbps, avg_disk_write_kbps, avg_net_rx_kbps, avg_net_tx_kbps,
                       uptime_coverage_pct, measured_trace_status, simulated_availability,
                       health_score, risk_level, bottleneck_type, last_ts
                FROM virtual_machines
                ORDER BY vm_id ASC
                """
            )
            rows = cur.fetchall()
            fields = list(rows[0].keys()) if rows else ["vm_code"]
            fname = "cloud_vm_inventory_report.csv"

    csv_bytes = build_csv_report(rows, fields)
    return Response(
        csv_bytes,
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename={fname}"},
    )


@management_bp.route("/reports/export/pdf", methods=["GET"])
def api_export_pdf():
    """Generate and download a PDF Executive Cloud Health Report."""
    with db_cursor() as (cur, _conn):
        cur.execute(
            """
            SELECT COUNT(*) AS total_vms,
                   SUM(CASE WHEN simulated_availability = 'Online' THEN 1 ELSE 0 END) AS online_vms,
                   SUM(CASE WHEN simulated_availability = 'Offline' THEN 1 ELSE 0 END) AS offline_vms,
                   AVG(avg_cpu_pct) AS avg_cpu_pct,
                   AVG(avg_mem_pct) AS avg_mem_pct,
                   AVG(avg_net_rx_kbps) AS avg_net_rx_kbps,
                   AVG(avg_net_tx_kbps) AS avg_net_tx_kbps
            FROM virtual_machines
            """
        )
        ov = cur.fetchone()
        cur.execute("SELECT SUM(total_gb) AS total_gb, SUM(used_gb) AS used_gb FROM storage_volumes")
        sto = cur.fetchone()
        ov["storage_used_pct"] = (float(sto["used_gb"] or 0) / float(sto["total_gb"] or 1)) * 100.0

        cur.execute("SELECT * FROM health_score_history ORDER BY bucket_utc DESC LIMIT 1")
        health = cur.fetchone() or {"overall_score": 0}

        cur.execute("SELECT * FROM storage_volumes ORDER BY mountpoint ASC")
        volumes = cur.fetchall()

        cur.execute("SELECT * FROM virtual_machines ORDER BY health_score ASC LIMIT 15")
        top_vms = cur.fetchall()

        cur.execute("SELECT * FROM alerts ORDER BY FIELD(severity, 'Critical', 'Warning', 'Info'), detected_at DESC LIMIT 10")
        alerts = cur.fetchall()

        cur.execute("SELECT * FROM ml_recommendations ORDER BY FIELD(priority, 'Critical', 'High', 'Medium', 'Low') LIMIT 10")
        recs = cur.fetchall()

    pdf_bytes = build_pdf_health_report(ov, health, top_vms, alerts, recs, volumes)
    return Response(
        pdf_bytes,
        mimetype="application/pdf",
        headers={"Content-Disposition": "attachment; filename=cloud_health_report.pdf"},
    )
