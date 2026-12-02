# Cloud Resource Monitoring Dashboard

A production-quality, full-stack cloud infrastructure monitoring and AI analytics platform built with **React.js**, **Tailwind CSS**, **Recharts**, **Python Flask**, **MySQL 8.4**, **Pandas / NumPy**, and **Scikit-learn**, powered by the **complete Bitbrains GWA-T-12 Cloud Workload Dataset** (`fastStorage` + `rnd`, 2,750 CSV files, 1,750 VMs, 23,718,528 observations) combined with **genuine live local host storage telemetry (`psutil`)**.

---

## Architecture & Project Structure

```
Cloud_Dashboard/
├── backend/
│   ├── app.py                  # Flask REST API entry point
│   ├── config.py               # Environment & MySQL configuration (.env)
│   ├── db.py                   # MySQL schema DDL, connections, threshold seeding
│   ├── etl_pipeline.py         # Chunked Pandas -> Parquet -> MySQL bulk loader + audit
│   ├── ml_engine.py            # Cloud Intelligence Center (IsolationForest, RandomForest, Health Score, Alerts)
│   ├── host_collector.py       # Genuine local host storage & system metrics via psutil
│   ├── report_generator.py     # CSV and ReportLab PDF report generation
│   └── routes/
│       ├── dashboard.py        # Overview, CPU, Memory, Storage, Network, VMs endpoints
│       ├── intelligence.py     # Cloud Intelligence Center & per-VM forecasting endpoints
│       └── management.py       # Alerts, Reports & Analytics, CSV/PDF export, Settings endpoints
├── frontend/
│   ├── src/
│   │   ├── api.js
│   │   ├── components/         # Sidebar & glassmorphism UI primitives
│   │   └── pages/              # Overview, CPU, Memory, Storage, Network, VMs, Intelligence, Alerts, Reports, Settings
│   └── package.json
├── data/
│   ├── raw/                    # Untouched official archives (gwa_t_12_fastStorage.zip, gwa_t_12_rnd.zip)
│   └── extracted/              # Extracted original CSVs (2,750 files, preserved unmodified)
├── processed/                  # Separate processed Parquet files & etl_manifest.json
├── scripts/
│   ├── start_mysql.ps1         # Launches portable MySQL 8.4 on 127.0.0.1:3306
│   └── start_app.ps1           # Runs ETL/ML checks, Flask backend, and React Vite frontend
├── requirements.txt
└── .env.example
```

---

## Dataset Provenance & Integrity

### 1. Official Bitbrains GWA-T-12 Dataset (Complete Release)
- **Source:** Grid Workloads Archive — [@Large Research Group (GWA-T-12)](https://atlarge-research.com/gwa-t-12/)
- **Archives Downloaded & Extracted:**
  - `gwa_t_12_fastStorage.zip` (1,250 VMs on fast SAN storage — `2013-08`)
  - `gwa_t_12_rnd.zip` (500 VMs on mixed SAN/NAS storage across 3 months — `2013-07`, `2013-08`, `2013-09`)
- **Total Files & Rows:** 2,750 CSV files, 1,750 unique VMs (`fs-0001`..`fs-1250`, `rnd-0001`..`rnd-0500`), **23,718,528 observations**.
- **Important Schema Discovery:** Although the CSV header labels the first column `Timestamp [ms]`, the recorded epoch integers (e.g. `1376314846`) are **Unix epoch seconds** (`2013-06-30` to `2013-09-29`). The ETL parses them accurately with `unit='s'`. Unprovisioned intervals (`capacity == 0`) are preserved and marked `NULL` for calculated utilization percentages rather than silently dropped or fabricated.

### 2. Data Source Classification (Strict No-Fabrication Policy)
| Metric Category | Provenance | Details |
| :--- | :--- | :--- |
| CPU cores, CPU MHz/%, Memory provisioned/used KB, Disk Read/Write KB/s, Network Rx/Tx KB/s | **Original Bitbrains GWA-T-12** | Directly ingested from all 2,750 CSV files into `processed/telemetry_processed.parquet` & MySQL `vm_telemetry_raw`. |
| Memory Utilization %, Hourly & Cluster Rollups, Uptime Coverage %, Cloud Health Score | **Calculated Metrics** | Deterministically computed from Bitbrains columns (`NULL` when provisioned memory is 0). |
| Total Storage Capacity (GB), Used Storage (GB), Free Storage (GB), Volume % | **Additional Collected (Live Host via `psutil`)** | Genuine NTFS/filesystem measurements collected from local mounted partitions (`storage_volumes` & `storage_snapshots`). Bitbrains Disk I/O throughput is strictly separated and never presented as storage consumption. |
| VM Online / Offline / Unknown badges & Per-VM Disk Quota GB | **Simulated Demonstration** | Bitbrains traces do not include live ICMP/agent heartbeats or VM virtual disk capacity. Availability badges are transparently mapped from each VM's trace end-state and uptime coverage, and clearly badged `Simulated Demo` in the UI. |

---

## Cloud Intelligence Center & Health Score Methodology

1. **Anomaly Detection (`IsolationForest`):** Fits a standardized multivariate Isolation Forest (`n_estimators=150`, `contamination=0.015`) across hourly `avg_cpu_pct`, `max_cpu_pct`, `avg_mem_pct`, `max_mem_pct`, `net_total_kbps`, and `disk_io_kbps` to flag CPU spikes, memory surges, network bursts, and disk I/O storms.
2. **Predictive Forecasting (`RandomForestRegressor`):** Uses cyclical hour features (`sin_hour`, `cos_hour`, `day_of_week`), lag features (`1h, 2h, 3h, 6h, 12h, 24h`), and rolling statistics (`6h, 24h`) evaluated with a strict **chronological 80/20 holdout split** reporting **MAE, RMSE, and R²** before projecting 48-hour forecasts.
3. **Cloud Health Score (0–100):**
   `Overall = 0.25 * CPU_Health + 0.25 * Memory_Health + 0.20 * Storage_Health + 0.15 * Network_Health + 0.15 * Availability_Health`

---

## Setup & Execution Instructions

### Prerequisites
- Python 3.11+ (`pip install -r requirements.txt`)
- Node.js 18+ & npm (`cd frontend && npm install`)
- MySQL 8.x running on `127.0.0.1:3306` (configured via `.env`, or run `./scripts/start_mysql.ps1` if using the local portable MySQL 8.4 setup)

### Step-by-Step Run Commands

1. **Start MySQL 8.4** (in Terminal 1):
   ```powershell
   .\scripts\start_mysql.ps1
   ```
2. **Run ETL & ML Intelligence Pipeline** (in Terminal 2):
   ```powershell
   python -m backend.etl_pipeline
   python -m backend.ml_engine
   ```
3. **Start Flask Backend API** (`http://127.0.0.1:5000`):
   ```powershell
   python -m backend.app
   ```
4. **Start React Frontend** (`http://127.0.0.1:5173`, in Terminal 3):
   ```powershell
   cd frontend
   npm.cmd run dev
   ```
   Or run `.\scripts\start_app.ps1` after MySQL is up.
