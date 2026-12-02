"""CSV and PDF Report Generator for Cloud Resource Monitoring Dashboard."""

import csv
import io
from datetime import datetime, timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def build_csv_report(rows: list[dict], fieldnames: list[str]) -> bytes:
    """Serialize report rows into UTF-8 CSV bytes."""
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore")
    writer.writeheader()
    for r in rows:
        writer.writerow(r)
    return buf.getvalue().encode("utf-8")


def build_pdf_health_report(
    overview: dict,
    health: dict,
    top_vms: list[dict],
    alerts: list[dict],
    recommendations: list[dict],
    storage_volumes: list[dict],
) -> bytes:
    """Generate a structured PDF Cloud Health & Performance Report via ReportLab."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = getSampleStyleSheet()
    story = []

    story.append(Paragraph("Cloud Resource Monitoring Dashboard — Executive Health Report", styles["Title"]))
    story.append(
        Paragraph(
            f"Generated UTC: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')} | "
            f"Dataset: Bitbrains GWA-T-12 (Historical Trace) + Live Host Storage (psutil)",
            styles["Normal"],
        )
    )
    story.append(Spacer(1, 14))

    # Fleet KPIs
    story.append(Paragraph("1. Infrastructure Overview & Cloud Health Score", styles["Heading2"]))
    kpi_data = [
        ["Metric", "Value", "Metric", "Value"],
        ["Total VMs", str(overview.get("total_vms", 0)), "Cloud Health Score", f"{health.get('overall_score', 0):.1f} / 100"],
        ["Online (Sim. Demo)", str(overview.get("online_vms", 0)), "Avg CPU Utilization", f"{overview.get('avg_cpu_pct', 0):.2f}%"],
        ["Offline (Sim. Demo)", str(overview.get("offline_vms", 0)), "Avg Memory Utilization", f"{overview.get('avg_mem_pct', 0):.2f}%"],
        ["Host Storage Used", f"{overview.get('storage_used_pct', 0):.1f}%", "Avg Net Rx / Tx", f"{overview.get('avg_net_rx_kbps', 0):.1f} / {overview.get('avg_net_tx_kbps', 0):.1f} KB/s"],
    ]
    t_kpi = Table(kpi_data, colWidths=[125, 115, 135, 145])
    t_kpi.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(t_kpi)
    story.append(Spacer(1, 14))

    # Storage Volumes
    story.append(Paragraph("2. Genuine Host Storage Volumes (psutil)", styles["Heading2"]))
    sto_data = [["Mountpoint", "FS Type", "Total (GB)", "Used (GB)", "Free (GB)", "Used %"]]
    for v in storage_volumes:
        sto_data.append(
            [
                str(v.get("mountpoint", "")),
                str(v.get("fstype", "")),
                f"{float(v.get('total_gb', 0)):.1f}",
                f"{float(v.get('used_gb', 0)):.1f}",
                f"{float(v.get('free_gb', 0)):.1f}",
                f"{float(v.get('used_pct', 0)):.1f}%",
            ]
        )
    t_sto = Table(sto_data, colWidths=[90, 70, 90, 90, 90, 90])
    t_sto.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(t_sto)
    story.append(Spacer(1, 14))

    # Top Risky VMs
    story.append(Paragraph("3. Top High-Utilization / At-Risk Virtual Machines", styles["Heading2"]))
    vm_data = [["VM Code", "Pool", "Avg CPU %", "Max CPU %", "Avg Mem %", "Health", "Risk"]]
    for vm in top_vms[:12]:
        vm_data.append(
            [
                str(vm.get("vm_code")),
                str(vm.get("trace_pool")),
                f"{float(vm.get('avg_cpu_pct') or 0):.1f}%",
                f"{float(vm.get('max_cpu_pct') or 0):.1f}%",
                f"{float(vm.get('avg_mem_pct') or 0):.1f}%",
                f"{float(vm.get('health_score') or 0):.1f}",
                str(vm.get("risk_level")),
            ]
        )
    t_vm = Table(vm_data, colWidths=[75, 75, 70, 70, 70, 70, 90])
    t_vm.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(t_vm)
    story.append(Spacer(1, 14))

    # Recent Critical Alerts
    story.append(Paragraph("4. Recent Priority Alerts & AI Recommendations", styles["Heading2"]))
    for a in alerts[:8]:
        story.append(
            Paragraph(
                f"• [{a.get('severity')}] {a.get('title')} — {a.get('description')}",
                styles["Normal"],
            )
        )
    story.append(Spacer(1, 8))
    for r in recommendations[:6]:
        story.append(
            Paragraph(
                f"• [{r.get('priority')} | {r.get('category')}] {r.get('title')}: {r.get('recommended_action')}",
                styles["Normal"],
            )
        )

    doc.build(story)
    return buf.getvalue()
