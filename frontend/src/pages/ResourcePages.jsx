import React, { useEffect, useState } from 'react'
import { Cpu, HardDrive, MemoryStick, Network, RefreshCw, AlertTriangle } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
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

export function CpuPage({ pool, startDate, endDate, refreshTick, onNavigate }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [granularity, setGranularity] = useState('hourly')

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const p = { pool, granularity }
      if (startDate) p.start = startDate
      if (endDate) p.end = endDate
      setData(await api.cpu(p))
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

  const { summary, threshold, timeseries, top_vms } = data
  const series = (timeseries || []).map((r) => ({
    ...r,
    label: formatShortTime(r.bucket),
    avg_cpu_pct: Number(Number(r.avg_cpu_pct || 0).toFixed(2)),
    max_cpu_pct: Number(Number(r.max_cpu_pct || 0).toFixed(2)),
  }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">CPU Utilization Monitoring</h2>
          <p className="text-xs text-slate-400">
            Configured Thresholds: Warning ≥ {threshold?.warning_threshold ?? 75}% | Critical ≥ {threshold?.critical_threshold ?? 85}%
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate('settings')}
            className="px-3 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-xs text-cyan-300 border border-slate-700 transition"
          >
            Configure CPU Thresholds
          </button>
          <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800">
            {['hourly', 'daily'].map((g) => (
              <button
                key={g}
                onClick={() => setGranularity(g)}
                className={`px-3 py-1 rounded-lg text-xs capitalize ${
                  granularity === g ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard title="Fleet Avg CPU" value={`${Number(summary.avg_cpu_pct || 0).toFixed(2)}%`} subtitle={`Mean P95: ${Number(summary.avg_p95_cpu_pct || 0).toFixed(2)}%`} icon={Cpu} provenance="bitbrains" />
        <KpiCard title="Fleet Peak CPU" value={`${Number(summary.max_cpu_pct || 0).toFixed(2)}%`} subtitle="Maximum recorded burst" icon={Cpu} gradient="from-rose-500 to-orange-600" provenance="bitbrains" />
        <KpiCard title="Critical CPU VMs" value={Number(summary.critical_cpu_vms || 0).toLocaleString()} subtitle={`Peak ≥ ${threshold?.critical_threshold ?? 85}%`} icon={AlertTriangle} gradient="from-rose-600 to-pink-600" provenance="calculated" />
        <KpiCard title="Warning CPU VMs" value={Number(summary.warning_cpu_vms || 0).toLocaleString()} subtitle={`Peak ≥ ${threshold?.warning_threshold ?? 75}%`} icon={AlertTriangle} gradient="from-amber-500 to-orange-500" provenance="calculated" />
      </div>

      <ChartCard title="Interactive CPU Utilization History" subtitle="Average vs maximum CPU utilization across selected window" provenance="bitbrains">
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={series}>
            <defs>
              <linearGradient id="cpuArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.4} />
                <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
            <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Legend />
            <Area type="monotone" dataKey="avg_cpu_pct" name="Avg CPU %" stroke="#06b6d4" fill="url(#cpuArea)" strokeWidth={2} />
            <Line type="monotone" dataKey="max_cpu_pct" name="Peak CPU %" stroke="#f43f5e" dot={false} strokeWidth={1.5} />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Per-VM Top CPU Consumers" subtitle="Top 25 VMs ranked by peak CPU utilization" provenance="bitbrains">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800 uppercase">
              <tr>
                <th className="py-2.5 px-3">VM ID</th>
                <th className="py-2.5 px-3">Pool</th>
                <th className="py-2.5 px-3">vCPUs</th>
                <th className="py-2.5 px-3">Capacity (MHz)</th>
                <th className="py-2.5 px-3">Avg CPU %</th>
                <th className="py-2.5 px-3">P95 CPU %</th>
                <th className="py-2.5 px-3">Peak CPU %</th>
                <th className="py-2.5 px-3">Status (Sim.)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {top_vms.map((vm) => (
                <tr key={vm.vm_code} className="hover:bg-slate-800/40">
                  <td className="py-2 px-3 font-mono font-semibold text-cyan-300">{vm.vm_code}</td>
                  <td className="py-2 px-3 text-slate-300">{vm.trace_pool}</td>
                  <td className="py-2 px-3 font-mono">{vm.cpu_cores}</td>
                  <td className="py-2 px-3 font-mono">{Number(vm.cpu_capacity_mhz).toFixed(0)}</td>
                  <td className="py-2 px-3 font-mono">{Number(vm.avg_cpu_pct || 0).toFixed(2)}%</td>
                  <td className="py-2 px-3 font-mono">{Number(vm.p95_cpu_pct || 0).toFixed(2)}%</td>
                  <td className="py-2 px-3 font-mono text-rose-300 font-semibold">{Number(vm.max_cpu_pct || 0).toFixed(2)}%</td>
                  <td className="py-2 px-3"><StatusBadge status={vm.simulated_availability} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  )
}

export function MemoryPage({ pool, startDate, endDate, refreshTick }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [granularity, setGranularity] = useState('hourly')

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const p = { pool, granularity }
      if (startDate) p.start = startDate
      if (endDate) p.end = endDate
      setData(await api.memory(p))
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

  const { summary, threshold, timeseries, top_vms, alerts } = data
  const series = (timeseries || []).map((r) => ({
    ...r,
    label: formatShortTime(r.bucket),
    avg_mem_pct: Number(Number(r.avg_mem_pct || 0).toFixed(2)),
    total_mem_cap_gb: Number(Number(r.total_mem_cap_gb || 0).toFixed(1)),
    total_mem_used_gb: Number(Number(r.total_mem_used_gb || 0).toFixed(1)),
  }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Memory Utilization Monitoring</h2>
          <p className="text-xs text-slate-400">
            Calculated from Bitbrains Memory Usage [KB] / Provisioned [KB] (Threshold Warning {threshold?.warning_threshold ?? 80}%, Critical {threshold?.critical_threshold ?? 90}%)
          </p>
        </div>
        <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800">
          {['hourly', 'daily'].map((g) => (
            <button
              key={g}
              onClick={() => setGranularity(g)}
              className={`px-3 py-1 rounded-lg text-xs capitalize ${
                granularity === g ? 'bg-purple-500/20 text-purple-200' : 'text-slate-400'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard title="Avg Memory Utilization" value={`${Number(summary.avg_mem_pct || 0).toFixed(2)}%`} subtitle={`Peak: ${Number(summary.max_mem_pct || 0).toFixed(2)}%`} icon={MemoryStick} gradient="from-purple-500 to-indigo-600" provenance="calculated" />
        <KpiCard title="Allocated Fleet RAM" value={`${Number(summary.total_allocated_gb || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} GB`} subtitle={`Est. active used: ${Number(summary.estimated_used_gb || 0).toFixed(0)} GB`} icon={MemoryStick} gradient="from-blue-500 to-cyan-600" provenance="bitbrains" />
        <KpiCard title="Critical Memory VMs" value={Number(summary.critical_mem_vms || 0).toLocaleString()} subtitle={`Peak ≥ ${threshold?.critical_threshold ?? 90}%`} icon={AlertTriangle} gradient="from-rose-600 to-pink-600" provenance="calculated" />
        <KpiCard title="Warning Memory VMs" value={Number(summary.warning_mem_vms || 0).toLocaleString()} subtitle={`Peak ≥ ${threshold?.warning_threshold ?? 80}%`} icon={AlertTriangle} gradient="from-amber-500 to-orange-500" provenance="calculated" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Memory Utilization Trend (%)" subtitle="Fleet average memory consumption percentage" provenance="calculated">
          <ResponsiveContainer width="100%" height={270}>
            <AreaChart data={series}>
              <defs>
                <linearGradient id="memArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#a855f7" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Area type="monotone" dataKey="avg_mem_pct" name="Avg Memory %" stroke="#a855f7" fill="url(#memArea)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Used vs Allocated Memory (GB)" subtitle="Aggregate provisioned vs actively consumed memory over time" provenance="bitbrains">
          <ResponsiveContainer width="100%" height={270}>
            <AreaChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit=" GB" />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              <Area type="monotone" dataKey="total_mem_cap_gb" name="Allocated (GB)" stroke="#38bdf8" fill="#38bdf822" strokeWidth={2} />
              <Area type="monotone" dataKey="total_mem_used_gb" name="Actively Used (GB)" stroke="#c084fc" fill="#c084fc44" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Per-VM Memory Consumption (Top 25)" subtitle="Ranked by peak memory utilization %" provenance="calculated" className="lg:col-span-2">
          <div className="overflow-x-auto max-h-[340px]">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800 uppercase sticky top-0 bg-[#0c1324]">
                <tr>
                  <th className="py-2 px-3">VM ID</th>
                  <th className="py-2 px-3">Pool</th>
                  <th className="py-2 px-3">Provisioned</th>
                  <th className="py-2 px-3">Avg Mem %</th>
                  <th className="py-2 px-3">Peak Mem %</th>
                  <th className="py-2 px-3">Status (Sim.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {top_vms.map((vm) => (
                  <tr key={vm.vm_code} className="hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-mono font-semibold text-purple-300">{vm.vm_code}</td>
                    <td className="py-2 px-3">{vm.trace_pool}</td>
                    <td className="py-2 px-3 font-mono">{vm.mem_capacity_gb} GB</td>
                    <td className="py-2 px-3 font-mono">{Number(vm.avg_mem_pct || 0).toFixed(2)}%</td>
                    <td className="py-2 px-3 font-mono text-rose-300 font-semibold">{Number(vm.max_mem_pct || 0).toFixed(2)}%</td>
                    <td className="py-2 px-3"><StatusBadge status={vm.simulated_availability} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>

        <ChartCard title="Memory Utilization Alerts" subtitle="High memory consumption warnings" provenance="calculated">
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {(alerts || []).length === 0 && <p className="text-xs text-slate-400">No memory alerts triggered.</p>}
            {(alerts || []).map((a) => (
              <div key={a.id} className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">{a.title}</span>
                  <StatusBadge status={a.severity} />
                </div>
                <p className="text-[11px] text-slate-400">{a.description}</p>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>
    </div>
  )
}

export function StoragePage({ pool, refreshTick }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = async (liveRefresh = false) => {
    if (liveRefresh) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      setData(await api.storage({ pool, refresh: liveRefresh ? '1' : '0' }))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    load(false)
  }, [pool, refreshTick])

  if (loading && !data) return <LoadingState />
  if (error) return <ErrorState message={error} onRetry={() => load(false)} />
  if (!data) return null

  const { summary, volumes, snapshots, alerts, disk_io_timeseries, per_vm_storage, disclosure } = data
  const ioSeries = (disk_io_timeseries || []).map((r) => ({
    label: formatShortTime(r.bucket),
    avg_disk_read_kbps: Number(Number(r.avg_disk_read_kbps || 0).toFixed(2)),
    avg_disk_write_kbps: Number(Number(r.avg_disk_write_kbps || 0).toFixed(2)),
  }))

  const snapSeries = (snapshots || []).map((s) => ({
    label: `${s.mountpoint} ${formatShortTime(s.recorded_at)}`,
    used_pct: Number(s.used_pct),
    used_gb: Number(s.used_gb),
  }))

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl p-4 border border-emerald-500/25 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-4xl">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-white">Storage Capacity vs Disk I/O Integrity</h2>
            <ProvenanceBadge type="live" />
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{disclosure}</p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/30 text-xs font-semibold transition"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          Collect Live Host Storage
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard title="Total Storage Capacity" value={`${summary.total_gb} GB`} subtitle={`Across ${summary.volume_count} mounted volumes`} icon={HardDrive} gradient="from-emerald-500 to-teal-600" provenance="live" />
        <KpiCard title="Used Storage" value={`${summary.used_gb} GB`} subtitle="Genuine NTFS filesystem usage" icon={HardDrive} gradient="from-cyan-500 to-blue-600" provenance="live" />
        <KpiCard title="Available Storage" value={`${summary.free_gb} GB`} subtitle="Free unallocated host space" icon={HardDrive} gradient="from-indigo-500 to-purple-600" provenance="live" />
        <KpiCard title="Storage Utilization %" value={`${summary.used_pct}%`} subtitle="Aggregate host utilization" icon={HardDrive} gradient="from-amber-500 to-rose-600" provenance="live" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Live Local Host Volumes" subtitle="Real total, used, and available GB collected via psutil" provenance="live">
          <div className="space-y-3">
            {volumes.map((v) => (
              <div key={v.mountpoint} className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-white">{v.mountpoint} ({v.fstype})</span>
                  <span className="font-mono text-emerald-300">{v.used_gb.toFixed(1)} / {v.total_gb.toFixed(1)} GB ({v.used_pct}%)</span>
                </div>
                <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${v.used_pct >= 85 ? 'bg-rose-500' : v.used_pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                    style={{ width: `${Math.min(100, v.used_pct)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Available: {v.free_gb.toFixed(1)} GB</span>
                  <span>Collected: {String(v.collected_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>

        <ChartCard title="Bitbrains Disk I/O Throughput (NOT Storage Consumption)" subtitle="Original Bitbrains SAN/NAS Disk Read & Write Throughput (KB/s)" provenance="bitbrains">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={ioSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              <Line type="monotone" dataKey="avg_disk_read_kbps" name="Disk Read (KB/s)" stroke="#38bdf8" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="avg_disk_write_kbps" name="Disk Write (KB/s)" stroke="#f59e0b" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Per-VM Storage Tier & Disk I/O Overview" subtitle="Real Bitbrains SAN/NAS Disk I/O + clearly badged Simulated Demo Disk Quota" provenance="simulated" className="lg:col-span-2">
          <div className="overflow-x-auto max-h-[340px]">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800 uppercase sticky top-0 bg-[#0c1324]">
                <tr>
                  <th className="py-2 px-3">VM ID</th>
                  <th className="py-2 px-3">Storage Tier (Real)</th>
                  <th className="py-2 px-3">Disk Read KB/s</th>
                  <th className="py-2 px-3">Disk Write KB/s</th>
                  <th className="py-2 px-3">Quota GB (Sim.)</th>
                  <th className="py-2 px-3">Used GB (Sim.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {per_vm_storage.map((vm) => (
                  <tr key={vm.vm_code} className="hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-mono font-semibold text-cyan-300">{vm.vm_code}</td>
                    <td className="py-2 px-3 text-slate-300">{vm.storage_tier}</td>
                    <td className="py-2 px-3 font-mono">{Number(vm.avg_disk_read_kbps).toFixed(2)}</td>
                    <td className="py-2 px-3 font-mono">{Number(vm.avg_disk_write_kbps).toFixed(2)}</td>
                    <td className="py-2 px-3 font-mono text-amber-300">{vm.sim_disk_capacity_gb} GB</td>
                    <td className="py-2 px-3 font-mono text-amber-200">{vm.sim_disk_used_gb} GB ({vm.sim_disk_used_pct}%)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>

        <div className="space-y-4">
          <ChartCard title="Storage Capacity Alerts" subtitle="Host capacity & Bitbrains Disk I/O alerts" provenance="live">
            <div className="space-y-2 max-h-[160px] overflow-y-auto">
              {(alerts || []).length === 0 && <p className="text-xs text-slate-400">No storage alerts active.</p>}
              {(alerts || []).map((a) => (
                <div key={a.id} className="rounded-xl bg-slate-900/70 border border-slate-800 p-2.5 space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{a.title}</span>
                    <StatusBadge status={a.severity} />
                  </div>
                  <p className="text-[11px] text-slate-400">{a.description}</p>
                </div>
              ))}
            </div>
          </ChartCard>
          <ChartCard title="Snapshot History" subtitle="Recorded host capacity snapshots" provenance="live">
            <ResponsiveContainer width="100%" height={130}>
              <BarChart data={snapSeries.slice(-12)}>
                <XAxis dataKey="label" hide />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} unit="%" />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="used_pct" name="Used %" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </div>
    </div>
  )
}

export function NetworkPage({ pool, startDate, endDate, refreshTick }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [granularity, setGranularity] = useState('hourly')

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const p = { pool, granularity }
      if (startDate) p.start = startDate
      if (endDate) p.end = endDate
      setData(await api.network(p))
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

  const { summary, timeseries, top_vms, anomalies } = data
  const series = (timeseries || []).map((r) => ({
    ...r,
    label: formatShortTime(r.bucket),
    avg_net_rx_kbps: Number(Number(r.avg_net_rx_kbps || 0).toFixed(2)),
    avg_net_tx_kbps: Number(Number(r.avg_net_tx_kbps || 0).toFixed(2)),
    total_net_mbps: Number(((Number(r.total_net_rx_kbps || 0) + Number(r.total_net_tx_kbps || 0)) / 1024).toFixed(2)),
  }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Network Traffic & Anomaly Monitoring</h2>
          <p className="text-xs text-slate-400">Bitbrains Network Received & Transmitted Throughput [KB/s] + Isolation Forest Network Burst Detection</p>
        </div>
        <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800">
          {['hourly', 'daily'].map((g) => (
            <button
              key={g}
              onClick={() => setGranularity(g)}
              className={`px-3 py-1 rounded-lg text-xs capitalize ${
                granularity === g ? 'bg-sky-500/20 text-sky-200' : 'text-slate-400'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard title="Avg Incoming Rx" value={`${Number(summary.avg_rx_kbps || 0).toFixed(2)} KB/s`} subtitle={`Fleet sum: ${(Number(summary.fleet_rx_kbps || 0) / 1024).toFixed(2)} MB/s`} icon={Network} gradient="from-sky-500 to-cyan-600" provenance="bitbrains" />
        <KpiCard title="Avg Outgoing Tx" value={`${Number(summary.avg_tx_kbps || 0).toFixed(2)} KB/s`} subtitle={`Fleet sum: ${(Number(summary.fleet_tx_kbps || 0) / 1024).toFixed(2)} MB/s`} icon={Network} gradient="from-purple-500 to-violet-600" provenance="bitbrains" />
        <KpiCard title="Peak VM Throughput" value={`${(Number(summary.peak_vm_net_kbps || 0) / 1024).toFixed(1)} MB/s`} subtitle={`${Number(summary.peak_vm_net_kbps || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} KB/s`} icon={Network} gradient="from-rose-500 to-orange-600" provenance="bitbrains" />
        <KpiCard title="Network Anomalies" value={anomalies.length} subtitle="Detected by Isolation Forest" icon={AlertTriangle} gradient="from-amber-500 to-rose-500" provenance="ml" />
      </div>

      <ChartCard title="Historical Network Throughput (Rx vs Tx)" subtitle="Interactive incoming and outgoing traffic trends" provenance="bitbrains">
        <ResponsiveContainer width="100%" height={290}>
          <AreaChart data={series}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
            <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Legend />
            <Area type="monotone" dataKey="avg_net_rx_kbps" name="Mean Rx (KB/s)" stroke="#38bdf8" fill="#38bdf822" strokeWidth={2} />
            <Area type="monotone" dataKey="avg_net_tx_kbps" name="Mean Tx (KB/s)" stroke="#c084fc" fill="#c084fc22" strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Per-VM Network Activity (Top 25)" subtitle="Ranked by peak combined throughput" provenance="bitbrains" className="lg:col-span-2">
          <div className="overflow-x-auto max-h-[340px]">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800 uppercase sticky top-0 bg-[#0c1324]">
                <tr>
                  <th className="py-2 px-3">VM ID</th>
                  <th className="py-2 px-3">Pool</th>
                  <th className="py-2 px-3">Avg Rx (KB/s)</th>
                  <th className="py-2 px-3">Avg Tx (KB/s)</th>
                  <th className="py-2 px-3">Peak Total (KB/s)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {top_vms.map((vm) => (
                  <tr key={vm.vm_code} className="hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-mono font-semibold text-sky-300">{vm.vm_code}</td>
                    <td className="py-2 px-3">{vm.trace_pool}</td>
                    <td className="py-2 px-3 font-mono">{Number(vm.avg_net_rx_kbps).toFixed(2)}</td>
                    <td className="py-2 px-3 font-mono">{Number(vm.avg_net_tx_kbps).toFixed(2)}</td>
                    <td className="py-2 px-3 font-mono text-amber-300 font-semibold">{Number(vm.max_net_kbps).toLocaleString(undefined, { maximumFractionDigits: 1 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>

        <ChartCard title="Network Traffic Anomalies" subtitle="Isolation Forest burst detections" provenance="ml">
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {anomalies.map((a, i) => (
              <div key={i} className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-cyan-300">{a.vm_code}</span>
                  <StatusBadge status={a.severity} />
                </div>
                <p className="text-[11px] text-slate-300">{Number(a.net_total_kbps).toLocaleString()} KB/s ({a.anomaly_type})</p>
                <p className="text-[10px] text-slate-400">{a.explanation}</p>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>
    </div>
  )
}
