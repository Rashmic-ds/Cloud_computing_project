import React, { useEffect, useState } from 'react'
import { BrainCircuit, ChevronLeft, ChevronRight, Search, Server, X } from 'lucide-react'
import {
  Area,
  AreaChart,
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
  formatShortTime,
} from '../components/UiPrimitives'

const TOOLTIP_STYLE = {
  backgroundColor: '#0c1324',
  border: '1px solid rgba(148,163,184,0.2)',
  borderRadius: '12px',
  fontSize: '12px',
  color: '#e2e8f0',
}

export default function VirtualMachinesPage({ pool, refreshTick }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [search, setSearch] = useState('')
  const [availFilter, setAvailFilter] = useState('ALL')
  const [riskFilter, setRiskFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState('vm_id')
  const [sortDir, setSortDir] = useState('asc')
  const [page, setPage] = useState(1)

  const [selectedVm, setSelectedVm] = useState(null)
  const [vmDetail, setVmDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [resolution, setResolution] = useState('hourly')
  const [vmForecast, setVmForecast] = useState(null)
  const [forecastLoading, setForecastLoading] = useState(false)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.vms({
        search,
        pool,
        availability: availFilter,
        risk: riskFilter,
        sort_by: sortBy,
        sort_dir: sortDir,
        page,
        limit: 20,
      })
      setData(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [pool, search, availFilter, riskFilter, sortBy, sortDir, page, refreshTick])

  const openVmDetail = async (vmCode, resMode = 'hourly') => {
    setSelectedVm(vmCode)
    setResolution(resMode)
    setVmForecast(null)
    setDetailLoading(true)
    try {
      const res = await api.vmDetail(vmCode, { resolution: resMode })
      setVmDetail(res)
    } catch (e) {
      setVmDetail({ error: e.message })
    } finally {
      setDetailLoading(false)
    }
  }

  const runVmForecast = async (vmCode) => {
    setForecastLoading(true)
    try {
      const res = await api.vmForecast(vmCode)
      setVmForecast(res)
    } catch (e) {
      setVmForecast({ error: e.message })
    } finally {
      setForecastLoading(false)
    }
  }

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(col)
      setSortDir('desc')
    }
    setPage(1)
  }

  const avail = data?.availability_counts || {}

  return (
    <div className="space-y-6">
      {/* Availability Summary & Clear Provenance Disclosure */}
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 border-cyan-500/20">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold text-white">Virtual Machines & Availability Monitor</h2>
            <ProvenanceBadge type="bitbrains" />
            <ProvenanceBadge type="simulated" label="Availability: Simulated Demo" />
          </div>
          <p className="text-xs text-slate-400">
            Online / Offline / Unknown indicators are simulated demo statuses derived transparently from each VM&apos;s measured Bitbrains trace uptime coverage and final-hour provisioning state.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="px-3 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 font-mono">
            Online: {avail.Online || 0}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-rose-500/10 text-rose-300 border border-rose-500/30 font-mono">
            Offline: {avail.Offline || 0}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-slate-500/10 text-slate-300 border border-slate-500/30 font-mono">
            Unknown: {avail.Unknown || 0}
          </span>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            placeholder="Search VM ID (e.g. fs-0042, rnd-0115), source CSV, or bottleneck..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
          />
        </div>
        <select
          value={availFilter}
          onChange={(e) => {
            setAvailFilter(e.target.value)
            setPage(1)
          }}
          className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-200"
        >
          <option value="ALL">All Availability (Sim.)</option>
          <option value="Online">Online (Green)</option>
          <option value="Offline">Offline (Red)</option>
          <option value="Unknown">Unknown (Grey)</option>
        </select>
        <select
          value={riskFilter}
          onChange={(e) => {
            setRiskFilter(e.target.value)
            setPage(1)
          }}
          className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-200"
        >
          <option value="ALL">All Risk Levels</option>
          <option value="Critical">Critical Risk</option>
          <option value="High">High Risk</option>
          <option value="Medium">Medium Risk</option>
          <option value="Low">Low Risk</option>
        </select>
      </div>

      {loading && !data ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800 uppercase">
                <tr>
                  <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => toggleSort('vm_code')}>VM ID</th>
                  <th className="py-3 px-3">Pool / Storage Tier</th>
                  <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => toggleSort('avg_cpu_pct')}>CPU (Avg/Max)</th>
                  <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => toggleSort('avg_mem_pct')}>Memory (Avg/Max)</th>
                  <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => toggleSort('max_net_kbps')}>Network Activity</th>
                  <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => toggleSort('uptime_coverage_pct')}>Trace Coverage</th>
                  <th className="py-3 px-3">Availability (Sim.)</th>
                  <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => toggleSort('health_score')}>Health / Risk</th>
                  <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => toggleSort('last_ts')}>Last Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(data?.items || []).map((vm) => (
                  <tr
                    key={vm.vm_code}
                    onClick={() => openVmDetail(vm.vm_code)}
                    className="hover:bg-cyan-500/5 cursor-pointer transition"
                  >
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-semibold text-cyan-300">{vm.vm_code}</div>
                      <div className="text-[10px] text-slate-500">{vm.original_file}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-200">{vm.trace_pool}</div>
                      <div className="text-[10px] text-slate-400">{vm.sim_disk_used_gb}/{vm.sim_disk_capacity_gb} GB (Sim.)</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div>{vm.avg_cpu_pct != null ? `${Number(vm.avg_cpu_pct).toFixed(2)}%` : 'N/A'}</div>
                      <div className="text-[10px] text-slate-400">Max: {vm.max_cpu_pct != null ? `${Number(vm.max_cpu_pct).toFixed(1)}%` : 'N/A'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div>{vm.avg_mem_pct != null ? `${Number(vm.avg_mem_pct).toFixed(2)}%` : 'N/A'}</div>
                      <div className="text-[10px] text-slate-400">Max: {vm.max_mem_pct != null ? `${Number(vm.max_mem_pct).toFixed(1)}%` : 'N/A'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div>Rx {Number(vm.avg_net_rx_kbps).toFixed(1)} / Tx {Number(vm.avg_net_tx_kbps).toFixed(1)}</div>
                      <div className="text-[10px] text-slate-400">Peak: {Number(vm.max_net_kbps).toFixed(0)} KB/s</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono text-slate-200">{Number(vm.uptime_coverage_pct).toFixed(1)}%</div>
                      <div className="text-[10px] text-slate-400">{vm.measured_trace_status}</div>
                    </td>
                    <td className="py-2.5 px-3"><StatusBadge status={vm.simulated_availability} /></td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-white">{Number(vm.health_score).toFixed(1)}</span>
                        <StatusBadge status={vm.risk_level} />
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">{String(vm.last_ts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-800 text-xs text-slate-400">
            <span>
              Showing page {data?.page} of {data?.pages} ({Number(data?.total || 0).toLocaleString()} VMs)
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page >= (data?.pages || 1)}
                onClick={() => setPage((p) => p + 1)}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40 hover:text-white"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VM Detail Modal */}
      {selectedVm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-2xl w-full max-w-5xl max-h-[90vh] overflow-y-auto p-6 space-y-5 border border-cyan-500/30">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-3">
                  <Server className="w-5 h-5 text-cyan-400" />
                  <h3 className="text-xl font-bold text-white font-mono">{selectedVm}</h3>
                  {vmDetail?.vm && <StatusBadge status={vmDetail.vm.simulated_availability} />}
                  {vmDetail?.vm && <StatusBadge status={vmDetail.vm.risk_level} />}
                </div>
                {vmDetail?.vm && (
                  <p className="text-xs text-slate-400 mt-1">
                    Pool: {vmDetail.vm.trace_pool} | Source: {vmDetail.vm.original_file} | Observations: {Number(vmDetail.vm.observation_count).toLocaleString()} | Measured State: {vmDetail.vm.measured_trace_status}
                  </p>
                )}
              </div>
              <button
                onClick={() => {
                  setSelectedVm(null)
                  setVmDetail(null)
                }}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <LoadingState label={`Loading telemetry for ${selectedVm}...`} />
            ) : vmDetail?.error ? (
              <ErrorState message={vmDetail.error} />
            ) : (
              vmDetail?.vm && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 bg-slate-900 p-1 rounded-xl border border-slate-800">
                      {['hourly', 'raw'].map((r) => (
                        <button
                          key={r}
                          onClick={() => openVmDetail(selectedVm, r)}
                          className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                            resolution === r ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {r === 'hourly' ? 'Hourly Rollup (Full Trace)' : 'Raw 5-Min Telemetry (Latest 600)'}
                        </button>
                      ))}
                    </div>

                    <button
                      onClick={() => runVmForecast(selectedVm)}
                      disabled={forecastLoading}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-cyan-600 text-white text-xs font-semibold hover:opacity-90 transition"
                    >
                      <BrainCircuit className="w-4 h-4" />
                      {forecastLoading ? 'Training Random Forest...' : 'Run 24h AI Forecast for VM'}
                    </button>
                  </div>

                  <ChartCard title="CPU & Memory Utilization History" provenance="bitbrains">
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart
                        data={(vmDetail.timeseries || []).map((t) => ({
                          label: formatShortTime(t.bucket),
                          cpu: Number(Number(t.avg_cpu_pct || 0).toFixed(2)),
                          mem: Number(Number(t.avg_mem_pct || 0).toFixed(2)),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={24} />
                        <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} unit="%" />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend />
                        <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#06b6d4" fill="#06b6d422" />
                        <Area type="monotone" dataKey="mem" name="Memory %" stroke="#a855f7" fill="#a855f722" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  {vmForecast && !vmForecast.error && (
                    <ChartCard
                      title="On-Demand 24-Hour Random Forest Forecast"
                      subtitle={`Holdout Eval — CPU R²: ${vmForecast.metrics?.avg_cpu_pct?.r2_score} (MAE ${vmForecast.metrics?.avg_cpu_pct?.mae}%) | Mem R²: ${vmForecast.metrics?.avg_mem_pct?.r2_score} (MAE ${vmForecast.metrics?.avg_mem_pct?.mae}%)`}
                      provenance="ml"
                    >
                      <ResponsiveContainer width="100%" height={200}>
                        <LineChart data={vmForecast.forecast}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="timestamp" tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={formatShortTime} />
                          <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} unit="%" />
                          <Tooltip contentStyle={TOOLTIP_STYLE} />
                          <Legend />
                          <Line type="monotone" dataKey="predicted_cpu_pct" name="Predicted CPU %" stroke="#22d3ee" strokeWidth={2} />
                          <Line type="monotone" dataKey="predicted_mem_pct" name="Predicted Mem %" stroke="#c084fc" strokeWidth={2} />
                        </LineChart>
                      </ResponsiveContainer>
                    </ChartCard>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2">
                      <h4 className="text-xs font-bold uppercase text-purple-300">AI Optimization Recommendations</h4>
                      {vmDetail.recommendations.length === 0 ? (
                        <p className="text-xs text-slate-400">No optimization issues detected for this VM.</p>
                      ) : (
                        vmDetail.recommendations.map((r) => (
                          <div key={r.id} className="text-xs border-b border-slate-800 pb-2">
                            <div className="font-semibold text-white">{r.title}</div>
                            <div className="text-slate-400">{r.recommended_action}</div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2">
                      <h4 className="text-xs font-bold uppercase text-rose-300">Anomalies & Alerts</h4>
                      {vmDetail.anomalies.length === 0 && vmDetail.alerts.length === 0 ? (
                        <p className="text-xs text-slate-400">No anomalies or alerts recorded for this VM.</p>
                      ) : (
                        [...vmDetail.anomalies.slice(0, 3), ...vmDetail.alerts.slice(0, 3)].map((x, idx) => (
                          <div key={idx} className="text-xs border-b border-slate-800 pb-2 text-slate-300">
                            {x.explanation || x.description}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}
