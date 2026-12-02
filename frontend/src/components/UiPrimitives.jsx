import React from 'react'
import { AlertCircle, Loader2 } from 'lucide-react'

const PROVENANCE_STYLES = {
  bitbrains: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25',
  calculated: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25',
  live: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  simulated: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  ml: 'bg-purple-500/10 text-purple-300 border-purple-500/25',
}

const PROVENANCE_LABELS = {
  bitbrains: 'Bitbrains GWA-T-12',
  calculated: 'Calculated Metric',
  live: 'Live Host (psutil)',
  simulated: 'Simulated Demo',
  ml: 'AI / ML Model',
}

export function ProvenanceBadge({ type = 'bitbrains', label }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide uppercase border ${
        PROVENANCE_STYLES[type] || PROVENANCE_STYLES.bitbrains
      }`}
    >
      {label || PROVENANCE_LABELS[type] || type}
    </span>
  )
}

export function StatusBadge({ status }) {
  const map = {
    Online: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 dot-emerald',
    Offline: 'bg-rose-500/15 text-rose-300 border-rose-500/30 dot-rose',
    Unknown: 'bg-slate-500/15 text-slate-300 border-slate-500/30 dot-slate',
    Critical: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    High: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    Warning: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Medium: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Low: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Info: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    Active: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    Acknowledged: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Resolved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  }
  const dotColor =
    status === 'Online'
      ? 'bg-emerald-400'
      : status === 'Offline'
        ? 'bg-rose-400'
        : status === 'Unknown'
          ? 'bg-slate-400'
          : null

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
        map[status] || 'bg-slate-800 text-slate-300 border-slate-700'
      }`}
    >
      {dotColor && <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />}
      {status}
    </span>
  )
}

export function KpiCard({ title, value, subtitle, icon: Icon, gradient = 'from-cyan-500 to-blue-600', provenance }) {
  return (
    <div className="glass-card glass-card-hover rounded-2xl p-4 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">{title}</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tracking-tight">{value}</p>
        </div>
        {Icon && (
          <div className={`p-2.5 rounded-xl bg-gradient-to-br ${gradient} shadow-lg shadow-blue-950/50`}>
            <Icon className="w-5 h-5 text-white" />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs text-slate-400">{subtitle}</span>
        {provenance && <ProvenanceBadge type={provenance} />}
      </div>
    </div>
  )
}

export function ChartCard({ title, subtitle, provenance, action, children, className = '' }) {
  return (
    <div className={`glass-card rounded-2xl p-5 flex flex-col ${className}`}>
      <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-white tracking-tight">{title}</h3>
            {provenance && <ProvenanceBadge type={provenance} />}
          </div>
          {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="flex-1 min-h-[240px] w-full">{children}</div>
    </div>
  )
}

export function LoadingState({ label = 'Loading telemetry from MySQL...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-400">
      <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  )
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="glass-card rounded-2xl p-6 border border-rose-500/30 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 text-rose-300">
        <AlertCircle className="w-6 h-6 shrink-0" />
        <div>
          <p className="text-sm font-semibold">Telemetry Query Failed</p>
          <p className="text-xs text-rose-200/80 mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          onClick={onRetry}
          className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-medium border border-rose-500/30 transition"
        >
          Retry
        </button>
      )}
    </div>
  )
}

export function formatShortTime(ts) {
  if (!ts) return ''
  const s = String(ts)
  return s.length >= 16 ? s.slice(5, 16) : s
}
