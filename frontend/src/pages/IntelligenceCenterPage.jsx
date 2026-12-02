import React, { useEffect, useState } from 'react'
import {
  Activity,
  AlertOctagon,
  BrainCircuit,
  Cpu,
  HeartPulse,
  Lightbulb,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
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

export default function IntelligenceCenterPage({ refreshTick }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [recomputing, setRecomputing] = useState(false)
  const [forecastMetric, setForecastMetric] = useState('cpu_usage_pct')

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await api.intelligence())
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [refreshTick])

  const handleRecompute = async () => {
    setRecomputing(true)
    try {
      await api.recomputeIntelligence()
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setRecomputing(false)
    }
  }

  if (loading && !data) return <LoadingState label="Loading Cloud Intelligence Center AI models..." />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!data) return null

  const { health, anomalies, anomaly_breakdown, forecasting, bottlenecks, bottleneck_summary, recommendations, recent_alerts } = data
  const latestHealth = health?.latest || {}
  const overallScore = Number(latestHealth.overall_score || 0)

  const subScores = [
    { label: 'CPU Health (25%)', score: Number(latestHealth.cpu_score || 0), color: 'bg-cyan-400' },
    { label: 'Memory Health (25%)', score: Number(latestHealth.memory_score || 0), color: 'bg-purple-400' },
    { label: 'Storage Health (20%)', score: Number(latestHealth.storage_score || 0), color: 'bg-emerald-400' },
    { label: 'Network Health (15%)', score: Number(latestHealth.network_score || 0), color: 'bg-sky-400' },
    { label: 'Availability Health (15%)', score: Number(latestHealth.availability_score || 0), color: 'bg-indigo-400' },
  ]

  // Merge historical tail + 48h forecast for selected metric
  const histRows = (forecasting?.history_tail || []).map((h) => ({
    label: formatShortTime(h.timestamp),
    actual: Number(h[forecastMetric] ?? 0),
    predicted: null,
    upper: null,
    lower: null,
  }))
  const predRows = (forecasting?.predictions?.[forecastMetric] || []).map((p) => ({
    label: formatShortTime(p.timestamp),
    actual: null,
    predicted: Number(p.predicted),
    upper: Number(p.upper),
    lower: Number(p.lower),
  }))
  const forecastSeries = [...histRows, ...predRows]

  const activeModelMetric = (forecasting?.model_metrics || []).find((m) => m.target_metric === forecastMetric)

  const healthSeries = (health?.history || []).map((h) => ({
    label: formatShortTime(h.bucket_utc),
    overall: Number(h.overall_score),
    cpu: Number(h.cpu_score),
    memory: Number(h.memory_score),
  }))

  const scatterAnomalies = (anomalies || []).map((a) => ({
    vm_code: a.vm_code,
    cpu_pct: Number(a.cpu_pct || 0),
    mem_pct: Number(a.mem_pct || 0),
    score: Number(a.anomaly_score || 0),
    type: a.anomaly_type,
  }))

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="glass-card rounded-2xl p-6 border border-purple-500/30 bg-gradient-to-r from-[#0f172a]/90 via-[#1e1b4b]/60 to-[#083344]/60 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <BrainCircuit className="w-6 h-6 text-purple-400" />
            <h2 className="text-xl font-extrabold text-white tracking-tight">
              CLOUD INTELLIGENCE CENTER — AI-POWERED RESOURCE ANALYSIS
            </h2>
            <ProvenanceBadge type="ml" />
          </div>
          <p className="text-xs text-slate-300 max-w-3xl">
            Combines <strong className="text-cyan-300">Isolation Forest</strong> multivariate anomaly detection,{' '}
            <strong className="text-purple-300">Random Forest</strong> time-series forecasting with chronological holdout validation, bottleneck root-cause diagnosis, smart right-sizing recommendations, and weighted Cloud Health Scoring.
          </p>
        </div>
        <button
          onClick={handleRecompute}
          disabled={recomputing}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-cyan-500 text-white text-xs font-semibold shadow-lg shadow-purple-900/40 hover:opacity-90 transition"
        >
          <RefreshCw className={`w-4 h-4 ${recomputing ? 'animate-spin' : ''}`} />
          {recomputing ? 'Recomputing ML Pipeline...' : 'Re-run AI Analysis'}
        </button>
      </div>

      {/* Section F: Cloud Health Score & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="glass-card rounded-2xl p-6 flex flex-col justify-between gap-4 border border-cyan-500/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HeartPulse className="w-5 h-5 text-cyan-400" />
              <h3 className="text-sm font-bold text-white">Cloud Health Score</h3>
            </div>
            <ProvenanceBadge type="calculated" />
          </div>

          <div className="flex items-center gap-6 py-2">
            <div className="relative w-32 h-32 rounded-full flex items-center justify-center bg-slate-900 border-4 border-cyan-500/40 shadow-inner">
              <div className="text-center">
                <div className="text-3xl font-extrabold font-mono text-white">{overallScore.toFixed(1)}</div>
                <div className="text-[10px] uppercase tracking-wider text-cyan-300">out of 100</div>
              </div>
            </div>
            <div className="flex-1 space-y-2.5">
              {subScores.map((s) => (
                <div key={s.label} className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-300">{s.label}</span>
                    <span className="font-mono font-semibold text-white">{s.score.toFixed(1)}</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div className={`h-full ${s.color} rounded-full`} style={{ width: `${Math.min(100, s.score)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 text-[11px] text-slate-400 space-y-1">
            <div className="font-semibold text-slate-200">Scoring Methodology (Transparent Formula)</div>
            <p>Overall = 0.25·CPU + 0.25·Memory + 0.20·Storage (psutil) + 0.15·Network + 0.15·Availability Coverage.</p>
          </div>
        </div>

        <ChartCard
          title="Historical Cloud Health Trend"
          subtitle="Hourly weighted infrastructure health score over the latest trace week"
          provenance="calculated"
          className="lg:col-span-2"
        >
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={healthSeries}>
              <defs>
                <linearGradient id="healthGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={24} />
              <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              <Area type="monotone" dataKey="overall" name="Overall Health" stroke="#10b981" fill="url(#healthGrad)" strokeWidth={2.2} />
              <Line type="monotone" dataKey="cpu" name="CPU Subscore" stroke="#06b6d4" dot={false} strokeWidth={1.5} />
              <Line type="monotone" dataKey="memory" name="Memory Subscore" stroke="#a855f7" dot={false} strokeWidth={1.5} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Section B: Predictive Resource Monitoring */}
      <ChartCard
        title="Predictive Resource Monitoring (48-Hour Random Forest Forecast)"
        subtitle={
          activeModelMetric
            ? `Model Evaluation (20% Chronological Holdout): MAE = ${activeModelMetric.mae} | RMSE = ${activeModelMetric.rmse} | R² = ${activeModelMetric.r2_score} (Train n=${activeModelMetric.train_samples}, Test n=${activeModelMetric.test_samples})`
            : 'Random Forest Regressor trained on lag & cyclical temporal features'
        }
        provenance="ml"
        action={
          <div className="flex flex-wrap gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
            {[
              { id: 'cpu_usage_pct', label: 'CPU % Forecast' },
              { id: 'mem_usage_pct', label: 'Memory % Forecast' },
              { id: 'net_total_kbps', label: 'Network KB/s Forecast' },
            ].map((m) => (
              <button
                key={m.id}
                onClick={() => setForecastMetric(m.id)}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                  forecastMetric === m.id ? 'bg-purple-500/25 text-purple-200 border border-purple-500/40' : 'text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        }
      >
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={forecastSeries}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={22} />
            <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Legend />
            <Line type="monotone" dataKey="actual" name="Historical Observed" stroke="#38bdf8" dot={false} strokeWidth={2} />
            <Area type="monotone" dataKey="upper" name="80% Interval Upper" stroke="none" fill="#a855f722" />
            <Line type="monotone" dataKey="predicted" name="Random Forest Forecast" stroke="#c084fc" strokeDasharray="5 4" dot={false} strokeWidth={2.2} />
            <Line type="monotone" dataKey="lower" name="80% Interval Lower" stroke="#a855f766" strokeDasharray="2 2" dot={false} strokeWidth={1} />
          </ComposedChart>
        </ResponsiveContainer>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4 pt-4 border-t border-slate-800/80">
          {(forecasting?.model_metrics || []).map((m) => (
            <div key={m.target_metric} className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">{m.target_metric}</span>
                <span className="font-mono text-purple-300">R² {m.r2_score}</span>
              </div>
              <div className="text-slate-400 font-mono">
                MAE: {m.mae} | RMSE: {m.rmse} | Test n={m.test_samples}
              </div>
              <p className="text-[11px] text-slate-500">{m.notes}</p>
            </div>
          ))}
        </div>
      </ChartCard>

      {/* Section A: Isolation Forest Anomaly Detection */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard
          title="Isolation Forest Anomaly Map (CPU vs Memory)"
          subtitle="Multivariate outliers scored across hourly VM telemetry"
          provenance="ml"
        >
          <ResponsiveContainer width="100%" height={270}>
            <ScatterChart>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis type="number" dataKey="cpu_pct" name="Avg CPU %" unit="%" tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <YAxis type="number" dataKey="mem_pct" name="Avg Mem %" unit="%" tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <ZAxis type="number" dataKey="score" range={[40, 260]} name="Anomaly Score" />
              <Tooltip cursor={{ strokeDasharray: '3 3' }} contentStyle={TOOLTIP_STYLE} />
              <Scatter name="Detected Anomalies" data={scatterAnomalies} fill="#f43f5e" fillOpacity={0.75} />
            </ScatterChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Top AI-Detected Anomalies"
          subtitle={`Showing ${anomalies.length} highest-scoring Isolation Forest events`}
          provenance="ml"
        >
          <div className="flex flex-wrap gap-2 mb-3">
            {(anomaly_breakdown || []).map((b, i) => (
              <span key={i} className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-300">
                {b.anomaly_type} ({b.severity}): <strong className="text-white">{b.cnt}</strong>
              </span>
            ))}
          </div>
          <div className="space-y-2.5 max-h-[225px] overflow-y-auto pr-1">
            {(anomalies || []).slice(0, 20).map((a) => (
              <div key={a.id} className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-cyan-300">{a.vm_code} — {a.anomaly_type}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-purple-300">score {Number(a.anomaly_score).toFixed(3)}</span>
                    <StatusBadge status={a.severity} />
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">{a.explanation}</p>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>

      {/* Section D & E: Resource Bottlenecks + Smart Optimization Recommendations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Resource Bottleneck Detection" subtitle="VMs exhibiting CPU saturation, memory pressure, disk I/O contention, or network bursts" provenance="ml">
          <div className="flex flex-wrap gap-2 mb-3">
            {(bottleneck_summary || []).map((b) => (
              <span key={b.bottleneck_type} className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[11px] text-rose-200">
                {b.bottleneck_type}: <strong>{b.cnt}</strong> VMs
              </span>
            ))}
          </div>
          <div className="overflow-x-auto max-h-[300px]">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800 uppercase sticky top-0 bg-[#0c1324]">
                <tr>
                  <th className="py-2 px-2">VM</th>
                  <th className="py-2 px-2">Bottleneck</th>
                  <th className="py-2 px-2">Peak CPU</th>
                  <th className="py-2 px-2">Peak Mem</th>
                  <th className="py-2 px-2">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(bottlenecks || []).slice(0, 25).map((b) => (
                  <tr key={b.vm_code} className="hover:bg-slate-800/40">
                    <td className="py-2 px-2 font-mono font-semibold text-cyan-300">{b.vm_code}</td>
                    <td className="py-2 px-2 text-amber-200">{b.bottleneck_type}</td>
                    <td className="py-2 px-2 font-mono">{Number(b.max_cpu_pct || 0).toFixed(1)}%</td>
                    <td className="py-2 px-2 font-mono">{Number(b.max_mem_pct || 0).toFixed(1)}%</td>
                    <td className="py-2 px-2"><StatusBadge status={b.risk_level} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>

        <ChartCard title="Smart Resource Optimization Recommendations" subtitle="AI-generated right-sizing, scaling, and tier placement actions" provenance="ml">
          <div className="space-y-2.5 max-h-[345px] overflow-y-auto pr-1">
            {(recommendations || []).slice(0, 25).map((r) => (
              <div key={r.id} className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-white">{r.title}</span>
                  </div>
                  <StatusBadge status={r.priority} />
                </div>
                <p className="text-[11px] text-slate-400">{r.rationale}</p>
                <p className="text-[11px] text-cyan-300 font-medium">Action: {r.recommended_action}</p>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>

      {/* Section G: Recent Intelligent Alerts */}
      <ChartCard title="Recent Intelligent Alerts" subtitle="Prioritized threshold & AI anomaly alerts requiring attention" provenance="ml">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {(recent_alerts || []).slice(0, 9).map((a) => (
            <div key={a.id} className="rounded-xl bg-slate-900/75 border border-slate-800 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-cyan-300">{a.vm_code}</span>
                <StatusBadge status={a.severity} />
              </div>
              <div className="text-xs font-semibold text-white">{a.title}</div>
              <p className="text-[11px] text-slate-400 line-clamp-2">{a.description}</p>
              <p className="text-[10px] text-emerald-300">Rec: {a.recommended_action}</p>
            </div>
          ))}
        </div>
      </ChartCard>
    </div>
  )
}
