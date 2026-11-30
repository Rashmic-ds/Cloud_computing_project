import React, { useEffect, useState } from 'react';
import { Activity, Clock, Power, ShieldCheck, XCircle } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client';
import {
  ChartCard,
  ChartTooltip,
  ResourceSelector,
  StatMiniCard,
  StatusBadge,
  TimeRangePicker,
  formatDateTime,
} from '../components/ui';

export default function AvailabilityPage({ timeRange, onTimeRangeChange, refreshKey, onDataMutated }) {
  const [resourceId, setResourceId] = useState('all');
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    api.getAvailabilityMetrics(timeRange, resourceId).then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [timeRange, resourceId, refreshKey]);

  const toggleNodePower = async (node) => {
    const nextState = node.availability_state === 'Active' ? 'Inactive' : 'Active';
    await api.updateResource(node.id, { availability_state: nextState });
    onDataMutated();
  };

  if (!data) {
    return <div className="h-72 animate-pulse rounded-2xl bg-slate-200 dark:bg-obsidian-850" />;
  }

  const { summary, timeseries, health_distribution, per_resource } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Cloud Availability & SLA Telemetry
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Overall uptime, incident downtime, instance liveness, and historical availability trends
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ResourceSelector resources={per_resource} value={resourceId} onChange={setResourceId} />
          <TimeRangePicker value={timeRange} onChange={onTimeRangeChange} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatMiniCard
          title="System Availability"
          value={`${summary.overall_availability_pct}%`}
          subtitle="SLA target: 99.90%"
          icon={ShieldCheck}
          accent="emerald"
        />
        <StatMiniCard
          title="Uptime / Downtime"
          value={`${summary.uptime_hours}h`}
          subtitle={`${summary.downtime_minutes} min downtime in window`}
          icon={Clock}
          accent="cyan"
        />
        <StatMiniCard
          title="Active Instances"
          value={`${summary.active_instances} / ${summary.total_instances}`}
          subtitle="Passing health probes"
          icon={Activity}
          accent="purple"
        />
        <StatMiniCard
          title="Inactive Instances"
          value={summary.inactive_instances}
          subtitle={summary.inactive_instances > 0 ? 'Requires immediate check' : 'All instances online'}
          icon={XCircle}
          accent={summary.inactive_instances > 0 ? 'rose' : 'emerald'}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard
          title="Historical Availability Trend"
          subtitle="Availability percentage (%) over selected observation window"
          className="xl:col-span-2"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeseries} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="availGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} minTickGap={22} />
                <YAxis domain={[80, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} unit="%" />
                <Tooltip content={<ChartTooltip unit="%" />} />
                <Area
                  type="monotone"
                  dataKey="availability"
                  name="Availability"
                  stroke="#10B981"
                  strokeWidth={2.5}
                  fill="url(#availGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Resource Health Distribution" subtitle="Healthy vs Warning vs Critical nodes">
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={health_distribution}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={55}
                  outerRadius={82}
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
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            {health_distribution.map((item) => (
              <div
                key={item.name}
                className="rounded-xl border border-slate-200/80 bg-slate-50 p-2 dark:border-slate-800 dark:bg-obsidian-900"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.name}</div>
                <div className="text-base font-bold" style={{ color: item.color }}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>

      <ChartCard
        title="Instance Liveness & SLA Matrix"
        subtitle="Toggle node availability state to test real-time failover & alert detection"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 font-semibold">Resource Name</th>
                <th className="pb-2.5 font-semibold">Type</th>
                <th className="pb-2.5 font-semibold">Region</th>
                <th className="pb-2.5 font-semibold">State</th>
                <th className="pb-2.5 font-semibold">Uptime %</th>
                <th className="pb-2.5 font-semibold">Health Status</th>
                <th className="pb-2.5 font-semibold">Last Checked</th>
                <th className="pb-2.5 font-semibold text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {per_resource.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-3 font-semibold text-slate-900 dark:text-white">{r.name}</td>
                  <td className="py-3 text-slate-600 dark:text-slate-300">{r.resource_type}</td>
                  <td className="py-3 font-mono text-slate-500">{r.region}</td>
                  <td className="py-3">
                    <StatusBadge status={r.availability_state} size="xs" />
                  </td>
                  <td className="py-3 font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    {r.uptime_pct.toFixed(2)}%
                  </td>
                  <td className="py-3">
                    <StatusBadge status={r.status} size="xs" />
                  </td>
                  <td className="py-3 text-slate-500">{formatDateTime(r.last_monitored)}</td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleNodePower(r)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        r.availability_state === 'Active'
                          ? 'bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-400'
                          : 'bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400'
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      {r.availability_state === 'Active' ? 'Take Offline' : 'Bring Online'}
                    </button>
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
