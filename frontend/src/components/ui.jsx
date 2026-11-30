import React from 'react';
import { Download } from 'lucide-react';
import { api } from '../api/client';

export const TIME_RANGES = [
  { key: '1h', label: 'Last 1 hour' },
  { key: '24h', label: 'Last 24 hours' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
];

export function StatusBadge({ status, size = 'sm' }) {
  const normalized = status || 'Healthy';
  const styles = {
    Healthy:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    Active:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    Warning:
      'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    Critical:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    Offline:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    Inactive:
      'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30',
  };

  const dotColors = {
    Healthy: 'bg-emerald-500',
    Active: 'bg-emerald-500',
    Warning: 'bg-amber-500',
    Critical: 'bg-rose-500',
    Offline: 'bg-rose-500',
    Inactive: 'bg-slate-400',
  };

  const pad = size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${pad} ${
        styles[normalized] || styles.Healthy
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColors[normalized] || dotColors.Healthy}`} />
      {normalized}
    </span>
  );
}

export function ProgressBar({ value = 0, status = 'Healthy', height = 'h-2' }) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const barColor =
    status === 'Critical'
      ? 'from-rose-500 to-orange-500'
      : status === 'Warning'
      ? 'from-amber-400 to-orange-500'
      : 'from-cyan-400 via-sky-500 to-purple-500';

  return (
    <div className={`w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800/90 ${height}`}>
      <div
        className={`${height} rounded-full bg-gradient-to-r ${barColor} transition-all duration-500 ease-out`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function TimeRangePicker({ value, onChange }) {
  return (
    <div className="inline-flex flex-wrap items-center rounded-xl border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-800 dark:bg-obsidian-850">
      {TIME_RANGES.map((item) => {
        const active = value === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onChange(item.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
              active
                ? 'bg-gradient-to-r from-cyan-500 to-purple-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function ResourceSelector({ resources = [], value, onChange }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition focus:border-cyan-500 dark:border-slate-800 dark:bg-obsidian-850 dark:text-slate-200"
    >
      <option value="all">All Cloud Resources ({resources.length})</option>
      {resources.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name} ({r.resource_type})
        </option>
      ))}
    </select>
  );
}

export function ChartCard({ title, subtitle, action, children, className = '' }) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-colors dark:border-slate-800/80 dark:bg-obsidian-850/95 ${className}`}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          )}
        </div>
        {action && <div className="flex items-center gap-2">{action}</div>}
      </div>
      {children}
    </div>
  );
}

export function StatMiniCard({ title, value, subtitle, icon: Icon, accent = 'cyan' }) {
  const accents = {
    cyan: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20',
    purple: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20',
    emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
    rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
  };

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800/80 dark:bg-obsidian-850/95">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{title}</span>
        {Icon && (
          <div className={`rounded-xl border p-2 ${accents[accent] || accents.cyan}`}>
            <Icon className="h-4 w-4" />
          </div>
        )}
      </div>
      <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
        {value}
      </div>
      {subtitle && (
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>
      )}
    </div>
  );
}

export function ChartTooltip({ active, payload, label, unit = '' }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-xl backdrop-blur-md dark:border-slate-700 dark:bg-obsidian-900/95">
      <div className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">{label}</div>
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color || '#06B6D4' }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold text-slate-900 dark:text-white">
              {typeof entry.value === 'number' ? entry.value.toFixed(1) : entry.value}
              {unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DownloadCsvButton({ range = '24h', label = 'Export CSV' }) {
  return (
    <a
      href={api.getExportUrl(range)}
      download={`cloud-monitoring-report-${range}.csv`}
      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300"
    >
      <Download className="h-3.5 w-3.5" />
      {label}
    </a>
  );
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
