import React, { useEffect, useState } from 'react'
import {
  Bell,
  Check,
  CheckCheck,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Save,
  Search,
  Sliders,
} from 'lucide-react'
import {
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
  LoadingState,
  ProvenanceBadge,
  StatusBadge,
} from '../components/UiPrimitives'

const TOOLTIP_STYLE = {
  backgroundColor: '#0c1324',
  border: '1px solid rgba(148,163,184,0.2)',
  borderRadius: '12px',
  fontSize: '12px',
  color: '#e2e8f0',
}

export function AlertsPage({ refreshTick, onAlertChange }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [severity, setSeverity] = useState('ALL')
  const [status, setStatus] = useState('ALL')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await api.alerts({ severity, status, search, page, limit: 30 }))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [severity, status, search, page, refreshTick])

  const handleAck = async (id) => {
    await api.ackAlert(id)
    await load()
    if (onAlertChange) onAlertChange()
  }

  const handleResolve = async (id) => {
    await api.resolveAlert(id)
    await load()
    if (onAlertChange) onAlertChange()
  }

  const handleAckAll = async () => {
    await api.ackAllAlerts()
    await load()
    if (onAlertChange) onAlertChange()
  }

  const activeSev = data?.active_by_severity || {}

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Bell className="w-5 h-5 text-cyan-400" />
            Alerts & Notifications Center
          </h2>
          <p className="text-xs text-slate-400">
            Active Critical: <strong className="text-rose-300">{activeSev.Critical || 0}</strong> | Active Warning:{' '}
            <strong className="text-amber-300">{activeSev.Warning || 0}</strong> | Info:{' '}
            <strong className="text-sky-300">{activeSev.Info || 0}</strong>
          </p>
        </div>
        <button
          onClick={handleAckAll}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 text-xs font-semibold transition"
        >
          <CheckCheck className="w-4 h-4" />
          Acknowledge All Active
        </button>
      </div>

      <div className="glass-card rounded-2xl p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            placeholder="Filter alerts by VM code or keyword..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white"
          />
        </div>
        <select
          value={severity}
          onChange={(e) => {
            setSeverity(e.target.value)
            setPage(1)
          }}
          className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
        >
          <option value="ALL">All Severities</option>
          <option value="Critical">Critical</option>
          <option value="Warning">Warning</option>
          <option value="Info">Info</option>
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
          className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
        >
          <option value="ALL">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Acknowledged">Acknowledged</option>
          <option value="Resolved">Resolved</option>
        </select>
      </div>

      {loading && !data ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="space-y-3">
          {(data?.items || []).map((a) => (
            <div key={a.id} className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-3xl">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge status={a.severity} />
                  <StatusBadge status={a.status} />
                  <span className="font-mono text-xs font-bold text-cyan-300">{a.vm_code}</span>
                  <span className="text-[11px] text-slate-400">[{a.category}]</span>
                </div>
                <div className="text-sm font-semibold text-white">{a.title}</div>
                <p className="text-xs text-slate-300">{a.description}</p>
                <p className="text-[11px] text-emerald-300">Recommended Action: {a.recommended_action}</p>
                <div className="text-[10px] text-slate-500">Detected: {String(a.detected_at)} | Source: {a.source}</div>
              </div>
              <div className="flex items-center gap-2">
                {a.status === 'Active' && (
                  <button
                    onClick={() => handleAck(a.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-medium border border-amber-500/30"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Acknowledge
                  </button>
                )}
                {a.status !== 'Resolved' && (
                  <button
                    onClick={() => handleResolve(a.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-medium border border-emerald-500/30"
                  >
                    Resolve
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ReportsPage({ pool, refreshTick }) {
  const [granularity, setGranularity] = useState('daily')
  const [compareInput, setCompareInput] = useState('fs-0001,fs-0002,fs-0010,rnd-0001,rnd-0010')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await api.reportsAnalytics({ granularity, pool, compare_vms: compareInput }))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [granularity, pool, refreshTick])

  if (loading && !data) return <LoadingState />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!data) return null

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">Reports & Historical Analytics</h2>
          <p className="text-xs text-slate-400">Daily, weekly, and monthly Bitbrains performance trends, multi-VM comparisons, and CSV / PDF exports.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={api.csvExportUrl('vms')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-200 border border-slate-700"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export VMs CSV
          </a>
          <a
            href={api.csvExportUrl('alerts')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-200 border border-slate-700"
          >
            <Download className="w-4 h-4" />
            Export Alerts CSV
          </a>
          <a
            href={api.csvExportUrl('timeseries')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-purple-200 border border-slate-700"
          >
            <Download className="w-4 h-4" />
            Export Trends CSV
          </a>
          <a
            href={api.pdfExportUrl()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-xs font-semibold text-white shadow-lg"
          >
            <FileText className="w-4 h-4" />
            Download Cloud Health PDF
          </a>
        </div>
      </div>

      <ChartCard
        title="Historical Resource Utilization Trend"
        subtitle="Aggregated performance across selected granularity"
        provenance="bitbrains"
        action={
          <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800">
            {['daily', 'weekly', 'monthly'].map((g) => (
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
        }
      >
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={data.trends}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="period" tick={{ fill: '#94a3b8', fontSize: 11 }} />
            <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Legend />
            <Line type="monotone" dataKey="avg_cpu_pct" name="Avg CPU %" stroke="#06b6d4" strokeWidth={2} />
            <Line type="monotone" dataKey="avg_mem_pct" name="Avg Memory %" stroke="#a855f7" strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Virtual Machine Performance Comparison"
        subtitle="Compare CPU, Memory, Health Score, and Throughput across selected VM IDs"
        provenance="bitbrains"
        action={
          <div className="flex items-center gap-2">
            <input
              value={compareInput}
              onChange={(e) => setCompareInput(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white font-mono w-64"
              placeholder="fs-0001,fs-0002,rnd-0001"
            />
            <button
              onClick={load}
              className="px-3 py-1.5 rounded-xl bg-cyan-500/20 text-cyan-200 border border-cyan-500/30 text-xs font-semibold"
            >
              Compare
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={data.comparison}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="vm_code" tick={{ fill: '#e2e8f0', fontSize: 11 }} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              <Bar dataKey="avg_cpu_pct" name="Avg CPU %" fill="#06b6d4" radius={[4, 4, 0, 0]} />
              <Bar dataKey="avg_mem_pct" name="Avg Mem %" fill="#a855f7" radius={[4, 4, 0, 0]} />
              <Bar dataKey="health_score" name="Health Score" fill="#10b981" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800 uppercase">
                <tr>
                  <th className="py-2 px-2">VM</th>
                  <th className="py-2 px-2">Pool</th>
                  <th className="py-2 px-2">CPU %</th>
                  <th className="py-2 px-2">Mem %</th>
                  <th className="py-2 px-2">Health</th>
                  <th className="py-2 px-2">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(data.comparison || []).map((c) => (
                  <tr key={c.vm_code}>
                    <td className="py-2 px-2 font-mono font-semibold text-cyan-300">{c.vm_code}</td>
                    <td className="py-2 px-2">{c.trace_pool}</td>
                    <td className="py-2 px-2 font-mono">{Number(c.avg_cpu_pct || 0).toFixed(2)}%</td>
                    <td className="py-2 px-2 font-mono">{Number(c.avg_mem_pct || 0).toFixed(2)}%</td>
                    <td className="py-2 px-2 font-mono text-emerald-300">{Number(c.health_score || 0).toFixed(1)}</td>
                    <td className="py-2 px-2"><StatusBadge status={c.risk_level} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </ChartCard>
    </div>
  )
}

export function SettingsPage({ onSaved }) {
  const [data, setData] = useState(null)
  const [thresholds, setThresholds] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [msg, setMsg] = useState(null)
  const [error, setError] = useState(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.settings()
      setData(res)
      setThresholds(res.thresholds || [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const updateField = (idx, field, val) => {
    setThresholds((prev) => prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item)))
  }

  const handleSave = async () => {
    setSaving(true)
    setMsg(null)
    setError(null)
    try {
      const res = await api.updateThresholds(thresholds)
      setMsg(`Thresholds saved and ${res.active_alerts_evaluated} alerts re-evaluated against MySQL records.`)
      if (onSaved) onSaved()
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const handleCollectHost = async () => {
    setCollecting(true)
    setMsg(null)
    try {
      await api.collectHost()
      await load()
      setMsg('Fresh live local host storage & telemetry snapshot collected via psutil.')
      if (onSaved) onSaved()
    } catch (e) {
      setError(e.message)
    } finally {
      setCollecting(false)
    }
  }

  if (loading && !data) return <LoadingState />

  const audit = data?.etl_audit

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-200">
          {msg}
        </div>
      )}
      {error && <ErrorState message={error} onRetry={load} />}

      <div className="glass-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-cyan-400" />
              Configurable Alert Thresholds
            </h2>
            <p className="text-xs text-slate-400">Updating thresholds validates 0 &lt; Warning &lt; Critical and immediately re-evaluates alerts in MySQL.</p>
          </div>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold hover:opacity-90"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save & Re-evaluate Alerts'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800 uppercase">
              <tr>
                <th className="py-2.5 px-3">Metric</th>
                <th className="py-2.5 px-3">Warning Threshold</th>
                <th className="py-2.5 px-3">Critical Threshold</th>
                <th className="py-2.5 px-3">Unit</th>
                <th className="py-2.5 px-3">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {thresholds.map((t, idx) => (
                <tr key={t.metric_name}>
                  <td className="py-3 px-3 font-semibold text-white">{t.display_name}</td>
                  <td className="py-3 px-3">
                    <input
                      type="number"
                      step="any"
                      value={t.warning_threshold}
                      onChange={(e) => updateField(idx, 'warning_threshold', e.target.value)}
                      className="w-28 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-amber-300"
                    />
                  </td>
                  <td className="py-3 px-3">
                    <input
                      type="number"
                      step="any"
                      value={t.critical_threshold}
                      onChange={(e) => updateField(idx, 'critical_threshold', e.target.value)}
                      className="w-28 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-rose-300"
                    />
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-400">{t.unit}</td>
                  <td className="py-3 px-3">
                    <input
                      type="checkbox"
                      checked={Boolean(t.enabled)}
                      onChange={(e) => updateField(idx, 'enabled', e.target.checked ? 1 : 0)}
                      className="w-4 h-4 accent-cyan-500"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card rounded-2xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Bitbrains ETL Audit & Verification</h3>
            <ProvenanceBadge type="bitbrains" />
          </div>
          {audit ? (
            <div className="space-y-2 text-xs text-slate-300">
              <div className="flex justify-between"><span>Audit Status</span><span className="font-mono font-bold text-emerald-300">{audit.status}</span></div>
              <div className="flex justify-between"><span>Source Archives</span><span className="font-mono">{audit.archive_files_count}</span></div>
              <div className="flex justify-between"><span>CSV Files Processed</span><span className="font-mono">{Number(audit.csv_files_count).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Unique VMs</span><span className="font-mono">{Number(audit.vm_count).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Raw Bitbrains Rows Read</span><span className="font-mono">{Number(audit.raw_rows_read).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Processed Parquet Rows</span><span className="font-mono">{Number(audit.processed_rows_written).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>MySQL Raw Telemetry Rows</span><span className="font-mono text-cyan-300">{Number(audit.mysql_raw_rows_loaded).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>MySQL Hourly Rollup Rows</span><span className="font-mono">{Number(audit.mysql_hourly_rows_loaded).toLocaleString()}</span></div>
              <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-800">{audit.notes}</p>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No ETL audit record found.</p>
          )}
        </div>

        <div className="glass-card rounded-2xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Live Local Host Telemetry Collector (psutil)</h3>
            <button
              onClick={handleCollectHost}
              disabled={collecting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 text-xs font-medium"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${collecting ? 'animate-spin' : ''}`} />
              Sample Host Now
            </button>
          </div>
          <div className="space-y-2 max-h-[220px] overflow-y-auto text-xs">
            {(data?.host_snapshots || []).map((s) => (
              <div key={s.id} className="rounded-xl bg-slate-900/75 border border-slate-800 p-2.5 flex justify-between items-center">
                <span className="font-mono text-slate-300">{String(s.collected_at)}</span>
                <span className="font-mono text-emerald-300">
                  CPU {s.cpu_pct}% | RAM {s.mem_pct}% | Disk {s.disk_pct}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
