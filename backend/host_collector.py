"""Legitimate live local host storage and telemetry collector via psutil."""

from datetime import datetime, timezone
import time
import psutil
from backend.db import db_cursor


def collect_storage_volumes() -> list[dict]:
    """Collect genuine storage capacity and usage from mounted local host partitions."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    volumes = []
    seen_mounts = set()
    for part in psutil.disk_partitions(all=False):
        if "cdrom" in part.opts.lower() or not part.fstype:
            continue
        if part.mountpoint in seen_mounts:
            continue
        seen_mounts.add(part.mountpoint)
        try:
            usage = psutil.disk_usage(part.mountpoint)
        except OSError:
            continue
        volumes.append(
            {
                "device_name": part.device,
                "mountpoint": part.mountpoint,
                "fstype": part.fstype,
                "total_gb": round(usage.total / (1024**3), 3),
                "used_gb": round(usage.used / (1024**3), 3),
                "free_gb": round(usage.free / (1024**3), 3),
                "used_pct": round(float(usage.percent), 2),
                "data_source": "Live Local Host (psutil)",
                "collected_at": now,
            }
        )
    return volumes


def collect_host_snapshot() -> dict:
    """Collect a genuine point-in-time live host CPU, memory, disk, and network snapshot."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    cpu_pct = float(psutil.cpu_percent(interval=0.15))
    vm = psutil.virtual_memory()
    n1 = psutil.net_io_counters()
    time.sleep(0.2)
    n2 = psutil.net_io_counters()
    net_sent_kbps = max(0.0, (n2.bytes_sent - n1.bytes_sent) / 1024.0 / 0.2)
    net_recv_kbps = max(0.0, (n2.bytes_recv - n1.bytes_recv) / 1024.0 / 0.2)

    volumes = collect_storage_volumes()
    total_gb = sum(v["total_gb"] for v in volumes)
    used_gb = sum(v["used_gb"] for v in volumes)
    disk_pct = round((used_gb / total_gb) * 100.0, 2) if total_gb > 0 else 0.0

    return {
        "collected_at": now,
        "cpu_pct": round(cpu_pct, 2),
        "mem_total_gb": round(vm.total / (1024**3), 3),
        "mem_used_gb": round(vm.used / (1024**3), 3),
        "mem_pct": round(float(vm.percent), 2),
        "net_sent_kbps": round(net_sent_kbps, 2),
        "net_recv_kbps": round(net_recv_kbps, 2),
        "disk_total_gb": round(total_gb, 3),
        "disk_used_gb": round(used_gb, 3),
        "disk_pct": disk_pct,
        "data_source": "Live Local Host (psutil)",
        "volumes": volumes,
    }


def persist_host_collection() -> dict:
    """Collect live host storage + system metrics and store in MySQL."""
    snap = collect_host_snapshot()
    volumes = snap["volumes"]
    with db_cursor() as (cur, _conn):
        for vol in volumes:
            cur.execute(
                """
                INSERT INTO storage_volumes
                    (device_name, mountpoint, fstype, total_gb, used_gb, free_gb, used_pct, data_source, collected_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    device_name = VALUES(device_name),
                    fstype = VALUES(fstype),
                    total_gb = VALUES(total_gb),
                    used_gb = VALUES(used_gb),
                    free_gb = VALUES(free_gb),
                    used_pct = VALUES(used_pct),
                    data_source = VALUES(data_source),
                    collected_at = VALUES(collected_at)
                """,
                (
                    vol["device_name"],
                    vol["mountpoint"],
                    vol["fstype"],
                    vol["total_gb"],
                    vol["used_gb"],
                    vol["free_gb"],
                    vol["used_pct"],
                    vol["data_source"],
                    vol["collected_at"],
                ),
            )
            cur.execute(
                """
                INSERT INTO storage_snapshots
                    (mountpoint, total_gb, used_gb, free_gb, used_pct, data_source, recorded_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    vol["mountpoint"],
                    vol["total_gb"],
                    vol["used_gb"],
                    vol["free_gb"],
                    vol["used_pct"],
                    vol["data_source"],
                    vol["collected_at"],
                ),
            )

        cur.execute(
            """
            INSERT INTO host_live_snapshots
                (collected_at, cpu_pct, mem_total_gb, mem_used_gb, mem_pct,
                 net_sent_kbps, net_recv_kbps, disk_total_gb, disk_used_gb, disk_pct, data_source)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                snap["collected_at"],
                snap["cpu_pct"],
                snap["mem_total_gb"],
                snap["mem_used_gb"],
                snap["mem_pct"],
                snap["net_sent_kbps"],
                snap["net_recv_kbps"],
                snap["disk_total_gb"],
                snap["disk_used_gb"],
                snap["disk_pct"],
                snap["data_source"],
            ),
        )
    return snap
