# StratosCloud — Cloud Resource Monitoring Dashboard

A full-stack Cloud Resource Monitoring Dashboard built with **React.js + Tailwind CSS + Recharts + Lucide React** on the frontend and **Python FastAPI + SQLite** on the backend.

## Features
- **Overview Dashboard**: 8 interactive KPI cards (Total Resources, CPU %, Memory %, Storage %, Network In/Out, Availability %, Active Instances, Critical Alerts) with progress bars, health indicators, and trend deltas.
- **5 Dedicated Resource Monitoring Modules**: CPU (per-core & peak/avg trends), Memory (total/used/available), Storage (capacity & distribution doughnut/bars), Network (ingress/egress bandwidth & upload/download charts), and Cloud Availability (uptime/downtime, SLA trend, active/inactive toggle).
- **Analytics & Reports**: 6 interactive performance charts with `1h`, `24h`, `7d`, `30d` filters and **CSV Report Export**.
- **Cloud Resource Management**: Full inventory table with search, type/status filtering, sorting, provisioning new cloud resources, toggling node state, and decommissioning.
- **Intelligent Alerts**: Dynamic threshold-based alerts (`Critical`, `Warning`, `Healthy`) with acknowledgment controls and live event simulation.
- **Settings & Extensible Architecture**: Configurable alert thresholds and a `CloudMetricsProvider` abstract adapter interface ready for AWS CloudWatch, Azure Monitor, or GCP Cloud Monitoring.

## Running Locally

### Quick Start (Windows PowerShell)
```powershell
.\start.ps1
```

### Manual Start
1. **Backend (FastAPI + SQLite on port 8000)**:
   ```powershell
   Set-Location backend
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
   ```
2. **Frontend (Vite + React on port 5173)**:
   ```powershell
   Set-Location frontend
   npm.cmd run dev
   ```
Open http://localhost:5173 in your browser.
