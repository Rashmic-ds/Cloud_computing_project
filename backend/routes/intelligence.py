"""Cloud Intelligence Center API routes: anomalies, predictions, bottlenecks, recommendations, and health score."""

from datetime import timedelta
from flask import Blueprint, jsonify
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from backend.db import db_cursor
from backend.ml_engine import HEALTH_METHODOLOGY, _build_lag_features, run_full_intelligence_pipeline

intelligence_bp = Blueprint("intelligence", __name__, url_prefix="/api/intelligence")


@intelligence_bp.route("", methods=["GET"])
def api_intelligence_overview():
    """Return full Cloud Intelligence Center payload."""
    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM health_score_history ORDER BY bucket_utc ASC")
        health_history = cur.fetchall()
        latest_health = health_history[-1] if health_history else None

        cur.execute(
            """
            SELECT * FROM ml_anomalies
            ORDER BY anomaly_score DESC
            LIMIT 80
            """
        )
        anomalies = cur.fetchall()

        cur.execute(
            """
            SELECT anomaly_type, severity, COUNT(*) AS cnt
            FROM ml_anomalies
            GROUP BY anomaly_type, severity
            """
        )
        anomaly_breakdown = cur.fetchall()

        cur.execute("SELECT * FROM ml_model_metrics ORDER BY id ASC")
        model_metrics = cur.fetchall()

        cur.execute(
            """
            SELECT metric_name, target_utc, predicted_value, lower_bound, upper_bound, model_name
            FROM ml_predictions
            WHERE scope = 'cluster'
            ORDER BY target_utc ASC
            """
        )
        preds = cur.fetchall()

        # Recent 72h historical tail for forecast continuity
        cur.execute(
            """
            SELECT bucket_utc, avg_cpu_pct, avg_mem_pct,
                   (avg_net_rx_kbps + avg_net_tx_kbps) AS net_total_kbps
            FROM cluster_telemetry_hourly
            WHERE trace_pool = 'ALL'
            ORDER BY bucket_utc DESC
            LIMIT 72
            """
        )
        hist_tail = list(reversed(cur.fetchall()))

        # Bottleneck VMs
        cur.execute(
            """
            SELECT vm_code, trace_pool, bottleneck_type, risk_level, health_score,
                   avg_cpu_pct, p95_cpu_pct, max_cpu_pct, avg_mem_pct, max_mem_pct,
                   max_disk_io_kbps, max_net_kbps
            FROM virtual_machines
            WHERE bottleneck_type IS NOT NULL AND bottleneck_type != 'None'
            ORDER BY FIELD(risk_level, 'Critical', 'High', 'Medium', 'Low'), health_score ASC
            LIMIT 50
            """
        )
        bottlenecks = cur.fetchall()

        cur.execute(
            """
            SELECT bottleneck_type, COUNT(*) AS cnt
            FROM virtual_machines
            WHERE bottleneck_type IS NOT NULL AND bottleneck_type != 'None'
            GROUP BY bottleneck_type
            """
        )
        bottleneck_summary = cur.fetchall()

        cur.execute("SELECT * FROM ml_recommendations ORDER BY FIELD(priority, 'Critical', 'High', 'Medium', 'Low'), id ASC LIMIT 60")
        recommendations = cur.fetchall()

        cur.execute(
            """
            SELECT id, vm_code, severity, category, title, description, recommended_action, detected_at, source
            FROM alerts
            WHERE status = 'Active'
            ORDER BY FIELD(severity, 'Critical', 'Warning', 'Info'), detected_at DESC
            LIMIT 15
            """
        )
        recent_alerts = cur.fetchall()

    # Format predictions grouped by metric with historical tail merged
    pred_by_metric = {}
    for p in preds:
        pred_by_metric.setdefault(p["metric_name"], []).append(
            {
                "timestamp": p["target_utc"].strftime("%Y-%m-%d %H:00:00"),
                "predicted": round(float(p["predicted_value"]), 3),
                "lower": round(float(p["lower_bound"]), 3),
                "upper": round(float(p["upper_bound"]), 3),
            }
        )

    hist_formatted = [
        {
            "timestamp": h["bucket_utc"].strftime("%Y-%m-%d %H:00:00"),
            "cpu_usage_pct": round(float(h["avg_cpu_pct"] or 0), 3),
            "mem_usage_pct": round(float(h["avg_mem_pct"] or 0), 3),
            "net_total_kbps": round(float(h["net_total_kbps"] or 0), 3),
        }
        for h in hist_tail
    ]

    # Critical resource warnings
    critical_warnings = []
    if latest_health:
        for key, label in [
            ("cpu_score", "CPU Fleet Health"),
            ("memory_score", "Memory Fleet Health"),
            ("storage_score", "Host Storage Health"),
            ("network_score", "Network Health"),
            ("availability_score", "Availability Health"),
        ]:
            val = float(latest_health[key])
            if val < 80.0:
                critical_warnings.append({"dimension": label, "score": val, "status": "Critical" if val < 65 else "Warning"})

    return jsonify(
        {
            "health": {
                "latest": latest_health,
                "methodology": HEALTH_METHODOLOGY,
                "critical_warnings": critical_warnings,
                "history": health_history[-168:],  # Last 7 days of trace for smooth trend
            },
            "anomalies": anomalies,
            "anomaly_breakdown": anomaly_breakdown,
            "forecasting": {
                "model_metrics": model_metrics,
                "history_tail": hist_formatted,
                "predictions": pred_by_metric,
            },
            "bottlenecks": bottlenecks,
            "bottleneck_summary": bottleneck_summary,
            "recommendations": recommendations,
            "recent_alerts": recent_alerts,
        }
    )


@intelligence_bp.route("/recompute", methods=["POST"])
def api_recompute_intelligence():
    """Re-run Isolation Forest, Random Forest forecasting, recommendations, health score, and alerts."""
    result = run_full_intelligence_pipeline()
    return jsonify({"status": "recomputed", "result": result})


@intelligence_bp.route("/vm-forecast/<vm_code>", methods=["GET"])
def api_vm_forecast(vm_code: str):
    """Train an on-demand Random Forest lag forecaster for a specific VM and evaluate accuracy."""
    with db_cursor() as (cur, _conn):
        cur.execute("SELECT vm_id, vm_code FROM virtual_machines WHERE vm_code = %s", (vm_code,))
        vm = cur.fetchone()
        if not vm:
            return jsonify({"error": f"VM '{vm_code}' not found"}), 404

        cur.execute(
            """
            SELECT bucket_utc, avg_cpu_pct, avg_mem_pct
            FROM vm_telemetry_hourly
            WHERE vm_id = %s
            ORDER BY bucket_utc ASC
            """,
            (vm["vm_id"],),
        )
        rows = cur.fetchall()

    if len(rows) < 60:
        return jsonify({"error": "Insufficient hourly history for ML forecasting (requires >= 60 hours)."}), 400

    df = pd.DataFrame(rows)
    df["bucket_utc"] = pd.to_datetime(df["bucket_utc"])
    df = df.set_index("bucket_utc").resample("h").mean().interpolate(method="linear").reset_index()

    feature_cols = [
        "hour", "dow", "sin_hour", "cos_hour",
        "lag_1", "lag_2", "lag_3", "lag_6", "lag_12", "lag_24",
        "roll_mean_6", "roll_std_6", "roll_mean_24",
    ]

    output = {"vm_code": vm_code, "metrics": {}, "forecast": []}
    horizon_cpu = []
    horizon_mem = []
    timestamps = []

    for col in ("avg_cpu_pct", "avg_mem_pct"):
        fdf = _build_lag_features(df[col].fillna(0.0).astype(float), df["bucket_utc"]).dropna().reset_index(drop=True)
        split = int(len(fdf) * 0.8)
        tr, te = fdf.iloc[:split], fdf.iloc[split:]
        model = RandomForestRegressor(n_estimators=100, max_depth=10, random_state=42, n_jobs=-1)
        model.fit(tr[feature_cols], tr["y"])
        y_hat = model.predict(te[feature_cols])

        output["metrics"][col] = {
            "mae": round(float(mean_absolute_error(te["y"], y_hat)), 3),
            "rmse": round(float(np.sqrt(mean_squared_error(te["y"], y_hat))), 3),
            "r2_score": round(float(r2_score(te["y"], y_hat)), 3),
        }

        full_model = RandomForestRegressor(n_estimators=100, max_depth=10, random_state=42, n_jobs=-1)
        full_model.fit(fdf[feature_cols], fdf["y"])
        hist_vals = list(df[col].fillna(0.0).astype(float).values)
        last_ts = df["bucket_utc"].iloc[-1]
        preds = []
        ts_list = []
        for step in range(1, 25):
            nts = last_ts + timedelta(hours=step)
            hr = nts.hour
            row_f = pd.DataFrame([{
                "hour": hr, "dow": nts.day_of_week,
                "sin_hour": np.sin(2 * np.pi * hr / 24.0), "cos_hour": np.cos(2 * np.pi * hr / 24.0),
                "lag_1": hist_vals[-1], "lag_2": hist_vals[-2], "lag_3": hist_vals[-3],
                "lag_6": hist_vals[-6], "lag_12": hist_vals[-12], "lag_24": hist_vals[-24],
                "roll_mean_6": float(np.mean(hist_vals[-6:])),
                "roll_std_6": float(np.std(hist_vals[-6:])),
                "roll_mean_24": float(np.mean(hist_vals[-24:])),
            }])
            p = float(np.clip(full_model.predict(row_f[feature_cols])[0], 0.0, 100.0))
            hist_vals.append(p)
            preds.append(round(p, 2))
            ts_list.append(nts.strftime("%Y-%m-%d %H:00:00"))
        if col == "avg_cpu_pct":
            horizon_cpu = preds
            timestamps = ts_list
        else:
            horizon_mem = preds

    for ts, c, m in zip(timestamps, horizon_cpu, horizon_mem):
        output["forecast"].append({"timestamp": ts, "predicted_cpu_pct": c, "predicted_mem_pct": m})

    return jsonify(output)
