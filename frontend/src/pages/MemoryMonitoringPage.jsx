import React, { useEffect, useState } from 'react';
import { CheckCircle, Database, Gauge, MemoryStick } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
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

export default function MemoryMonitoringPage({ timeRange, onTimeRangeChange, refreshKey }) {
  const [resourceId, setResourceId] = useState('all');
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    api.getMemoryMetrics(timeRange, resourceId).then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [timeRange, resourceId, refreshKey]);

  if (!data) {
    return <div className="h-72 animate-pulse rounded-2xl bg-slate-200 dark:bg-obsidian-850" />;
  }

  const { summary, timeseries, per_resource, threshold } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Memory Allocation & Consumption
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            RAM capacity, active footprint, available headroom, and pressure trends
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ResourceSelector resources={per_resource} value={resourceId} onChange={setResourceId} />
          <TimeRangePicker value={timeRange} onChange={onTimeRangeChange} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatMiniCard
          title="Total Memory"
          value={`${summary.total_memory_gb} GB`}
          subtitle="Provisioned physical RAM"
          icon={Database}
          accent="cyan"
        />
        <StatMiniCard
          title="Used Memory"
          value={`${summary.used_memory_gb} GB`}
          subtitle="Actively allocated pages"
          icon={MemoryStick}
          accent="purple"
        />
        <StatMiniCard
          title="Available Memory"
          value={`${summary.available_memory_gb} GB`}
          subtitle="Free & reclaimable headroom"
          icon={CheckCircle}
          accent="emerald"
        />
        <StatMiniCard
          title="Memory Utilization"
          value={`${summary.utilization_pct}%`}
          subtitle={`Alert threshold: ${threshold}%`}
          icon={Gauge}
          accent={summary.utilization_pct >= threshold ? 'rose' : 'amber'}
        />
      </div>

      <ChartCard
        title="Memory Consumption Trends"
        subtitle="Historical RAM utilization (%) across selected time interval"
      >
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeseries} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="memAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} minTickGap={22} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} unit="%" />
              <Tooltip content={<ChartTooltip unit="%" />} />
              <ReferenceLine
                y={threshold}
                stroke="#EF4444"
                strokeDasharray="4 4"
                label={{ value: `Threshold ${threshold}%`, fill: '#EF4444', fontSize: 10, position: 'insideTopRight' }}
              />
              <Area
                type="monotone"
                dataKey="memory"
                name="Memory Utilization"
                stroke="#8B5CF6"
                strokeWidth={2.5}
                fill="url(#memAreaGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <ChartCard
        title="Per-Resource Memory Footprint"
        subtitle="Click any instance to isolate its memory trend"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 font-semibold">Resource Name</th>
                <th className="pb-2.5 font-semibold">Type</th>
                <th className="pb-2.5 font-semibold">Total RAM</th>
                <th className="pb-2.5 font-semibold">Used RAM</th>
                <th className="pb-2.5 font-semibold">Available</th>
                <th className="pb-2.5 font-semibold w-52">Utilization</th>
                <th className="pb-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {per_resource.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => setResourceId(r.id)}
                  className={`cursor-pointer transition hover:bg-purple-500/5 ${
                    resourceId === r.id ? 'bg-purple-500/10' : ''
                  }`}
                >
                  <td className="py-3 font-semibold text-slate-900 dark:text-white">{r.name}</td>
                  <td className="py-3 text-slate-600 dark:text-slate-300">{r.resource_type}</td>
                  <td className="py-3 font-mono">{r.total_gb} GB</td>
                  <td className="py-3 font-mono text-purple-600 dark:text-purple-400">{r.used_gb} GB</td>
                  <td className="py-3 font-mono text-emerald-600 dark:text-emerald-400">{r.available_gb} GB</td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar
                        value={r.memory_usage}
                        status={r.memory_usage >= threshold ? 'Critical' : r.memory_usage >= threshold - 10 ? 'Warning' : 'Healthy'}
                      />
                      <span className="w-12 text-right font-mono font-semibold">
                        {r.memory_usage.toFixed(1)}%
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
