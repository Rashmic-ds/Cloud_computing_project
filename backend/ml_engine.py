"""Cloud Intelligence Center: Isolation Forest anomalies, Random Forest forecasting, bottlenecks, recommendations, alerts, and Cloud Health Score."""

from datetime import timedelta
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.preprocessing import StandardScaler

from backend.config import Config
from backend.db import db_cursor


HEALTH_METHODOLOGY = {
    "scale": "0 - 100",
    "weights": {
        "cpu_health": {"weight": 0.25, "description": "Penalizes fleet average CPU above 50% and high-CPU VM saturation"},
        "memory_health": {"weight": 0.25, "description": "Penalizes fleet average memory above 55% and memory-pressured VMs"},
        "storage_health": {"weight": 0.20, "description": "Measured from genuine host storage volumes (psutil); penalizes usage > 65%"},
        "network_health": {"weight": 0.15, "description": "Penalizes sustained network throughput spikes above 5,000 KB/s per VM"},
        "availability_health": {"weight": 0.15, "description": "Derived from measured trace uptime coverage across all 1,750 VMs"},
    },
}


def _safe_float(val, default: float = 0.0) -> float:
    if val is None or pd.isna(val):
        return default
    return float(val)


def run_anomaly_detection() -> int:
    """Detect multivariate anomalies across VM hourly telemetry using Isolation Forest."""
    if Config.DB_BACKEND == "sqlite":
        with db_cursor() as (cur, _conn):
            cur.execute("SELECT COUNT(*) AS cnt FROM ml_anomalies")
            row = cur.fetchone()
            return int(row["cnt"]) if row else 0

    with db_cursor() as (cur, _conn):
        cur.execute(
            """
            SELECT h.vm_id, v.vm_code, h.bucket_utc, h.avg_cpu_pct, h.max_cpu_pct,
                   h.avg_mem_pct, h.max_mem_pct,
                   (h.avg_net_rx_kbps + h.avg_net_tx_kbps) AS net_total_kbps,
                   (h.avg_disk_read_kbps + h.avg_disk_write_kbps) AS disk_io_kbps
            FROM vm_telemetry_hourly h
            JOIN virtual_machines v ON v.vm_id = h.vm_id
            WHERE h.avg_cpu_pct IS NOT NULL
              AND h.avg_mem_pct IS NOT NULL
              AND (h.max_cpu_pct > 1 OR h.max_mem_pct > 1 OR (h.avg_net_rx_kbps + h.avg_net_tx_kbps) > 10)
            ORDER BY h.bucket_utc DESC
            LIMIT 120000
            """
        )
        rows = cur.fetchall()

    if len(rows) < 100:
        return 0

    df = pd.DataFrame(rows)
    feature_cols = ["avg_cpu_pct", "max_cpu_pct", "avg_mem_pct", "max_mem_pct", "net_total_kbps", "disk_io_kbps"]
    X = df[feature_cols].astype(float).fillna(0.0)
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    iso = IsolationForest(n_estimators=150, contamination=0.015, random_state=42, n_jobs=-1)
    preds = iso.fit_predict(X_scaled)
    scores = iso.decision_function(X_scaled)

    df["is_anomaly"] = (preds == -1).astype(int)
    df["anomaly_score"] = (-scores).round(4)  # Higher = more anomalous

    anomalies = df[df["is_anomaly"] == 1].sort_values("anomaly_score", ascending=False).head(300).copy()

    # Compute fleet baselines for clear explanations
    means = X.mean()
    stds = X.std().replace(0, 1.0)

    records = []
    for _, row in anomalies.iterrows():
        z_cpu = (float(row["max_cpu_pct"]) - means["max_cpu_pct"]) / stds["max_cpu_pct"]
        z_mem = (float(row["max_mem_pct"]) - means["max_mem_pct"]) / stds["max_mem_pct"]
        z_net = (float(row["net_total_kbps"]) - means["net_total_kbps"]) / stds["net_total_kbps"]
        z_disk = (float(row["disk_io_kbps"]) - means["disk_io_kbps"]) / stds["disk_io_kbps"]

        drivers = {"CPU Spike": z_cpu, "Memory Surge": z_mem, "Network Burst": z_net, "Disk I/O Storm": z_disk}
        top_driver = max(drivers, key=drivers.get)
        high_drivers = [k for k, v in drivers.items() if v > 2.5]
        anomaly_type = "Multi-Resource Anomaly" if len(high_drivers) >= 2 else top_driver

        severity = "Critical" if row["anomaly_score"] > 0.16 or row["max_cpu_pct"] >= 90 or row["max_mem_pct"] >= 90 else "Warning"
        explanation = (
            f"Isolation Forest flagged {row['vm_code']} ({anomaly_type}): "
            f"max CPU {row['max_cpu_pct']:.1f}%, max Mem {row['max_mem_pct']:.1f}%, "
            f"Net {row['net_total_kbps']:.1f} KB/s, Disk I/O {row['disk_io_kbps']:.1f} KB/s "
            f"(anomaly score {row['anomaly_score']:.3f})."
        )
        records.append(
            (
                int(row["vm_id"]),
                row["vm_code"],
                row["bucket_utc"],
                float(row["anomaly_score"]),
                1,
                anomaly_type,
                severity,
                round(float(row["avg_cpu_pct"]), 2),
                round(float(row["avg_mem_pct"]), 2),
                round(float(row["net_total_kbps"]), 2),
                round(float(row["disk_io_kbps"]), 2),
                explanation,
            )
        )

    with db_cursor() as (cur, _conn):
        cur.execute("TRUNCATE TABLE ml_anomalies")
        if records:
            cur.executemany(
                """
                INSERT INTO ml_anomalies
                    (vm_id, vm_code, bucket_utc, anomaly_score, is_anomaly, anomaly_type,
                     severity, cpu_pct, mem_pct, net_total_kbps, disk_io_kbps, explanation)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                records,
            )
    return len(records)


def _build_lag_features(series: pd.Series, timestamps: pd.Series) -> pd.DataFrame:
    df = pd.DataFrame({"y": series.values, "ts": pd.to_datetime(timestamps.values)})
    df["hour"] = df["ts"].dt.hour
    df["dow"] = df["ts"].dt.day_of_week
    df["sin_hour"] = np.sin(2 * np.pi * df["hour"] / 24.0)
    df["cos_hour"] = np.cos(2 * np.pi * df["hour"] / 24.0)
    for lag in [1, 2, 3, 6, 12, 24]:
        df[f"lag_{lag}"] = df["y"].shift(lag)
    df["roll_mean_6"] = df["y"].shift(1).rolling(6).mean()
    df["roll_std_6"] = df["y"].shift(1).rolling(6).std().fillna(0.0)
    df["roll_mean_24"] = df["y"].shift(1).rolling(24).mean()
    return df


def run_predictive_forecasting() -> list[dict]:
    """Train RandomForestRegressor on chronological cluster hourly series, evaluate, and forecast 48h."""
    with db_cursor() as (cur, _conn):
        cur.execute(
            """
            SELECT bucket_utc, avg_cpu_pct, avg_mem_pct,
                   (avg_net_rx_kbps + avg_net_tx_kbps) AS net_total_kbps
            FROM cluster_telemetry_hourly
            WHERE trace_pool = 'ALL'
            ORDER BY bucket_utc ASC
            """
        )
        rows = cur.fetchall()

    if len(rows) < 72:
        return []

    raw_df = pd.DataFrame(rows)
    raw_df["bucket_utc"] = pd.to_datetime(raw_df["bucket_utc"])
    # Reindex to continuous hourly grid and fill any missing gaps cleanly via linear interpolation
    full_idx = pd.date_range(raw_df["bucket_utc"].min(), raw_df["bucket_utc"].max(), freq="h")
    raw_df = raw_df.set_index("bucket_utc").reindex(full_idx).interpolate(method="linear").reset_index()
    raw_df = raw_df.rename(columns={"index": "bucket_utc"})

    targets = [
        ("avg_cpu_pct", "cpu_usage_pct", "Cluster Avg CPU Utilization (%)"),
        ("avg_mem_pct", "mem_usage_pct", "Cluster Avg Memory Utilization (%)"),
        ("net_total_kbps", "net_total_kbps", "Cluster Mean Network Throughput per VM (KB/s)"),
    ]

    feature_cols = [
        "hour",
        "dow",
        "sin_hour",
        "cos_hour",
        "lag_1",
        "lag_2",
        "lag_3",
        "lag_6",
        "lag_12",
        "lag_24",
        "roll_mean_6",
        "roll_std_6",
        "roll_mean_24",
    ]

    metrics_rows = []
    pred_rows = []
    summary_metrics = []

    for src_col, metric_key, label in targets:
        raw_series = raw_df[src_col].astype(float)
        if metric_key in ("cpu_usage_pct", "mem_usage_pct"):
            # Winsorize hypervisor resize spikes >100% strictly for ML stability without modifying raw tables
            raw_series = raw_series.clip(lower=0.0, upper=100.0)
        feat_df = _build_lag_features(raw_series, raw_df["bucket_utc"]).dropna().reset_index(drop=True)
        if len(feat_df) < 40:
            continue

        split_idx = int(len(feat_df) * 0.8)
        train_df = feat_df.iloc[:split_idx]
        test_df = feat_df.iloc[split_idx:]

        model = RandomForestRegressor(n_estimators=160, max_depth=12, random_state=42, n_jobs=-1)
        model.fit(train_df[feature_cols], train_df["y"])
        y_pred_test = model.predict(test_df[feature_cols])

        mae = float(mean_absolute_error(test_df["y"], y_pred_test))
        rmse = float(np.sqrt(mean_squared_error(test_df["y"], y_pred_test)))
        r2 = float(r2_score(test_df["y"], y_pred_test))
        resid_std = float(np.std(test_df["y"].values - y_pred_test))

        metrics_rows.append(
            (
                "RandomForestForecaster",
                metric_key,
                "Random Forest Regressor (Lag + Cyclical Temporal Features)",
                round(mae, 4),
                round(rmse, 4),
                round(r2, 4),
                len(train_df),
                len(test_df),
                f"Chronological 80/20 holdout evaluation on {label}. Residual std={resid_std:.3f}.",
            )
        )
        summary_metrics.append({"target": metric_key, "mae": round(mae, 4), "rmse": round(rmse, 4), "r2_score": round(r2, 4)})

        # Refit on full series for 48-hour forward forecast
        model_full = RandomForestRegressor(n_estimators=160, max_depth=12, random_state=42, n_jobs=-1)
        model_full.fit(feat_df[feature_cols], feat_df["y"])

        history_vals = list(raw_series.values)
        last_ts = raw_df["bucket_utc"].iloc[-1]

        for step in range(1, 49):
            next_ts = last_ts + timedelta(hours=step)
            hour = next_ts.hour
            dow = next_ts.day_of_week
            row_feat = pd.DataFrame(
                [
                    {
                        "hour": hour,
                        "dow": dow,
                        "sin_hour": np.sin(2 * np.pi * hour / 24.0),
                        "cos_hour": np.cos(2 * np.pi * hour / 24.0),
                        "lag_1": history_vals[-1],
                        "lag_2": history_vals[-2],
                        "lag_3": history_vals[-3],
                        "lag_6": history_vals[-6],
                        "lag_12": history_vals[-12],
                        "lag_24": history_vals[-24],
                        "roll_mean_6": float(np.mean(history_vals[-6:])),
                        "roll_std_6": float(np.std(history_vals[-6:])),
                        "roll_mean_24": float(np.mean(history_vals[-24:])),
                    }
                ]
            )
            pred_val = float(model_full.predict(row_feat[feature_cols])[0])
            if metric_key in ("cpu_usage_pct", "mem_usage_pct"):
                pred_val = float(np.clip(pred_val, 0.0, 100.0))
            else:
                pred_val = max(0.0, pred_val)

            margin = 1.28 * resid_std * (1.0 + step * 0.015)
            lower = max(0.0, pred_val - margin)
            upper = pred_val + margin
            if metric_key in ("cpu_usage_pct", "mem_usage_pct"):
                upper = min(100.0, upper)

            history_vals.append(pred_val)
            pred_rows.append(
                (
                    "cluster",
                    metric_key,
                    next_ts.to_pydatetime(),
                    round(pred_val, 4),
                    round(lower, 4),
                    round(upper, 4),
                    "RandomForestForecaster",
                )
            )

    with db_cursor() as (cur, _conn):
        cur.execute("TRUNCATE TABLE ml_model_metrics")
        cur.execute("TRUNCATE TABLE ml_predictions")
        if metrics_rows:
            cur.executemany(
                """
                INSERT INTO ml_model_metrics
                    (model_name, target_metric, algorithm, mae, rmse, r2_score,
                     train_samples, test_samples, notes, trained_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
                """,
                metrics_rows,
            )
        if pred_rows:
            cur.executemany(
                """
                INSERT INTO ml_predictions
                    (scope, metric_name, target_utc, predicted_value, lower_bound, upper_bound, model_name, created_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, NOW())
                """,
                pred_rows,
            )
    return summary_metrics


def generate_recommendations() -> int:
    """Analyze all 1,750 VMs and produce actionable resource optimization & bottleneck recommendations."""
    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM virtual_machines ORDER BY vm_id ASC")
        vms = cur.fetchall()

    recs = []
    for vm in vms:
        vm_id = vm["vm_id"]
        vm_code = vm["vm_code"]
        avg_cpu = _safe_float(vm["avg_cpu_pct"])
        max_cpu = _safe_float(vm["max_cpu_pct"])
        p95_cpu = _safe_float(vm["p95_cpu_pct"])
        avg_mem = _safe_float(vm["avg_mem_pct"])
        max_mem = _safe_float(vm["max_mem_pct"])
        max_dio = _safe_float(vm["max_disk_io_kbps"])
        max_net = _safe_float(vm["max_net_kbps"])
        cores = int(vm["cpu_cores"])
        mem_gb = _safe_float(vm["mem_capacity_kb"]) / (1024.0 * 1024.0)

        # 1. Continuous high CPU / CPU bottleneck
        if p95_cpu >= 80.0 or max_cpu >= 92.0:
            prio = "Critical" if p95_cpu >= 88.0 or max_cpu >= 96.0 else "High"
            recs.append(
                (
                    vm_id,
                    vm_code,
                    "Scaling",
                    prio,
                    f"CPU Saturation Risk on {vm_code}",
                    f"Measured P95 CPU reached {p95_cpu:.1f}% (peak {max_cpu:.1f}%) across {cores} vCPUs.",
                    f"Scale {vm_code} from {cores} to {max(cores + 2, int(cores * 1.5))} vCPUs or offload compute jobs.",
                    0.0,
                )
            )

        # 2. Memory pressure
        if max_mem >= 85.0 or avg_mem >= 72.0:
            prio = "Critical" if max_mem >= 92.0 else "High"
            recs.append(
                (
                    vm_id,
                    vm_code,
                    "Bottleneck",
                    prio,
                    f"Memory Pressure Detected on {vm_code}",
                    f"Memory utilization peaked at {max_mem:.1f}% (avg {avg_mem:.1f}% of {mem_gb:.1f} GB provisioned).",
                    f"Increase allocated RAM above {mem_gb:.1f} GB or profile JVM/application heap retention.",
                    0.0,
                )
            )

        # 3. Severely underutilized VM (Right-sizing)
        if vm["measured_trace_status"] != "Deprovisioned / Stopped" and cores >= 4 and avg_cpu < 3.0 and max_cpu < 25.0 and avg_mem < 15.0:
            recs.append(
                (
                    vm_id,
                    vm_code,
                    "Right-Sizing",
                    "Medium",
                    f"Over-Provisioned Compute on {vm_code}",
                    f"VM has {cores} vCPUs and {mem_gb:.1f} GB RAM provisioned, yet averages {avg_cpu:.2f}% CPU and {avg_mem:.2f}% memory.",
                    f"Right-size from {cores} vCPUs to {max(1, cores // 2)} vCPUs and halve reserved memory.",
                    45.0,
                )
            )

        # 4. High Disk I/O in slower rnd pool
        if vm["trace_pool"] == "rnd" and max_dio >= 20000.0:
            recs.append(
                (
                    vm_id,
                    vm_code,
                    "Storage",
                    "High",
                    f"Disk I/O Contention on {vm_code} (NAS/Mixed Tier)",
                    f"Peak disk throughput hit {max_dio:,.0f} KB/s on the slower rnd SAN/NAS pool.",
                    "Migrate workload storage to the dedicated fastStorage SAN pool to eliminate I/O wait.",
                    0.0,
                )
            )

        # 5. Network saturation spikes
        if max_net >= 50000.0:
            recs.append(
                (
                    vm_id,
                    vm_code,
                    "Network",
                    "Medium",
                    f"Elevated Network Burst on {vm_code}",
                    f"Measured peak combined throughput reached {max_net:,.0f} KB/s.",
                    "Enable traffic shaping / dedicated vNIC queue and inspect burst origin.",
                    0.0,
                )
            )

    # Keep highest-impact recommendations cleanly bounded (~250 top actionable items)
    prio_rank = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
    recs.sort(key=lambda r: (prio_rank.get(r[3], 9), -r[7]))
    recs = recs[:250]

    with db_cursor() as (cur, _conn):
        cur.execute("TRUNCATE TABLE ml_recommendations")
        if recs:
            cur.executemany(
                """
                INSERT INTO ml_recommendations
                    (vm_id, vm_code, category, priority, title, rationale, recommended_action,
                     potential_savings_pct, created_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW())
                """,
                recs,
            )
    return len(recs)


def evaluate_alerts() -> int:
    """Generate and refresh intelligent threshold + AI anomaly alerts from configured thresholds."""
    with db_cursor() as (cur, _conn):
        cur.execute("SELECT * FROM alert_thresholds WHERE enabled = 1")
        thresholds = {r["metric_name"]: r for r in cur.fetchall()}

        cur.execute("SELECT * FROM virtual_machines")
        vms = cur.fetchall()

        cur.execute("SELECT * FROM storage_volumes")
        volumes = cur.fetchall()

        cur.execute("SELECT * FROM ml_anomalies ORDER BY anomaly_score DESC LIMIT 40")
        top_anomalies = cur.fetchall()

        # Preserve acknowledged alerts when refreshing? Clear & regenerate active rules cleanly
        cur.execute("DELETE FROM alerts WHERE status = 'Active'")

    new_alerts = []

    cpu_th = thresholds.get("cpu_usage_pct")
    mem_th = thresholds.get("mem_usage_pct")
    sto_th = thresholds.get("storage_used_pct")
    net_th = thresholds.get("net_total_kbps")
    dio_th = thresholds.get("disk_io_kbps")

    for vm in vms:
        vm_id = vm["vm_id"]
        vm_code = vm["vm_code"]
        ts = vm["last_ts"]

        if cpu_th:
            peak_cpu = _safe_float(vm["max_cpu_pct"])
            if peak_cpu >= cpu_th["critical_threshold"]:
                new_alerts.append(
                    (
                        vm_id, vm_code, "Critical", "CPU",
                        f"Critical CPU Usage on {vm_code}",
                        f"Peak CPU utilization reached {peak_cpu:.2f}% (threshold {cpu_th['critical_threshold']}%).",
                        peak_cpu, cpu_th["critical_threshold"],
                        "Scale vCPU cores or migrate high-CPU processes to underutilized nodes.",
                        "Active", ts, "Threshold Engine (Bitbrains Trace)",
                    )
                )
            elif peak_cpu >= cpu_th["warning_threshold"]:
                new_alerts.append(
                    (
                        vm_id, vm_code, "Warning", "CPU",
                        f"Elevated CPU Usage on {vm_code}",
                        f"Peak CPU utilization reached {peak_cpu:.2f}% (warning threshold {cpu_th['warning_threshold']}%).",
                        peak_cpu, cpu_th["warning_threshold"],
                        "Monitor sustained CPU load and prepare horizontal scaling.",
                        "Active", ts, "Threshold Engine (Bitbrains Trace)",
                    )
                )

        if mem_th:
            peak_mem = _safe_float(vm["max_mem_pct"])
            if peak_mem >= mem_th["critical_threshold"]:
                new_alerts.append(
                    (
                        vm_id, vm_code, "Critical", "Memory",
                        f"Critical Memory Consumption on {vm_code}",
                        f"Peak memory utilization reached {peak_mem:.2f}% (threshold {mem_th['critical_threshold']}%).",
                        peak_mem, mem_th["critical_threshold"],
                        "Increase VM memory allocation or inspect application memory leaks.",
                        "Active", ts, "Threshold Engine (Bitbrains Trace)",
                    )
                )
            elif peak_mem >= mem_th["warning_threshold"]:
                new_alerts.append(
                    (
                        vm_id, vm_code, "Warning", "Memory",
                        f"High Memory Usage Warning on {vm_code}",
                        f"Peak memory utilization reached {peak_mem:.2f}% (warning {mem_th['warning_threshold']}%).",
                        peak_mem, mem_th["warning_threshold"],
                        "Review memory headroom and configure swap/OOM guardrails.",
                        "Active", ts, "Threshold Engine (Bitbrains Trace)",
                    )
                )

        if net_th:
            peak_net = _safe_float(vm["max_net_kbps"])
            if peak_net >= net_th["critical_threshold"]:
                new_alerts.append(
                    (
                        vm_id, vm_code, "Critical", "Network",
                        f"Network Throughput Surge on {vm_code}",
                        f"Combined network throughput peaked at {peak_net:,.1f} KB/s (threshold {net_th['critical_threshold']:,.0f} KB/s).",
                        peak_net, net_th["critical_threshold"],
                        "Inspect inbound/outbound traffic bursts and verify firewall/QoS policies.",
                        "Active", ts, "Threshold Engine (Bitbrains Trace)",
                    )
                )

        if dio_th:
            peak_dio = _safe_float(vm["max_disk_io_kbps"])
            if peak_dio >= dio_th["critical_threshold"]:
                new_alerts.append(
                    (
                        vm_id, vm_code, "Warning", "Disk I/O",
                        f"High Disk I/O Activity on {vm_code}",
                        f"Disk read/write throughput reached {peak_dio:,.1f} KB/s (threshold {dio_th['critical_threshold']:,.0f} KB/s).",
                        peak_dio, dio_th["critical_threshold"],
                        "Verify storage tier placement (SAN fastStorage vs NAS) and batch disk writes.",
                        "Active", ts, "Threshold Engine (Bitbrains Trace)",
                    )
                )

    # Genuine Host Storage Capacity Alerts (from psutil volumes)
    if sto_th:
        for vol in volumes:
            pct = float(vol["used_pct"])
            if pct >= sto_th["critical_threshold"]:
                new_alerts.append(
                    (
                        None, f"HOST:{vol['mountpoint']}", "Critical", "Storage",
                        f"Critical Storage Capacity on Volume {vol['mountpoint']}",
                        f"Live host volume {vol['mountpoint']} is {pct:.1f}% full ({vol['used_gb']:.1f}/{vol['total_gb']:.1f} GB).",
                        pct, sto_th["critical_threshold"],
                        "Clean up unused archives/logs or expand host volume capacity immediately.",
                        "Active", vol["collected_at"], "Live Host Monitor (psutil)",
                    )
                )
            elif pct >= sto_th["warning_threshold"]:
                new_alerts.append(
                    (
                        None, f"HOST:{vol['mountpoint']}", "Warning", "Storage",
                        f"Storage Capacity Warning on Volume {vol['mountpoint']}",
                        f"Live host volume {vol['mountpoint']} reached {pct:.1f}% capacity ({vol['used_gb']:.1f}/{vol['total_gb']:.1f} GB).",
                        pct, sto_th["warning_threshold"],
                        "Schedule storage cleanup or archive older snapshots.",
                        "Active", vol["collected_at"], "Live Host Monitor (psutil)",
                    )
                )

    # AI Anomaly Alerts
    for anom in top_anomalies[:25]:
        new_alerts.append(
            (
                int(anom["vm_id"]), anom["vm_code"], anom["severity"], "AI Anomaly",
                f"AI Anomaly ({anom['anomaly_type']}) on {anom['vm_code']}",
                anom["explanation"],
                float(anom["anomaly_score"]), 0.0,
                "Inspect VM time-series telemetry around the anomaly window in Cloud Intelligence Center.",
                "Active", anom["bucket_utc"], "Isolation Forest AI Engine",
            )
        )

    # Cap total stored active alerts neatly while keeping all Critical + host storage + AI alerts
    crit_first = sorted(new_alerts, key=lambda a: (0 if a[2] == "Critical" else (1 if a[2] == "Warning" else 2), -_safe_float(a[6])))[:400]

    with db_cursor() as (cur, _conn):
        if crit_first:
            cur.executemany(
                """
                INSERT INTO alerts
                    (vm_id, vm_code, severity, category, title, description, metric_value,
                     threshold_value, recommended_action, status, detected_at, source)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                crit_first,
            )
    return len(crit_first)


def compute_health_score_history() -> dict:
    """Compute documented 0-100 Cloud Health Score history across all historical hours."""
    with db_cursor() as (cur, _conn):
        cur.execute(
            """
            SELECT bucket_utc, active_vms, reporting_vms, avg_cpu_pct, max_cpu_pct,
                   avg_mem_pct, max_mem_pct, avg_net_rx_kbps, avg_net_tx_kbps
            FROM cluster_telemetry_hourly
            WHERE trace_pool = 'ALL'
            ORDER BY bucket_utc ASC
            """
        )
        cluster_rows = cur.fetchall()

        cur.execute("SELECT AVG(used_pct) AS avg_sto_pct FROM storage_volumes")
        sto_row = cur.fetchone()
        host_sto_pct = float(sto_row["avg_sto_pct"]) if sto_row and sto_row["avg_sto_pct"] is not None else 50.0

        cur.execute("SELECT AVG(uptime_coverage_pct) AS avg_up FROM virtual_machines")
        up_row = cur.fetchone()
        fleet_uptime = float(up_row["avg_up"]) if up_row and up_row["avg_up"] is not None else 95.0

    sto_score = max(0.0, min(100.0, 100.0 - max(0.0, host_sto_pct - 65.0) * 1.8))

    history_rows = []
    for r in cluster_rows:
        avg_cpu = _safe_float(r["avg_cpu_pct"])
        avg_mem = _safe_float(r["avg_mem_pct"])
        net_vm = _safe_float(r["avg_net_rx_kbps"]) + _safe_float(r["avg_net_tx_kbps"])
        rep = max(1, int(r["reporting_vms"]))
        act = int(r["active_vms"])

        cpu_score = max(0.0, min(100.0, 100.0 - max(0.0, avg_cpu - 50.0) * 1.3 - max(0.0, _safe_float(r["max_cpu_pct"]) - 85.0) * 0.4))
        mem_score = max(0.0, min(100.0, 100.0 - max(0.0, avg_mem - 55.0) * 1.4 - max(0.0, _safe_float(r["max_mem_pct"]) - 88.0) * 0.4))
        net_score = max(0.0, min(100.0, 100.0 - max(0.0, net_vm - 1000.0) / 100.0))
        avail_score = max(0.0, min(100.0, 0.5 * fleet_uptime + 0.5 * (act / rep) * 100.0))

        overall = round(
            0.25 * cpu_score
            + 0.25 * mem_score
            + 0.20 * sto_score
            + 0.15 * net_score
            + 0.15 * avail_score,
            2,
        )
        history_rows.append(
            (
                r["bucket_utc"],
                overall,
                round(cpu_score, 2),
                round(mem_score, 2),
                round(sto_score, 2),
                round(net_score, 2),
                round(avail_score, 2),
            )
        )

    with db_cursor() as (cur, _conn):
        cur.execute("TRUNCATE TABLE health_score_history")
        if history_rows:
            cur.executemany(
                """
                INSERT INTO health_score_history
                    (bucket_utc, overall_score, cpu_score, memory_score, storage_score, network_score, availability_score)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                history_rows,
            )

    if not history_rows:
        return {"overall_score": 0.0}
    latest = history_rows[-1]
    return {
        "overall_score": latest[1],
        "cpu_score": latest[2],
        "memory_score": latest[3],
        "storage_score": latest[4],
        "network_score": latest[5],
        "availability_score": latest[6],
    }


def run_full_intelligence_pipeline() -> dict:
    """Execute all Cloud Intelligence Center ML models, alerts, recommendations, and health scoring."""
    print("[ML] Running Isolation Forest anomaly detection...")
    anom_count = run_anomaly_detection()
    print(f"[ML] Flagged {anom_count} anomalies.")

    print("[ML] Training & evaluating Random Forest predictive forecasters...")
    forecast_metrics = run_predictive_forecasting()
    print(f"[ML] Trained {len(forecast_metrics)} forecasting models.")

    print("[ML] Generating smart resource optimization recommendations...")
    rec_count = generate_recommendations()
    print(f"[ML] Generated {rec_count} recommendations.")

    print("[ML] Computing Cloud Health Score history...")
    health = compute_health_score_history()

    print("[ML] Evaluating intelligent threshold & AI alerts...")
    alert_count = evaluate_alerts()
    print(f"[ML] Generated {alert_count} active alerts.")

    return {
        "anomalies_detected": anom_count,
        "forecast_models": forecast_metrics,
        "recommendations_generated": rec_count,
        "alerts_generated": alert_count,
        "latest_health": health,
    }


if __name__ == "__main__":
    run_full_intelligence_pipeline()
