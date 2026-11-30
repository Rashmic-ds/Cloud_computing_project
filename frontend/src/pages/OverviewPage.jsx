import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  Server,
  ShieldCheck,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChartCard,
  ChartTooltip,
  ProgressBar,
  StatusBadge,
  TimeRangePicker,
  formatDateTime,
} from '../components/ui';

const KPI_ICONS = {
  total_resources: { icon: Server, gradient: 'from-cyan-500 to-blue-600' },
  cpu_utilization: { icon: Cpu, gradient: 'from-blue-500 to-purple-600' },
  memory_utilization: { icon: MemoryStick, gradient: 'from-purple-500 to-fuchsia-600' },
  storage_usage: { icon: HardDrive, gradient: 'from-indigo-500 to-cyan-500' },
  network_traffic: { icon: Network, gradient: 'from-cyan-400 to-teal-500' },
  system_availability: { icon: ShieldCheck, gradient: 'from-emerald-500 to-cyan-500' },
  active_instances: { icon: Activity, gradient: 'from-sky-500 to-indigo-600' },
  critical_alerts: { icon: AlertTriangle, gradient: 'from-rose-500 to-orange-500' },
};

const KPI_TARGET_TAB = {
  total_resources: 'resources',
  cpu_utilization: 'cpu',
  memory_utilization: 'memory',
  storage_usage: 'storage',
  network_traffic: 'network',
  system_availability: 'availability',
  active_instances: 'availability',
  critical_alerts: 'alerts',
};

export default function OverviewPage({ data, timeRange, onTimeRangeChange, onNavigate }) {
  if (!data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-obsidian-850"
          />
        ))}
      </div>
    );
  }

  const { kpis, timeseries, health_distribution, resources, recent_alerts } = data;

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Infrastructure Health Overview
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time telemetry across compute, memory, storage, and network planes
          </p>
        </div>
        <TimeRangePicker value={timeRange} onChange={onTimeRangeChange} />
      </div>

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const meta = KPI_ICONS[kpi.key] || KPI_ICONS.total_resources;
          const Icon = meta.icon;
          const deltaVal = Number(kpi.delta || 0);
          const isPositive = deltaVal > 0;
          const isNeutral = deltaVal === 0;

          return (
            <button
              key={kpi.key}
              type="button"
              onClick={() => onNavigate(KPI_TARGET_TAB[kpi.key] || 'overview')}
              className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-500/40 hover:shadow-lg dark:border-slate-800/80 dark:bg-obsidian-850/95"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${meta.gradient} text-white shadow-sm`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {kpi.label}
                    </div>
                    <div className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                      {kpi.display_value}
                    </div>
                  </div>
                </div>
                <StatusBadge status={kpi.status} size="xs" />
              </div>

              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                    {kpi.percentage}% capacity / health
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 font-medium ${
                      isNeutral
                        ? 'text-slate-500 dark:text-slate-400'
                        : isPositive
                        ? 'text-cyan-600 dark:text-cyan-400'
                        : 'text-purple-600 dark:text-purple-400'
                    }`}
                  >
                    {!isNeutral &&
                      (isPositive ? (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDownRight className="h-3.5 w-3.5" />
                      ))}
                    {kpi.delta_label}
                  </span>
                </div>
                <ProgressBar value={kpi.percentage} status={kpi.status} />
              </div>
            </button>
          );
        })}
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard
          title="CPU & Memory Utilization Trend"
          subtitle="Cluster-wide average compute and RAM consumption over selected window"
          className="xl:col-span-2"
          action={
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
            >
              Full Analytics →
            </button>
          }
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeseries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="ovCpuGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="ovMemGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} minTickGap={24} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} unit="%" />
                <Tooltip content={<ChartTooltip unit="%" />} />
                <Area
                  type="monotone"
                  dataKey="cpu"
                  name="CPU Usage"
                  stroke="#06B6D4"
                  strokeWidth={2.5}
                  fill="url(#ovCpuGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="memory"
                  name="Memory Usage"
                  stroke="#8B5CF6"
                  strokeWidth={2.5}
                  fill="url(#ovMemGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Health Distribution Doughnut */}
        <ChartCard
          title="Resource Health Distribution"
          subtitle="Live operational state across all cloud instances"
        >
          <div className="flex h-56 items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={health_distribution}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={58}
                  outerRadius={84}
                  paddingAngle={4}
                >
                  {health_distribution.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} stroke="transparent" />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip unit=" nodes" />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {health_distribution.map((item) => (
              <div
                key={item.name}
                className="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5 text-center dark:border-slate-800 dark:bg-obsidian-900"
              >
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                  {item.name}
                </div>
                <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>

      {/* Bottom Row: Network Bar Chart + Recent Intelligent Alerts */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ChartCard
          title="Network Throughput (Ingress vs Egress)"
          subtitle="Aggregate bandwidth flow in Mbps across active interfaces"
          action={
            <button
              type="button"
              onClick={() => onNavigate('network')}
              className="text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
            >
              Inspect Network →
            </button>
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeseries.slice(-14)} margin={{ top: 10, right: 10, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <Tooltip content={<ChartTooltip unit=" Mbps" />} />
                <Bar dataKey="network_in" name="Incoming" fill="#06B6D4" radius={[4, 4, 0, 0]} />
                <Bar dataKey="network_out" name="Outgoing" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Intelligent Alerts Feed"
          subtitle="Threshold violations and health state notifications"
          action={
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
            >
              Manage Alerts →
            </button>
          }
        >
          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {recent_alerts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-xs text-slate-500">
                <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-500" />
                No active threshold alerts
              </div>
            ) : (
              recent_alerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-obsidian-900/80"
                >
                  <div className="flex items-start gap-2.5">
                    <Bell
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        alert.severity === 'Critical'
                          ? 'text-rose-500'
                          : alert.severity === 'Warning'
                          ? 'text-amber-500'
                          : 'text-emerald-500'
                      }`}
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          {alert.title}
                        </span>
                        <StatusBadge status={alert.severity} size="xs" />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-mono font-medium text-cyan-600 dark:text-cyan-400">
                          {alert.resource_name}
                        </span>{' '}
                        — {alert.description}
                      </p>
                      <div className="mt-1 text-[10px] text-slate-400">
                        {formatDateTime(alert.created_at)}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </ChartCard>
      </div>

      {/* Quick Resource Summary Table */}
      <ChartCard
        title="Active Cloud Fleet Snapshot"
        subtitle="Top monitored infrastructure nodes sorted by current health & utilization"
        action={
          <button
            type="button"
            onClick={() => onNavigate('resources')}
            className="text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
          >
            All Resources ({resources.length}) →
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 font-semibold">Resource</th>
                <th className="pb-2.5 font-semibold">Type & Region</th>
                <th className="pb-2.5 font-semibold">CPU</th>
                <th className="pb-2.5 font-semibold">Memory</th>
                <th className="pb-2.5 font-semibold">Storage</th>
                <th className="pb-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {resources.slice(0, 6).map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 font-medium text-slate-900 dark:text-white">
                    <div>{r.name}</div>
                    <div className="font-mono text-[10px] text-slate-400">{r.id}</div>
                  </td>
                  <td className="py-2.5 text-slate-600 dark:text-slate-300">
                    <div>{r.resource_type}</div>
                    <div className="text-[10px] text-slate-400">{r.region}</div>
                  </td>
                  <td className="py-2.5 font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                    {r.cpu_usage.toFixed(1)}%
                  </td>
                  <td className="py-2.5 font-mono font-semibold text-purple-600 dark:text-purple-400">
                    {r.memory_usage.toFixed(1)}%
                  </td>
                  <td className="py-2.5 font-mono text-slate-700 dark:text-slate-300">
                    {r.storage_usage.toFixed(1)}%
                  </td>
                  <td className="py-2.5">
                    <StatusBadge status={r.status} size="xs" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
