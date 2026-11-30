import React, { useEffect, useState } from 'react';
import { Archive, Disc, HardDrive, PieChart as PieIcon } from 'lucide-react';
import {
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
import { api } from '../api/client';
import {
  ChartCard,
  ChartTooltip,
  ProgressBar,
  ResourceSelector,
  StatMiniCard,
  StatusBadge,
  TimeRangePicker,
} from '../components/ui';

export default function StorageMonitoringPage({ timeRange, onTimeRangeChange, refreshKey }) {
  const [resourceId, setResourceId] = useState('all');
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    api.getStorageMetrics(timeRange, resourceId).then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [timeRange, resourceId, refreshKey]);

  if (!data) {
    return <div className="h-72 animate-pulse rounded-2xl bg-slate-200 dark:bg-obsidian-850" />;
  }

  const { summary, distribution, used_vs_free, per_resource, threshold } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Storage Capacity & Volume Distribution
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Block volumes, object buckets, and persistent storage utilization
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ResourceSelector resources={per_resource} value={resourceId} onChange={setResourceId} />
          <TimeRangePicker value={timeRange} onChange={onTimeRangeChange} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatMiniCard
          title="Total Storage Capacity"
          value={`${(summary.total_storage_gb / 1024).toFixed(2)} TB`}
          subtitle={`${summary.total_storage_gb} GB provisioned`}
          icon={HardDrive}
          accent="cyan"
        />
        <StatMiniCard
          title="Used Storage"
          value={`${(summary.used_storage_gb / 1024).toFixed(2)} TB`}
          subtitle={`${summary.used_storage_gb} GB allocated`}
          icon={Archive}
          accent="purple"
        />
        <StatMiniCard
          title="Free Storage"
          value={`${(summary.free_storage_gb / 1024).toFixed(2)} TB`}
          subtitle={`${summary.free_storage_gb} GB available`}
          icon={Disc}
          accent="emerald"
        />
        <StatMiniCard
          title="Storage Utilization"
          value={`${summary.utilization_pct}%`}
          subtitle={`Alert threshold: ${threshold}%`}
          icon={PieIcon}
          accent={summary.utilization_pct >= threshold ? 'rose' : 'amber'}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ChartCard
          title="Storage Utilization Doughnut"
          subtitle="Used vs Free capacity across selected scope (GB)"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={used_vs_free}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={62}
                  outerRadius={92}
                  paddingAngle={4}
                >
                  {used_vs_free.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} stroke="transparent" />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip unit=" GB" />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3">
            {used_vs_free.map((item) => (
              <div
                key={item.name}
                className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-obsidian-900"
              >
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                  {item.name}
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {item.value} GB
                </span>
              </div>
            ))}
          </div>
        </ChartCard>

        <ChartCard
          title="Storage Distribution by Resource Tier"
          subtitle="Allocated storage consumption grouped by instance category (GB)"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={distribution} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <Tooltip content={<ChartTooltip unit=" GB" />} />
                <Bar dataKey="used_gb" name="Used Storage" radius={[6, 6, 0, 0]}>
                  {distribution.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Volume Allocation by Cloud Resource" subtitle="Per-instance disk usage and capacity">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 font-semibold">Resource Name</th>
                <th className="pb-2.5 font-semibold">Type</th>
                <th className="pb-2.5 font-semibold">Capacity</th>
                <th className="pb-2.5 font-semibold">Used</th>
                <th className="pb-2.5 font-semibold">Free</th>
                <th className="pb-2.5 font-semibold w-52">Utilization</th>
                <th className="pb-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {per_resource.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => setResourceId(r.id)}
                  className={`cursor-pointer transition hover:bg-cyan-500/5 ${
                    resourceId === r.id ? 'bg-cyan-500/10' : ''
                  }`}
                >
                  <td className="py-3 font-semibold text-slate-900 dark:text-white">{r.name}</td>
                  <td className="py-3 text-slate-600 dark:text-slate-300">{r.resource_type}</td>
                  <td className="py-3 font-mono">{r.total_gb} GB</td>
                  <td className="py-3 font-mono text-purple-600 dark:text-purple-400">{r.used_gb} GB</td>
                  <td className="py-3 font-mono text-cyan-600 dark:text-cyan-400">{r.free_gb} GB</td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar
                        value={r.storage_usage}
                        status={r.storage_usage >= threshold ? 'Critical' : r.storage_usage >= threshold - 10 ? 'Warning' : 'Healthy'}
                      />
                      <span className="w-12 text-right font-mono font-semibold">
                        {r.storage_usage.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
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
