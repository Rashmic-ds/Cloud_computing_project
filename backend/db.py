"""Database connection management (MySQL local + SQLite/Blob serverless) and schema DDL."""

from contextlib import contextmanager
from datetime import datetime, timezone
import gzip
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
import threading
import pymysql
from pymysql.cursors import DictCursor
import requests
from backend.config import Config

_SQLITE_LOCK = threading.Lock()
_SQLITE_CORE_PATH = Path(tempfile.gettempdir()) / "cloud_monitor_core.sqlite"
_SQLITE_HOURLY_RECENT_PATH = Path(tempfile.gettempdir()) / "vm_hourly_recent.sqlite"
_SHARD_DIR = Path(tempfile.gettempdir()) / "cloud_monitor_shards"

_DATETIME_COLS = {
    "min_ts", "max_ts", "first_ts", "last_ts", "bucket_utc", "target_utc",
    "detected_at", "acknowledged_at", "collected_at", "recorded_at",
    "run_at", "trained_at", "created_at", "updated_at",
}


def _parse_dt(val):
    if isinstance(val, str) and len(val) == 19 and val[4] == "-" and val[10] == " ":
        try:
            return datetime.strptime(val, "%Y-%m-%d %H:%M:%S")
        except ValueError:
            return val
    return val


def _ensure_sqlite_core() -> Path:
    with _SQLITE_LOCK:
        if not _SQLITE_CORE_PATH.exists():
            src = Config.SQLITE_CORE_GZ
            if not src.exists():
                raise FileNotFoundError(f"Compressed SQLite database not found at {src}")
            tmp_part = _SQLITE_CORE_PATH.with_suffix(".sqlite.part")
            with gzip.open(src, "rb") as f_in, open(tmp_part, "wb") as f_out:
                shutil.copyfileobj(f_in, f_out)
            os.replace(tmp_part, _SQLITE_CORE_PATH)
    return _SQLITE_CORE_PATH


def _sqlite_field(val, *args):
    try:
        return args.index(val) + 1
    except ValueError:
        return len(args) + 1


def _sqlite_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _translate_mysql_to_sqlite(sql: str) -> str:
    s = sql.strip()
    s = re.sub(r"\bTRUNCATE\s+TABLE\s+", "DELETE FROM ", s, flags=re.IGNORECASE)
    s = re.sub(r"\bINSERT\s+IGNORE\s+INTO\b", "INSERT OR IGNORE INTO", s, flags=re.IGNORECASE)

    # DATE_FORMAT(DATE_SUB(col, INTERVAL WEEKDAY(col) DAY), 'fmt')
    def _repl_week(m):
        col = m.group(1).strip()
        fmt = m.group(2).replace("%%", "%")
        return f"strftime('{fmt}', date({col}, '-' || ((cast(strftime('%w', {col}) as integer) + 6) % 7) || ' days'))"

    s = re.sub(
        r"DATE_FORMAT\s*\(\s*DATE_SUB\s*\(\s*([a-zA-Z0-9_.]+)\s*,\s*INTERVAL\s+WEEKDAY\s*\(\s*[a-zA-Z0-9_.]+\s*\)\s*DAY\s*\)\s*,\s*'([^']+)'\s*\)",
        _repl_week,
        s,
        flags=re.IGNORECASE,
    )

    # DATE_FORMAT(col, 'fmt')
    def _repl_df(m):
        col = m.group(1).strip()
        fmt = m.group(2).replace("%%", "%")
        return f"strftime('{fmt}', {col})"

    s = re.sub(
        r"DATE_FORMAT\s*\(\s*([a-zA-Z0-9_.]+)\s*,\s*'([^']+)'\s*\)",
        _repl_df,
        s,
        flags=re.IGNORECASE,
    )

    # ON DUPLICATE KEY UPDATE ... -> ON CONFLICT(mountpoint) DO UPDATE SET ...
    if "ON DUPLICATE KEY UPDATE" in s.upper():
        s = re.sub(
            r"\bON\s+DUPLICATE\s+KEY\s+UPDATE\b",
            "ON CONFLICT(mountpoint) DO UPDATE SET",
            s,
            flags=re.IGNORECASE,
        )
        s = re.sub(r"VALUES\s*\(\s*([a-zA-Z0-9_]+)\s*\)", r"excluded.\1", s, flags=re.IGNORECASE)

    s = s.replace("%s", "?")
    return s


def _normalize_sqlite_params(params):
    if params is None:
        return ()
    out = []
    for p in params:
        if isinstance(p, datetime):
            out.append(p.strftime("%Y-%m-%d %H:%M:%S"))
        else:
            out.append(p)
    return tuple(out)


class SQLiteCompatCursor:
    """Pymysql-DictCursor-compatible wrapper over sqlite3.Cursor."""

    def __init__(self, conn: sqlite3.Connection):
        self._cur = conn.cursor()
        self.rowcount = 0
        self.description = None

    def execute(self, sql: str, params=None):
        translated = _translate_mysql_to_sqlite(sql)
        norm_params = _normalize_sqlite_params(params)
        self._cur.execute(translated, norm_params)
        self.rowcount = self._cur.rowcount
        self.description = self._cur.description
        return self.rowcount

    def executemany(self, sql: str, seq_of_params):
        translated = _translate_mysql_to_sqlite(sql)
        norm_seq = [_normalize_sqlite_params(p) for p in seq_of_params]
        self._cur.executemany(translated, norm_seq)
        self.rowcount = self._cur.rowcount
        return self.rowcount

    def _row_to_dict(self, row):
        if row is None:
            return None
        cols = [d[0] for d in self._cur.description]
        res = {}
        for col, val in zip(cols, row):
            res[col] = _parse_dt(val) if col in _DATETIME_COLS else val
        return res

    def fetchone(self):
        return self._row_to_dict(self._cur.fetchone())

    def fetchall(self):
        rows = self._cur.fetchall()
        if not rows or not self._cur.description:
            return []
        cols = [d[0] for d in self._cur.description]
        return [
            {col: (_parse_dt(val) if col in _DATETIME_COLS else val) for col, val in zip(cols, row)}
            for row in rows
        ]

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self._cur.close()


def get_connection(db: str | None = None, local_infile: bool = False, dict_cursor: bool = True):
    """Create a MySQL or SQLite connection depending on Config.DB_BACKEND."""
    if Config.DB_BACKEND == "sqlite":
        path = _ensure_sqlite_core()
        conn = sqlite3.connect(str(path), check_same_thread=False, timeout=30.0)
        conn.create_function("FIELD", -1, _sqlite_field)
        conn.create_function("NOW", 0, _sqlite_now)
        return conn

    return pymysql.connect(
        host=Config.DB_HOST,
        port=Config.DB_PORT,
        user=Config.DB_USER,
        password=Config.DB_PASSWORD,
        database=db if db is not None else Config.DB_NAME,
        charset="utf8mb4",
        cursorclass=DictCursor if dict_cursor else pymysql.cursors.Cursor,
        local_infile=local_infile,
        autocommit=False,
    )


@contextmanager
def db_cursor(local_infile: bool = False):
    """Context manager yielding a DictCursor-compatible cursor and handling commit/rollback."""
    conn = get_connection(local_infile=local_infile)
    try:
        if Config.DB_BACKEND == "sqlite":
            with SQLiteCompatCursor(conn) as cur:
                yield cur, conn
        else:
            with conn.cursor() as cur:
                yield cur, conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _ensure_hourly_shard(vm_id: int) -> Path | None:
    """Ensure the SQLite shard for vm_id // 100 is cached locally, downloading from Blob if configured."""
    shard_id = int(vm_id) // 100
    _SHARD_DIR.mkdir(parents=True, exist_ok=True)
    shard_path = _SHARD_DIR / f"vm_hourly_{shard_id:02d}.sqlite"
    if shard_path.exists():
        return shard_path
    if not Config.BLOB_BASE_URL:
        return None
    url = f"{Config.BLOB_BASE_URL}/vm_hourly_{shard_id:02d}.sqlite.gz"
    resp = requests.get(url, timeout=30)
    if resp.status_code != 200:
        return None
    tmp_part = shard_path.with_suffix(".sqlite.part")
    data = gzip.decompress(resp.content)
    with open(tmp_part, "wb") as f:
        f.write(data)
    os.replace(tmp_part, shard_path)
    return shard_path


def _ensure_sqlite_hourly_recent() -> Path | None:
    with _SQLITE_LOCK:
        if _SQLITE_HOURLY_RECENT_PATH.exists():
            return _SQLITE_HOURLY_RECENT_PATH
        data_dir = Config.SQLITE_CORE_GZ.parent
        parts = sorted(data_dir.glob("vm_hourly_recent.sqlite.gz.part*"))
        if not parts:
            single = data_dir / "vm_hourly_recent.sqlite.gz"
            if single.exists():
                parts = [single]
        if not parts:
            return None
        tmp_gz = _SQLITE_HOURLY_RECENT_PATH.with_suffix(".sqlite.gz.tmp")
        tmp_db = _SQLITE_HOURLY_RECENT_PATH.with_suffix(".sqlite.part")
        with open(tmp_gz, "wb") as out_gz:
            for p in parts:
                with open(p, "rb") as f_in:
                    shutil.copyfileobj(f_in, out_gz)
        with gzip.open(tmp_gz, "rb") as f_in, open(tmp_db, "wb") as f_out:
            shutil.copyfileobj(f_in, f_out)
        tmp_gz.unlink(missing_ok=True)
        os.replace(tmp_db, _SQLITE_HOURLY_RECENT_PATH)
    return _SQLITE_HOURLY_RECENT_PATH


def fetch_vm_hourly_rows(vm_id: int, start: str | None = None, end: str | None = None) -> list[dict]:
    """Fetch hourly telemetry rows for a VM from MySQL or sharded/bundled SQLite."""
    clauses = ["vm_id = %s"]
    params: list = [vm_id]
    if start:
        clauses.append("bucket_utc >= %s")
        params.append(start)
    if end:
        clauses.append("bucket_utc <= %s")
        params.append(f"{end} 23:59:59" if len(end) == 10 else end)

    sql = f"""
        SELECT DATE_FORMAT(bucket_utc, '%%Y-%%m-%%d %%H:00:00') AS bucket,
               bucket_utc,
               avg_cpu_pct, max_cpu_pct, avg_mem_pct, max_mem_pct,
               avg_disk_read_kbps, avg_disk_write_kbps,
               avg_net_rx_kbps, avg_net_tx_kbps
        FROM vm_telemetry_hourly
        WHERE {' AND '.join(clauses)}
        ORDER BY bucket_utc ASC
    """

    if Config.DB_BACKEND != "sqlite":
        with db_cursor() as (cur, _conn):
            cur.execute(sql, params)
            return cur.fetchall()

    db_path = _ensure_hourly_shard(vm_id) or _ensure_sqlite_hourly_recent()
    if not db_path:
        return []
    conn = sqlite3.connect(str(db_path), check_same_thread=False, timeout=30.0)
    try:
        with SQLiteCompatCursor(conn) as cur:
            cur.execute(sql, params)
            return cur.fetchall()
    finally:
        conn.close()


SCHEMA_DDL = [
    """
    CREATE TABLE IF NOT EXISTS virtual_machines (
        vm_id SMALLINT UNSIGNED PRIMARY KEY,
        vm_code VARCHAR(32) NOT NULL UNIQUE,
        trace_pool ENUM('fastStorage', 'rnd') NOT NULL,
        storage_tier VARCHAR(64) NOT NULL,
        original_file VARCHAR(32) NOT NULL,
        cpu_cores SMALLINT UNSIGNED NOT NULL,
        cpu_capacity_mhz DOUBLE NOT NULL,
        mem_capacity_kb DOUBLE NOT NULL,
        first_ts DATETIME NOT NULL,
        last_ts DATETIME NOT NULL,
        observation_count INT UNSIGNED NOT NULL,
        active_observation_count INT UNSIGNED NOT NULL,
        avg_cpu_pct DOUBLE NULL,
        max_cpu_pct DOUBLE NULL,
        p95_cpu_pct DOUBLE NULL,
        avg_mem_pct DOUBLE NULL,
        max_mem_pct DOUBLE NULL,
        avg_disk_read_kbps DOUBLE NOT NULL,
        avg_disk_write_kbps DOUBLE NOT NULL,
        max_disk_io_kbps DOUBLE NOT NULL,
        avg_net_rx_kbps DOUBLE NOT NULL,
        avg_net_tx_kbps DOUBLE NOT NULL,
        max_net_kbps DOUBLE NOT NULL,
        uptime_coverage_pct DOUBLE NOT NULL,
        measured_trace_status VARCHAR(48) NOT NULL,
        simulated_availability ENUM('Online', 'Offline', 'Unknown') NOT NULL,
        availability_source VARCHAR(80) NOT NULL,
        sim_disk_capacity_gb DOUBLE NOT NULL,
        sim_disk_used_gb DOUBLE NOT NULL,
        health_score DOUBLE NOT NULL,
        risk_level ENUM('Low', 'Medium', 'High', 'Critical') NOT NULL,
        bottleneck_type VARCHAR(64) NULL,
        INDEX idx_vm_pool (trace_pool),
        INDEX idx_vm_avail (simulated_availability),
        INDEX idx_vm_risk (risk_level)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS vm_telemetry_raw (
        vm_id SMALLINT UNSIGNED NOT NULL,
        ts_epoch INT UNSIGNED NOT NULL,
        ts_utc DATETIME NOT NULL,
        trace_month VARCHAR(10) NOT NULL,
        cpu_cores TINYINT UNSIGNED NOT NULL,
        cpu_capacity_mhz FLOAT NOT NULL,
        cpu_usage_mhz FLOAT NOT NULL,
        cpu_usage_pct FLOAT NOT NULL,
        mem_capacity_kb DOUBLE NOT NULL,
        mem_usage_kb DOUBLE NOT NULL,
        mem_usage_pct FLOAT NULL,
        disk_read_kbps FLOAT NOT NULL,
        disk_write_kbps FLOAT NOT NULL,
        net_rx_kbps FLOAT NOT NULL,
        net_tx_kbps FLOAT NOT NULL,
        INDEX idx_raw_vm_ts (vm_id, ts_epoch),
        INDEX idx_raw_ts (ts_epoch)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS vm_telemetry_hourly (
        vm_id SMALLINT UNSIGNED NOT NULL,
        bucket_utc DATETIME NOT NULL,
        sample_count SMALLINT UNSIGNED NOT NULL,
        avg_cpu_pct FLOAT NULL,
        max_cpu_pct FLOAT NULL,
        avg_cpu_mhz FLOAT NOT NULL,
        avg_mem_pct FLOAT NULL,
        max_mem_pct FLOAT NULL,
        avg_mem_used_kb DOUBLE NOT NULL,
        avg_mem_cap_kb DOUBLE NOT NULL,
        avg_disk_read_kbps FLOAT NOT NULL,
        avg_disk_write_kbps FLOAT NOT NULL,
        avg_net_rx_kbps FLOAT NOT NULL,
        avg_net_tx_kbps FLOAT NOT NULL,
        PRIMARY KEY (vm_id, bucket_utc),
        INDEX idx_hourly_bucket (bucket_utc)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS cluster_telemetry_hourly (
        trace_pool VARCHAR(16) NOT NULL,
        bucket_utc DATETIME NOT NULL,
        active_vms INT NOT NULL,
        reporting_vms INT NOT NULL,
        avg_cpu_pct DOUBLE NULL,
        max_cpu_pct DOUBLE NULL,
        avg_mem_pct DOUBLE NULL,
        max_mem_pct DOUBLE NULL,
        total_mem_cap_gb DOUBLE NOT NULL,
        total_mem_used_gb DOUBLE NOT NULL,
        avg_disk_read_kbps DOUBLE NOT NULL,
        avg_disk_write_kbps DOUBLE NOT NULL,
        total_net_rx_kbps DOUBLE NOT NULL,
        total_net_tx_kbps DOUBLE NOT NULL,
        avg_net_rx_kbps DOUBLE NOT NULL,
        avg_net_tx_kbps DOUBLE NOT NULL,
        PRIMARY KEY (trace_pool, bucket_utc)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS storage_volumes (
        volume_id INT AUTO_INCREMENT PRIMARY KEY,
        device_name VARCHAR(128) NOT NULL,
        mountpoint VARCHAR(128) NOT NULL UNIQUE,
        fstype VARCHAR(32) NOT NULL,
        total_gb DOUBLE NOT NULL,
        used_gb DOUBLE NOT NULL,
        free_gb DOUBLE NOT NULL,
        used_pct DOUBLE NOT NULL,
        data_source VARCHAR(80) NOT NULL,
        collected_at DATETIME NOT NULL
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS storage_snapshots (
        snapshot_id INT AUTO_INCREMENT PRIMARY KEY,
        mountpoint VARCHAR(128) NOT NULL,
        total_gb DOUBLE NOT NULL,
        used_gb DOUBLE NOT NULL,
        free_gb DOUBLE NOT NULL,
        used_pct DOUBLE NOT NULL,
        data_source VARCHAR(80) NOT NULL,
        recorded_at DATETIME NOT NULL,
        INDEX idx_snap_time (recorded_at)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS host_live_snapshots (
        id INT AUTO_INCREMENT PRIMARY KEY,
        collected_at DATETIME NOT NULL,
        cpu_pct DOUBLE NOT NULL,
        mem_total_gb DOUBLE NOT NULL,
        mem_used_gb DOUBLE NOT NULL,
        mem_pct DOUBLE NOT NULL,
        net_sent_kbps DOUBLE NOT NULL,
        net_recv_kbps DOUBLE NOT NULL,
        disk_total_gb DOUBLE NOT NULL,
        disk_used_gb DOUBLE NOT NULL,
        disk_pct DOUBLE NOT NULL,
        data_source VARCHAR(80) NOT NULL,
        INDEX idx_host_snap_ts (collected_at)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS alert_thresholds (
        id INT AUTO_INCREMENT PRIMARY KEY,
        metric_name VARCHAR(48) NOT NULL UNIQUE,
        display_name VARCHAR(80) NOT NULL,
        warning_threshold DOUBLE NOT NULL,
        critical_threshold DOUBLE NOT NULL,
        unit VARCHAR(16) NOT NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        updated_at DATETIME NOT NULL
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS alerts (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        vm_id SMALLINT UNSIGNED NULL,
        vm_code VARCHAR(32) NOT NULL,
        severity ENUM('Critical', 'Warning', 'Info') NOT NULL,
        category VARCHAR(48) NOT NULL,
        title VARCHAR(160) NOT NULL,
        description TEXT NOT NULL,
        metric_value DOUBLE NULL,
        threshold_value DOUBLE NULL,
        recommended_action TEXT NOT NULL,
        status ENUM('Active', 'Acknowledged', 'Resolved') NOT NULL DEFAULT 'Active',
        detected_at DATETIME NOT NULL,
        acknowledged_at DATETIME NULL,
        source VARCHAR(80) NOT NULL,
        INDEX idx_alert_status (status, severity),
        INDEX idx_alert_vm (vm_code),
        INDEX idx_alert_time (detected_at)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS ml_anomalies (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        vm_id SMALLINT UNSIGNED NOT NULL,
        vm_code VARCHAR(32) NOT NULL,
        bucket_utc DATETIME NOT NULL,
        anomaly_score DOUBLE NOT NULL,
        is_anomaly TINYINT(1) NOT NULL,
        anomaly_type VARCHAR(64) NOT NULL,
        severity ENUM('Critical', 'Warning', 'Info') NOT NULL,
        cpu_pct DOUBLE NULL,
        mem_pct DOUBLE NULL,
        net_total_kbps DOUBLE NOT NULL,
        disk_io_kbps DOUBLE NOT NULL,
        explanation TEXT NOT NULL,
        INDEX idx_anom_vm (vm_code),
        INDEX idx_anom_sev (severity)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS ml_predictions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        scope VARCHAR(32) NOT NULL,
        metric_name VARCHAR(48) NOT NULL,
        target_utc DATETIME NOT NULL,
        predicted_value DOUBLE NOT NULL,
        lower_bound DOUBLE NOT NULL,
        upper_bound DOUBLE NOT NULL,
        model_name VARCHAR(64) NOT NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_pred_scope_metric (scope, metric_name, target_utc)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS ml_model_metrics (
        id INT AUTO_INCREMENT PRIMARY KEY,
        model_name VARCHAR(64) NOT NULL,
        target_metric VARCHAR(48) NOT NULL,
        algorithm VARCHAR(80) NOT NULL,
        mae DOUBLE NOT NULL,
        rmse DOUBLE NOT NULL,
        r2_score DOUBLE NOT NULL,
        train_samples INT NOT NULL,
        test_samples INT NOT NULL,
        notes TEXT NOT NULL,
        trained_at DATETIME NOT NULL
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS ml_recommendations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        vm_id SMALLINT UNSIGNED NOT NULL,
        vm_code VARCHAR(32) NOT NULL,
        category VARCHAR(48) NOT NULL,
        priority ENUM('Critical', 'High', 'Medium', 'Low') NOT NULL,
        title VARCHAR(160) NOT NULL,
        rationale TEXT NOT NULL,
        recommended_action TEXT NOT NULL,
        potential_savings_pct DOUBLE NOT NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_rec_prio (priority)
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS health_score_history (
        bucket_utc DATETIME PRIMARY KEY,
        overall_score DOUBLE NOT NULL,
        cpu_score DOUBLE NOT NULL,
        memory_score DOUBLE NOT NULL,
        storage_score DOUBLE NOT NULL,
        network_score DOUBLE NOT NULL,
        availability_score DOUBLE NOT NULL
    ) ENGINE=InnoDB
    """,
    """
    CREATE TABLE IF NOT EXISTS etl_audit_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        run_at DATETIME NOT NULL,
        archive_files_count INT NOT NULL,
        csv_files_count INT NOT NULL,
        raw_rows_read BIGINT NOT NULL,
        processed_rows_written BIGINT NOT NULL,
        mysql_raw_rows_loaded BIGINT NOT NULL,
        mysql_hourly_rows_loaded BIGINT NOT NULL,
        vm_count INT NOT NULL,
        status VARCHAR(32) NOT NULL,
        notes TEXT NOT NULL
    ) ENGINE=InnoDB
    """,
]

DEFAULT_THRESHOLDS = [
    ("cpu_usage_pct", "CPU Utilization", 75.0, 85.0, "%"),
    ("mem_usage_pct", "Memory Utilization", 80.0, 90.0, "%"),
    ("storage_used_pct", "Host Storage Utilization", 80.0, 90.0, "%"),
    ("net_total_kbps", "Network Throughput Anomaly", 5000.0, 15000.0, "KB/s"),
    ("disk_io_kbps", "Disk I/O Throughput Spike", 10000.0, 25000.0, "KB/s"),
]


def init_database():
    """Create the MySQL database, all tables, and seed default alert thresholds."""
    root_conn = pymysql.connect(
        host=Config.DB_HOST,
        port=Config.DB_PORT,
        user=Config.DB_USER,
        password=Config.DB_PASSWORD,
        charset="utf8mb4",
        autocommit=True,
    )
    try:
        with root_conn.cursor() as cur:
            cur.execute(f"CREATE DATABASE IF NOT EXISTS `{Config.DB_NAME}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
            try:
                cur.execute("SET GLOBAL local_infile = 1")
            except Exception:
                pass
    finally:
        root_conn.close()

    with db_cursor() as (cur, _conn):
        for ddl in SCHEMA_DDL:
            cur.execute(ddl)
        for metric_name, display_name, warn_th, crit_th, unit in DEFAULT_THRESHOLDS:
            cur.execute(
                """
                INSERT IGNORE INTO alert_thresholds
                    (metric_name, display_name, warning_threshold, critical_threshold, unit, enabled, updated_at)
                VALUES (%s, %s, %s, %s, %s, 1, NOW())
                """,
                (metric_name, display_name, warn_th, crit_th, unit),
            )
