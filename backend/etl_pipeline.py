"""Complete chunked ETL pipeline for Bitbrains GWA-T-12 -> Processed Parquet -> MySQL."""

import csv
import glob
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from backend.config import Config
from backend.db import db_cursor, init_database
from backend.host_collector import persist_host_collection

RAW_COLUMN_NAMES = [
    "ts_epoch",
    "cpu_cores",
    "cpu_capacity_mhz",
    "cpu_usage_mhz",
    "cpu_usage_pct",
    "mem_capacity_kb",
    "mem_usage_kb",
    "disk_read_kbps",
    "disk_write_kbps",
    "net_rx_kbps",
    "net_tx_kbps",
]

PARQUET_SCHEMA = pa.schema(
    [
        ("vm_id", pa.uint16()),
        ("ts_epoch", pa.uint32()),
        ("ts_utc", pa.timestamp("s")),
        ("trace_month", pa.string()),
        ("cpu_cores", pa.uint8()),
        ("cpu_capacity_mhz", pa.float32()),
        ("cpu_usage_mhz", pa.float32()),
        ("cpu_usage_pct", pa.float32()),
        ("mem_capacity_kb", pa.float64()),
        ("mem_usage_kb", pa.float64()),
        ("mem_usage_pct", pa.float32()),
        ("disk_read_kbps", pa.float32()),
        ("disk_write_kbps", pa.float32()),
        ("net_rx_kbps", pa.float32()),
        ("net_tx_kbps", pa.float32()),
    ]
)


def _natural_num(filename: str) -> int:
    match = re.search(r"(\d+)", filename)
    return int(match.group(1)) if match else 0


def discover_vm_files(extracted_dir: Path) -> list[dict]:
    """Discover all 2,750 Bitbrains CSV files and group them into 1,750 unique VMs."""
    vm_entries: list[dict] = []
    vm_id_counter = 1

    # 1. fastStorage/2013-8/*.csv -> 1,250 VMs
    fs_dir = extracted_dir / "fastStorage" / "2013-8"
    if not fs_dir.exists():
        raise FileNotFoundError(f"Missing fastStorage directory: {fs_dir}")
    fs_files = sorted(fs_dir.glob("*.csv"), key=lambda p: _natural_num(p.name))
    for p in fs_files:
        num = _natural_num(p.name)
        vm_entries.append(
            {
                "vm_id": vm_id_counter,
                "vm_code": f"fs-{num:04d}",
                "trace_pool": "fastStorage",
                "storage_tier": "SAN (fastStorage)",
                "original_file": p.name,
                "files": [("2013-08", p)],
            }
        )
        vm_id_counter += 1

    # 2. rnd/2013-{7,8,9}/*.csv -> 500 VMs across 3 months
    rnd_root = extracted_dir / "rnd"
    if not rnd_root.exists():
        raise FileNotFoundError(f"Missing rnd directory: {rnd_root}")
    month_dirs = sorted([d for d in rnd_root.iterdir() if d.is_dir()], key=lambda d: d.name)
    rnd_by_name: dict[str, list[tuple[str, Path]]] = {}
    for mdir in month_dirs:
        m_label = mdir.name
        if re.match(r"^\d{4}-\d$", m_label):
            parts = m_label.split("-")
            m_label = f"{parts[0]}-{int(parts[1]):02d}"
        for p in mdir.glob("*.csv"):
            rnd_by_name.setdefault(p.name, []).append((m_label, p))

    for fname in sorted(rnd_by_name.keys(), key=_natural_num):
        num = _natural_num(fname)
        files_sorted = sorted(rnd_by_name[fname], key=lambda x: x[0])
        vm_entries.append(
            {
                "vm_id": vm_id_counter,
                "vm_code": f"rnd-{num:04d}",
                "trace_pool": "rnd",
                "storage_tier": "SAN/NAS Mixed (rnd)",
                "original_file": fname,
                "files": files_sorted,
            }
        )
        vm_id_counter += 1

    return vm_entries


def _compute_vm_health_and_risk(
    avg_cpu: float | None,
    max_cpu: float | None,
    avg_mem: float | None,
    max_mem: float | None,
    avg_disk_io: float,
    max_net: float,
    uptime_pct: float,
    sim_avail: str,
) -> tuple[float, str, str]:
    """Compute per-VM health score (0-100), risk level, and primary bottleneck."""
    cpu_val = avg_cpu if avg_cpu is not None else 0.0
    mem_val = avg_mem if avg_mem is not None else 0.0
    cpu_peak = max_cpu if max_cpu is not None else 0.0
    mem_peak = max_mem if max_mem is not None else 0.0

    # Weighted penalties
    cpu_score = max(0.0, 100.0 - max(0.0, cpu_val - 55.0) * 1.4 - max(0.0, cpu_peak - 85.0) * 0.6)
    mem_score = max(0.0, 100.0 - max(0.0, mem_val - 60.0) * 1.5 - max(0.0, mem_peak - 90.0) * 0.7)
    net_score = max(0.0, 100.0 - max(0.0, max_net - 10000.0) / 500.0)
    avail_score = uptime_pct if sim_avail != "Offline" else min(uptime_pct, 40.0)

    health = round(0.32 * cpu_score + 0.30 * mem_score + 0.18 * net_score + 0.20 * avail_score, 2)

    bottleneck = "None"
    if cpu_peak >= 85.0 or cpu_val >= 70.0:
        bottleneck = "CPU Saturation"
    elif mem_peak >= 90.0 or mem_val >= 75.0:
        bottleneck = "Memory Pressure"
    elif avg_disk_io >= 5000.0:
        bottleneck = "High Disk I/O"
    elif max_net >= 15000.0:
        bottleneck = "Network Spike"

    if health < 55.0 or cpu_peak >= 95.0 or mem_peak >= 95.0:
        risk = "Critical"
    elif health < 72.0 or bottleneck != "None":
        risk = "High"
    elif health < 86.0 or uptime_pct < 85.0:
        risk = "Medium"
    else:
        risk = "Low"

    return health, risk, bottleneck


def run_etl(force_reload: bool = False) -> dict:
    """Execute the full chunked Bitbrains ETL pipeline and load all records into MySQL."""
    init_database()
    Config.PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    staging_dir = Config.PROCESSED_DATA_DIR / "_staging"
    staging_dir.mkdir(parents=True, exist_ok=True)

    with db_cursor() as (cur, _conn):
        cur.execute("SELECT COUNT(*) AS cnt FROM vm_telemetry_raw")
        existing_raw = cur.fetchone()["cnt"]
        cur.execute("SELECT COUNT(*) AS cnt FROM virtual_machines")
        existing_vms = cur.fetchone()["cnt"]

    if not force_reload and existing_raw > 0 and existing_vms == 1750:
        print(f"[ETL] Database already populated ({existing_vms} VMs, {existing_raw:,} raw rows). Skipping reload.")
        persist_host_collection()
        return {"status": "already_loaded", "vm_count": existing_vms, "raw_rows": existing_raw}

    print("[ETL] Discovering Bitbrains GWA-T-12 files...")
    vm_entries = discover_vm_files(Config.EXTRACTED_DATA_DIR)
    total_csv_files = sum(len(v["files"]) for v in vm_entries)
    print(f"[ETL] Discovered {len(vm_entries)} unique VMs across {total_csv_files} CSV files.")

    raw_parquet_path = Config.PROCESSED_DATA_DIR / "telemetry_processed.parquet"
    parquet_writer = pq.ParquetWriter(raw_parquet_path, PARQUET_SCHEMA, compression="snappy")

    vm_summaries: list[dict] = []
    hourly_frames: list[pd.DataFrame] = []

    raw_rows_read = 0
    processed_rows_written = 0

    staging_csv_path = staging_dir / "vm_telemetry_raw_stage.csv"
    hourly_csv_path = staging_dir / "vm_telemetry_hourly_stage.csv"
    if staging_csv_path.exists():
        staging_csv_path.unlink()
    if hourly_csv_path.exists():
        hourly_csv_path.unlink()

    stage_file = open(staging_csv_path, "w", newline="", encoding="utf-8")
    stage_writer = csv.writer(stage_file, lineterminator="\n")

    try:
        for idx, vm in enumerate(vm_entries, start=1):
            vm_id = vm["vm_id"]
            per_vm_dfs = []

            for month_label, csv_path in vm["files"]:
                # Fast C-engine read using ';' delimiter; numeric columns tolerate leading '\t'
                df = pd.read_csv(
                    csv_path,
                    sep=";",
                    header=0,
                    names=RAW_COLUMN_NAMES,
                    dtype={
                        "ts_epoch": np.int64,
                        "cpu_cores": np.float64,
                        "cpu_capacity_mhz": np.float64,
                        "cpu_usage_mhz": np.float64,
                        "cpu_usage_pct": np.float64,
                        "mem_capacity_kb": np.float64,
                        "mem_usage_kb": np.float64,
                        "disk_read_kbps": np.float64,
                        "disk_write_kbps": np.float64,
                        "net_rx_kbps": np.float64,
                        "net_tx_kbps": np.float64,
                    },
                    engine="c",
                )
                raw_rows_read += len(df)
                df["trace_month"] = month_label
                per_vm_dfs.append(df)

            vm_df = pd.concat(per_vm_dfs, ignore_index=True) if len(per_vm_dfs) > 1 else per_vm_dfs[0]
            vm_df.sort_values("ts_epoch", kind="mergesort", inplace=True)

            # Derived & cleaned metrics without dropping any observation
            vm_df["vm_id"] = np.uint16(vm_id)
            vm_df["ts_epoch"] = vm_df["ts_epoch"].clip(lower=0).astype(np.uint32)
            vm_df["ts_utc"] = pd.to_datetime(vm_df["ts_epoch"], unit="s")
            vm_df["cpu_cores"] = vm_df["cpu_cores"].fillna(0).clip(lower=0, upper=255).astype(np.uint8)

            # Calculated memory utilization % (NULL/NaN when unprovisioned mem_capacity_kb <= 0)
            mem_pct = np.where(
                vm_df["mem_capacity_kb"] > 0,
                (vm_df["mem_usage_kb"] / vm_df["mem_capacity_kb"]) * 100.0,
                np.nan,
            )
            vm_df["mem_usage_pct"] = mem_pct.astype(np.float32)

            for col in [
                "cpu_capacity_mhz",
                "cpu_usage_mhz",
                "cpu_usage_pct",
                "disk_read_kbps",
                "disk_write_kbps",
                "net_rx_kbps",
                "net_tx_kbps",
            ]:
                vm_df[col] = vm_df[col].fillna(0.0).astype(np.float32)

            # Write chunk to processed Parquet
            ordered_cols = [
                "vm_id",
                "ts_epoch",
                "ts_utc",
                "trace_month",
                "cpu_cores",
                "cpu_capacity_mhz",
                "cpu_usage_mhz",
                "cpu_usage_pct",
                "mem_capacity_kb",
                "mem_usage_kb",
                "mem_usage_pct",
                "disk_read_kbps",
                "disk_write_kbps",
                "net_rx_kbps",
                "net_tx_kbps",
            ]
            table = pa.Table.from_pandas(vm_df[ordered_cols], schema=PARQUET_SCHEMA, preserve_index=False)
            parquet_writer.write_table(table)

            # Stream chunk to MySQL LOAD DATA staging CSV (NULL represented as \N)
            out_df = vm_df[ordered_cols].copy()
            out_df["ts_utc"] = out_df["ts_utc"].dt.strftime("%Y-%m-%d %H:%M:%S")
            out_df.to_csv(stage_file, header=False, index=False, na_rep="\\N", lineterminator="\n")
            processed_rows_written += len(out_df)

            # Hourly rollup for fast interactive charting
            vm_df["bucket_utc"] = vm_df["ts_utc"].dt.floor("h")
            hourly = (
                vm_df.groupby("bucket_utc", as_index=False)
                .agg(
                    sample_count=("ts_epoch", "count"),
                    avg_cpu_pct=("cpu_usage_pct", "mean"),
                    max_cpu_pct=("cpu_usage_pct", "max"),
                    avg_cpu_mhz=("cpu_usage_mhz", "mean"),
                    avg_mem_pct=("mem_usage_pct", "mean"),
                    max_mem_pct=("mem_usage_pct", "max"),
                    avg_mem_used_kb=("mem_usage_kb", "mean"),
                    avg_mem_cap_kb=("mem_capacity_kb", "mean"),
                    avg_disk_read_kbps=("disk_read_kbps", "mean"),
                    avg_disk_write_kbps=("disk_write_kbps", "mean"),
                    avg_net_rx_kbps=("net_rx_kbps", "mean"),
                    avg_net_tx_kbps=("net_tx_kbps", "mean"),
                )
            )
            hourly.insert(0, "vm_id", vm_id)
            hourly["trace_pool"] = vm["trace_pool"]
            hourly_frames.append(hourly)

            # Per-VM summary statistics
            prov_mask = (vm_df["cpu_capacity_mhz"] > 0) & (vm_df["mem_capacity_kb"] > 0)
            obs_count = int(len(vm_df))
            active_obs = int(prov_mask.sum())
            uptime_pct = round((active_obs / obs_count) * 100.0, 2) if obs_count > 0 else 0.0

            active_df = vm_df[prov_mask] if active_obs > 0 else vm_df
            avg_cpu = float(active_df["cpu_usage_pct"].mean()) if active_obs > 0 else None
            max_cpu = float(active_df["cpu_usage_pct"].max()) if active_obs > 0 else None
            p95_cpu = float(np.percentile(active_df["cpu_usage_pct"], 95)) if active_obs > 0 else None
            valid_mem = active_df["mem_usage_pct"].dropna()
            avg_mem = float(valid_mem.mean()) if len(valid_mem) > 0 else None
            max_mem = float(valid_mem.max()) if len(valid_mem) > 0 else None

            avg_dr = float(vm_df["disk_read_kbps"].mean())
            avg_dw = float(vm_df["disk_write_kbps"].mean())
            max_dio = float((vm_df["disk_read_kbps"] + vm_df["disk_write_kbps"]).max())
            avg_nrx = float(vm_df["net_rx_kbps"].mean())
            avg_ntx = float(vm_df["net_tx_kbps"].mean())
            max_net = float((vm_df["net_rx_kbps"] + vm_df["net_tx_kbps"]).max())

            # Determine measured trace status & clearly labelled simulated availability
            tail = vm_df.tail(12)
            tail_active = int(((tail["cpu_capacity_mhz"] > 0) & (tail["mem_capacity_kb"] > 0)).sum())
            if tail_active >= 6:
                if avg_cpu is not None and avg_cpu < 1.5 and avg_nrx < 1.0 and avg_ntx < 1.0:
                    trace_status = "Idle / Low Activity"
                else:
                    trace_status = "Active in Trace"
            else:
                trace_status = "Deprovisioned / Stopped"

            if obs_count < 100 or uptime_pct < 15.0:
                sim_avail = "Unknown"
            elif tail_active >= 6:
                sim_avail = "Online"
            else:
                sim_avail = "Offline"

            med_cores = int(active_df["cpu_cores"].median()) if len(active_df) > 0 else 0
            med_cpu_mhz = float(active_df["cpu_capacity_mhz"].median()) if len(active_df) > 0 else 0.0
            med_mem_kb = float(active_df["mem_capacity_kb"].median()) if len(active_df) > 0 else 0.0

            # Simulated demo per-VM virtual disk allocation (explicitly tagged as simulated!)
            mem_gb = med_mem_kb / (1024.0 * 1024.0)
            sim_cap_gb = round(max(40.0, min(2048.0, 50.0 + mem_gb * 8.0 + (200.0 if vm["trace_pool"] == "fastStorage" else 80.0))), 1)
            io_factor = min(0.88, max(0.18, 0.28 + np.log1p(avg_dr + avg_dw) * 0.06))
            sim_used_gb = round(sim_cap_gb * io_factor, 1)

            health, risk, bottleneck = _compute_vm_health_and_risk(
                avg_cpu, max_cpu, avg_mem, max_mem, avg_dr + avg_dw, max_net, uptime_pct, sim_avail
            )

            vm_summaries.append(
                {
                    "vm_id": vm_id,
                    "vm_code": vm["vm_code"],
                    "trace_pool": vm["trace_pool"],
                    "storage_tier": vm["storage_tier"],
                    "original_file": vm["original_file"],
                    "cpu_cores": med_cores,
                    "cpu_capacity_mhz": round(med_cpu_mhz, 2),
                    "mem_capacity_kb": round(med_mem_kb, 2),
                    "first_ts": vm_df["ts_utc"].iloc[0].strftime("%Y-%m-%d %H:%M:%S"),
                    "last_ts": vm_df["ts_utc"].iloc[-1].strftime("%Y-%m-%d %H:%M:%S"),
                    "observation_count": obs_count,
                    "active_observation_count": active_obs,
                    "avg_cpu_pct": round(avg_cpu, 4) if avg_cpu is not None else None,
                    "max_cpu_pct": round(max_cpu, 4) if max_cpu is not None else None,
                    "p95_cpu_pct": round(p95_cpu, 4) if p95_cpu is not None else None,
                    "avg_mem_pct": round(avg_mem, 4) if avg_mem is not None else None,
                    "max_mem_pct": round(max_mem, 4) if max_mem is not None else None,
                    "avg_disk_read_kbps": round(avg_dr, 4),
                    "avg_disk_write_kbps": round(avg_dw, 4),
                    "max_disk_io_kbps": round(max_dio, 4),
                    "avg_net_rx_kbps": round(avg_nrx, 4),
                    "avg_net_tx_kbps": round(avg_ntx, 4),
                    "max_net_kbps": round(max_net, 4),
                    "uptime_coverage_pct": uptime_pct,
                    "measured_trace_status": trace_status,
                    "simulated_availability": sim_avail,
                    "availability_source": "Simulated Demo (Derived from Trace End State)",
                    "sim_disk_capacity_gb": sim_cap_gb,
                    "sim_disk_used_gb": sim_used_gb,
                    "health_score": health,
                    "risk_level": risk,
                    "bottleneck_type": bottleneck,
                }
            )

            if idx % 250 == 0 or idx == len(vm_entries):
                print(f"[ETL] Processed {idx}/{len(vm_entries)} VMs | rows={processed_rows_written:,}")
    finally:
        stage_file.close()
        parquet_writer.close()

    # Build processed Parquet summaries
    vm_summary_df = pd.DataFrame(vm_summaries)
    vm_summary_df.to_parquet(Config.PROCESSED_DATA_DIR / "vm_summary.parquet", index=False)

    all_hourly_df = pd.concat(hourly_frames, ignore_index=True)
    all_hourly_df.to_parquet(Config.PROCESSED_DATA_DIR / "vm_telemetry_hourly.parquet", index=False)

    # Cluster-level hourly rollups for 'ALL', 'fastStorage', 'rnd'
    def _build_cluster_rollup(df_in: pd.DataFrame, pool_label: str) -> pd.DataFrame:
        df_calc = df_in.copy()
        df_calc["is_active"] = (df_calc["avg_cpu_pct"].fillna(0) > 0) & (df_calc["avg_mem_cap_kb"] > 0)
        grouped = (
            df_calc.groupby("bucket_utc", as_index=False)
            .agg(
                active_vms=("is_active", "sum"),
                reporting_vms=("vm_id", "nunique"),
                avg_cpu_pct=("avg_cpu_pct", "mean"),
                max_cpu_pct=("max_cpu_pct", "max"),
                avg_mem_pct=("avg_mem_pct", "mean"),
                max_mem_pct=("max_mem_pct", "max"),
                total_mem_cap_gb=("avg_mem_cap_kb", lambda s: float(s.sum()) / (1024.0 * 1024.0)),
                total_mem_used_gb=("avg_mem_used_kb", lambda s: float(s.sum()) / (1024.0 * 1024.0)),
                avg_disk_read_kbps=("avg_disk_read_kbps", "mean"),
                avg_disk_write_kbps=("avg_disk_write_kbps", "mean"),
                total_net_rx_kbps=("avg_net_rx_kbps", "sum"),
                total_net_tx_kbps=("avg_net_tx_kbps", "sum"),
                avg_net_rx_kbps=("avg_net_rx_kbps", "mean"),
                avg_net_tx_kbps=("avg_net_tx_kbps", "mean"),
            )
        )
        grouped.insert(0, "trace_pool", pool_label)
        return grouped

    cluster_all = _build_cluster_rollup(all_hourly_df, "ALL")
    cluster_fs = _build_cluster_rollup(all_hourly_df[all_hourly_df["trace_pool"] == "fastStorage"], "fastStorage")
    cluster_rnd = _build_cluster_rollup(all_hourly_df[all_hourly_df["trace_pool"] == "rnd"], "rnd")
    cluster_df = pd.concat([cluster_all, cluster_fs, cluster_rnd], ignore_index=True)
    cluster_df.to_parquet(Config.PROCESSED_DATA_DIR / "cluster_telemetry_hourly.parquet", index=False)

    # Write hourly staging CSV for MySQL LOAD DATA
    hourly_cols = [
        "vm_id",
        "bucket_utc",
        "sample_count",
        "avg_cpu_pct",
        "max_cpu_pct",
        "avg_cpu_mhz",
        "avg_mem_pct",
        "max_mem_pct",
        "avg_mem_used_kb",
        "avg_mem_cap_kb",
        "avg_disk_read_kbps",
        "avg_disk_write_kbps",
        "avg_net_rx_kbps",
        "avg_net_tx_kbps",
    ]
    hourly_stage_df = all_hourly_df[hourly_cols].copy()
    hourly_stage_df["bucket_utc"] = hourly_stage_df["bucket_utc"].dt.strftime("%Y-%m-%d %H:%M:%S")
    hourly_stage_df.to_csv(hourly_csv_path, header=False, index=False, na_rep="\\N", lineterminator="\n")

    print("[ETL] Loading processed tables into MySQL...")
    with db_cursor(local_infile=True) as (cur, _conn):
        cur.execute("SET unique_checks = 0")
        cur.execute("SET foreign_key_checks = 0")
        cur.execute("TRUNCATE TABLE vm_telemetry_raw")
        cur.execute("TRUNCATE TABLE vm_telemetry_hourly")
        cur.execute("TRUNCATE TABLE cluster_telemetry_hourly")
        cur.execute("TRUNCATE TABLE virtual_machines")

        # 1. Batch insert 1,750 VMs
        vm_cols = list(vm_summary_df.columns)
        placeholders = ", ".join(["%s"] * len(vm_cols))
        col_list = ", ".join(vm_cols)
        vm_records = [
            tuple(None if pd.isna(v) else v for v in row)
            for row in vm_summary_df.itertuples(index=False, name=None)
        ]
        cur.executemany(f"INSERT INTO virtual_machines ({col_list}) VALUES ({placeholders})", vm_records)

        # 2. Batch insert cluster_telemetry_hourly
        c_df = cluster_df.copy()
        c_df["bucket_utc"] = c_df["bucket_utc"].dt.strftime("%Y-%m-%d %H:%M:%S")
        c_cols = list(c_df.columns)
        c_ph = ", ".join(["%s"] * len(c_cols))
        c_records = [
            tuple(None if pd.isna(v) else v for v in row)
            for row in c_df.itertuples(index=False, name=None)
        ]
        cur.executemany(f"INSERT INTO cluster_telemetry_hourly ({', '.join(c_cols)}) VALUES ({c_ph})", c_records)

        # 3. Bulk load vm_telemetry_hourly via LOAD DATA LOCAL INFILE
        h_path_sql = str(hourly_csv_path).replace("\\", "/")
        cur.execute(
            f"""
            LOAD DATA LOCAL INFILE '{h_path_sql}'
            INTO TABLE vm_telemetry_hourly
            FIELDS TERMINATED BY ','
            LINES TERMINATED BY '\\n'
            (vm_id, bucket_utc, sample_count, avg_cpu_pct, max_cpu_pct, avg_cpu_mhz,
             avg_mem_pct, max_mem_pct, avg_mem_used_kb, avg_mem_cap_kb,
             avg_disk_read_kbps, avg_disk_write_kbps, avg_net_rx_kbps, avg_net_tx_kbps)
            """
        )

        # 4. Bulk load ALL 23.7M rows into vm_telemetry_raw via LOAD DATA LOCAL INFILE
        r_path_sql = str(staging_csv_path).replace("\\", "/")
        print("[ETL] Bulk loading vm_telemetry_raw into MySQL (23.7M rows)...")
        cur.execute(
            f"""
            LOAD DATA LOCAL INFILE '{r_path_sql}'
            INTO TABLE vm_telemetry_raw
            FIELDS TERMINATED BY ','
            LINES TERMINATED BY '\\n'
            (vm_id, ts_epoch, ts_utc, trace_month, cpu_cores, cpu_capacity_mhz, cpu_usage_mhz,
             cpu_usage_pct, mem_capacity_kb, mem_usage_kb, mem_usage_pct,
             disk_read_kbps, disk_write_kbps, net_rx_kbps, net_tx_kbps)
            """
        )

        cur.execute("SET unique_checks = 1")
        cur.execute("SET foreign_key_checks = 1")

        # Verify exact counts
        cur.execute("SELECT COUNT(*) AS cnt FROM vm_telemetry_raw")
        mysql_raw_count = int(cur.fetchone()["cnt"])
        cur.execute("SELECT COUNT(*) AS cnt FROM vm_telemetry_hourly")
        mysql_hourly_count = int(cur.fetchone()["cnt"])
        cur.execute("SELECT COUNT(*) AS cnt FROM virtual_machines")
        mysql_vm_count = int(cur.fetchone()["cnt"])

        verified = (raw_rows_read == processed_rows_written == mysql_raw_count)
        status_str = "VERIFIED" if verified else "COUNT_MISMATCH"
        notes = (
            f"Loaded {total_csv_files} CSV files ({mysql_vm_count} unique VMs). "
            f"Raw={raw_rows_read:,}, Parquet={processed_rows_written:,}, MySQL={mysql_raw_count:,}."
        )
        cur.execute(
            """
            INSERT INTO etl_audit_log
                (run_at, archive_files_count, csv_files_count, raw_rows_read, processed_rows_written,
                 mysql_raw_rows_loaded, mysql_hourly_rows_loaded, vm_count, status, notes)
            VALUES (NOW(), %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                len(list(Config.RAW_DATA_DIR.glob("*.zip"))),
                total_csv_files,
                raw_rows_read,
                processed_rows_written,
                mysql_raw_count,
                mysql_hourly_count,
                mysql_vm_count,
                status_str,
                notes,
            ),
        )

    # Clean up transient staging CSVs (processed Parquet remains preserved in processed/)
    if staging_csv_path.exists():
        staging_csv_path.unlink()
    if hourly_csv_path.exists():
        hourly_csv_path.unlink()

    # Collect initial genuine local storage metrics
    persist_host_collection()

    manifest = {
        "completed_at_utc": datetime.now(timezone.utc).isoformat(),
        "csv_files_count": total_csv_files,
        "vm_count": mysql_vm_count,
        "raw_rows_read": raw_rows_read,
        "processed_rows_written": processed_rows_written,
        "mysql_raw_rows_loaded": mysql_raw_count,
        "mysql_hourly_rows_loaded": mysql_hourly_count,
        "verified_exact_match": verified,
    }
    with open(Config.PROCESSED_DATA_DIR / "etl_manifest.json", "w", encoding="utf-8") as mf:
        json.dump(manifest, mf, indent=2)

    print(f"[ETL] Finished! {notes}")
    return manifest


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Run Bitbrains GWA-T-12 ETL pipeline")
    parser.add_argument("--force", action="store_true", help="Reload even if data already exists")
    args = parser.parse_args()
    run_etl(force_reload=args.force)
