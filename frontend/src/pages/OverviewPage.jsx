import React, { useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Cpu,
  HardDrive,
  HeartPulse,
  MemoryStick,
  Server,
  ShieldCheck,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../api'
import {
  ChartCard,
  ErrorState,
  KpiCard,
  LoadingState,
  ProvenanceBadge,
  StatusBadge,
  formatShortTime,
} from '../components/UiPrimitives'

const TOOLTIP_STYLE = {
  backgroundColor: '#0c1324',
  border: '1px solid rgba(148,163,184,0.2)',
  borderRadius: '12px',
  fontSize: '12px',
  color: '#e2e8f0',
}

export default function OverviewPage({ pool, startDate, endDate, refreshTick, onNavigate }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [granularity, setGranularity] = useState('daily')

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const params = { pool, granularity }
      if (startDate) params.start = startDate
      if (endDate) params.end = endDate
      const res = await api.overview(params)
      setData(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [pool, startDate, endDate, granularity, refreshTick])

  if (loading && !data) return <LoadingState />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!data) return null

  const { kpis, timeseries, pool_comparison, storage_volumes, recent_alerts } = data

  const statusPie = [
    { name: 'Online (Sim. Demo)', value: Number(kpis.online_vms || 0), color: '#10b981' },
    { name: 'Offline (Sim. Demo)', value: Number(kpis.offline_vms || 0), color: '#f43f5e' },
    { name: 'Unknown (Sim. Demo)', value: Number(kpis.unknown_vms || 0), color: '#64748b' },
  ].filter((d) => d.value > 0)

  const chartSeries = (timeseries || []).map((r) => ({
    ...r,
    label: formatShortTime(r.bucket),
    avg_cpu_pct: Number(Number(r.avg_cpu_pct || 0).toFixed(2)),
    max_cpu_pct: Number(Number(r.max_cpu_pct || 0).toFixed(2)),
    avg_mem_pct: Number(Number(r.avg_mem_pct || 0).toFixed(2)),
    avg_net_rx_kbps: Number(Number(r.avg_net_rx_kbps || 0).toFixed(2)),
    avg_net_tx_kbps: Number(Number(r.avg_net_tx_kbps || 0).toFixed(2)),
  }))

  return (
    <div className="space-y-6">
      {/* Data Provenance Banner */}
      <div className="glass-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-cyan-500/20">
        <div className="flex items-center gap-3 text-xs text-slate-300">
          <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>
            <strong className="text-white">Historical-Data Monitoring (Bitbrains GWA-T-12):</strong> 1,750 VMs processed from complete traces. Storage capacity reflects genuine live host volumes (<code className="text-emerald-300">psutil</code>); VM Online/Offline badges reflect simulated demo status derived from trace end-state.
          </span>
        </div>
        <div className="flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-slate-800">
          {['hourly', 'daily'].map((g) => (
            <button
              key={g}
              onClick={() => setGranularity(g)}
              className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition ${
                granularity === g ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/30' : 'text-slate-400 hover:text-white'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {/* 9 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <KpiCard
          title="Total Virtual Machines"
          value={Number(kpis.total_vms || 0).toLocaleString()}
          subtitle={`Active in trace: ${Number(kpis.active_trace_vms || 0).toLocaleString()} | Inactive: ${Number(kpis.inactive_trace_vms || 0).toLocaleString()}`}
          icon={Server}
          gradient="from-blue-500 to-indigo-600"
          provenance="bitbrains"
        />
        <KpiCard
          title="Active / Online VMs"
          value={Number(kpis.online_vms || 0).toLocaleString()}
          subtitle={`Offline: ${Number(kpis.offline_vms || 0).toLocaleString()} | Unknown: ${Number(kpis.unknown_vms || 0).toLocaleString()}`}
          icon={Activity}
          gradient="from-emerald-500 to-teal-600"
          provenance="simulated"
        />
        <KpiCard
          title="Inactive VMs (Trace End)"
          value={Number(kpis.inactive_trace_vms || 0).toLocaleString()}
          subtitle="Idle or deprovisioned at final trace window"
          icon={AlertTriangle}
          gradient="from-rose-500 to-orange-600"
          provenance="calculated"
        />
        <KpiCard
          title="Average CPU Utilization"
          value={`${Number(kpis.avg_cpu_pct || 0).toFixed(2)}%`}
          subtitle={`Fleet peak burst: ${Number(kpis.max_cpu_pct || 0).toFixed(1)}%`}
          icon={Cpu}
          gradient="from-cyan-500 to-blue-600"
          provenance="bitbrains"
        />
        <KpiCard
          title="Average Memory Utilization"
          value={`${Number(kpis.avg_mem_pct || 0).toFixed(2)}%`}
          subtitle={`Peak VM consumption: ${Number(kpis.max_mem_pct || 0).toFixed(1)}%`}
          icon={MemoryStick}
          gradient="from-purple-500 to-indigo-600"
          provenance="calculated"
        />
        <KpiCard
          title="Host Storage Utilization"
          value={`${Number(kpis.storage_used_pct || 0).toFixed(1)}%`}
          subtitle={`${Number(kpis.storage_used_gb || 0).toFixed(1)} GB / ${Number(kpis.storage_total_gb || 0).toFixed(1)} GB`}
          icon={HardDrive}
          gradient="from-emerald-500 to-cyan-600"
          provenance="live"
        />
        <KpiCard
          title="Incoming Network Traffic"
          value={`${Number(kpis.avg_net_rx_kbps || 0).toFixed(1)} KB/s`}
          subtitle={`Fleet sum avg: ${(Number(kpis.total_net_rx_kbps || 0) / 1024).toFixed(1)} MB/s`}
          icon={ArrowDownLeft}
          gradient="from-sky-500 to-cyan-600"
          provenance="bitbrains"
        />
        <KpiCard
          title="Outgoing Network Traffic"
          value={`${Number(kpis.avg_net_tx_kbps || 0).toFixed(1)} KB/s`}
          subtitle={`Fleet sum avg: ${(Number(kpis.total_net_tx_kbps || 0) / 1024).toFixed(1)} MB/s`}
          icon={ArrowUpRight}
          gradient="from-violet-500 to-purple-600"
          provenance="bitbrains"
        />
        <KpiCard
          title="Infrastructure Health Score"
          value={`${Number(kpis.health_score || 0).toFixed(1)} / 100`}
          subtitle="Weighted CPU, Memory, Storage, Net & Uptime"
          icon={HeartPulse}
          gradient="from-cyan-500 via-purple-500 to-pink-500"
          provenance="ml"
        />
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard
          title="CPU Usage Trend"
          subtitle="Fleet average & peak CPU utilization across Bitbrains trace"
          provenance="bitbrains"
        >
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={chartSeries}>
              <defs>
                <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="avg_cpu_pct" name="Avg CPU %" stroke="#06b6d4" fill="url(#cpuGrad)" strokeWidth={2} />
              <Line type="monotone" dataKey="max_cpu_pct" name="Peak CPU %" stroke="#f43f5e" dot={false} strokeWidth={1.5} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Memory Usage Trend"
          subtitle="Calculated fleet memory utilization percentage over time"
          provenance="calculated"
        >
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={chartSeries}>
              <defs>
                <linearGradient id="memGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#a855f7" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="avg_mem_pct" name="Avg Memory %" stroke="#a855f7" fill="url(#memGrad)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Network Traffic Trend (Rx vs Tx)"
          subtitle="Mean per-VM incoming & outgoing throughput (KB/s)"
          provenance="bitbrains"
        >
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="avg_net_rx_kbps" name="Incoming Rx (KB/s)" stroke="#38bdf8" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="avg_net_tx_kbps" name="Outgoing Tx (KB/s)" stroke="#c084fc" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Genuine Host Storage Volumes"
          subtitle="Real physical disk capacity & consumption collected via psutil"
          provenance="live"
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={storage_volumes} layout="vertical" margin={{ left: 10, right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 11 }} unit=" GB" />
              <YAxis type="category" dataKey="mountpoint" tick={{ fill: '#e2e8f0', fontSize: 12 }} width={60} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="used_gb" name="Used (GB)" stackId="a" fill="#06b6d4" radius={[0, 0, 0, 0]} />
              <Bar dataKey="free_gb" name="Available (GB)" stackId="a" fill="#1e293b" radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Bottom Row: VM Status Distribution + Resource Performance Overview + Recent Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="VM Status Distribution" subtitle="Simulated availability mapped from trace state" provenance="simulated">
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie data={statusPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={55} outerRadius={85} paddingAngle={4}>
                {statusPie.map((entry, idx) => (
                  <Cell key={idx} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Resource Pool Performance" subtitle="fastStorage (SAN) vs rnd (SAN/NAS) averages" provenance="bitbrains">
          <div className="space-y-4 pt-2">
            {(pool_comparison || []).map((p) => (
              <div key={p.trace_pool} className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">{p.trace_pool}</span>
                  <span className="text-xs font-mono text-cyan-300">{p.vm_count} VMs</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
                  <div>Avg CPU: <span className="font-mono text-white">{Number(p.avg_cpu_pct || 0).toFixed(2)}%</span></div>
                  <div>Avg Mem: <span className="font-mono text-white">{Number(p.avg_mem_pct || 0).toFixed(2)}%</span></div>
                  <div>Disk I/O: <span className="font-mono text-white">{Number(p.avg_disk_io_kbps || 0).toFixed(1)} KB/s</span></div>
                  <div>Health: <span className="font-mono text-emerald-300">{Number(p.avg_health || 0).toFixed(1)}</span></div>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>

        <ChartCard
          title="Recent Alerts"
          subtitle="Latest threshold & Isolation Forest alerts"
          action={
            <button
              onClick={() => onNavigate('alerts')}
              className="text-xs text-cyan-400 hover:text-cyan-300 font-medium"
            >
              View all →
            </button>
          }
        >
          <div className="space-y-2.5 max-h-[250px] overflow-y-auto pr-1">
            {(recent_alerts || []).map((a) => (
              <div key={a.id} className="rounded-xl bg-slate-900/70 border border-slate-800/80 p-3 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white truncate">{a.title}</span>
                  <StatusBadge status={a.severity} />
                </div>
                <p className="text-[11px] text-slate-400 line-clamp-2">{a.description}</p>
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span className="font-mono">{a.vm_code}</span>
                  <span>{a.source}</span>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>
    </div>
  )
}
