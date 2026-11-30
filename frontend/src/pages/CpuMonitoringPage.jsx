import React, { useEffect, useState } from 'react';
import { Activity, Cpu, Flame, Layers } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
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

export default function CpuMonitoringPage({ timeRange, onTimeRangeChange, refreshKey }) {
  const [resourceId, setResourceId] = useState('all');
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    api.getCpuMetrics(timeRange, resourceId).then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [timeRange, resourceId, refreshKey]);

  if (!data) {
    return <div className="h-72 animate-pulse rounded-2xl bg-slate-200 dark:bg-obsidian-850" />;
  }

  const { summary, timeseries, core_utilization, per_resource, threshold } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            CPU Compute Telemetry
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Processor utilization trends, peak burst detection, and per-core load balancing
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ResourceSelector resources={per_resource} value={resourceId} onChange={setResourceId} />
          <TimeRangePicker value={timeRange} onChange={onTimeRangeChange} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatMiniCard
          title="Current CPU Utilization"
          value={`${summary.current_cpu}%`}
          subtitle={`Alert threshold: ${threshold}%`}
          icon={Cpu}
          accent="cyan"
        />
        <StatMiniCard
          title="Average CPU Usage"
          value={`${summary.average_cpu}%`}
          subtitle={`Across selected ${timeRange} window`}
          icon={Activity}
          accent="purple"
        />
        <StatMiniCard
          title="Peak CPU Usage"
          value={`${summary.peak_cpu}%`}
          subtitle="Maximum observed burst"
          icon={Flame}
          accent={summary.peak_cpu >= threshold ? 'rose' : 'amber'}
        />
        <StatMiniCard
          title="Allocated vCPU Cores"
          value={summary.total_cores}
          subtitle={resourceId === 'all' ? 'Total cluster vCPUs' : 'Node vCPU allocation'}
          icon={Layers}
          accent="emerald"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard
          title="CPU Usage Trends Over Time"
          subtitle="Average vs Peak CPU utilization (%) with threshold marker"
          className="xl:col-span-2"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={timeseries} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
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
                <Line
                  type="monotone"
                  dataKey="cpu"
                  name="Avg CPU"
                  stroke="#06B6D4"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="cpu_peak"
                  name="Peak CPU"
                  stroke="#8B5CF6"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Per-Core Utilization"
          subtitle={
            resourceId === 'all'
              ? `Showing cores for ${per_resource[0]?.name || 'primary node'}`
              : 'Real-time vCPU core distribution'
          }
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={core_utilization.slice(0, 16)} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="core" tick={{ fontSize: 10, fill: '#94A3B8' }} interval={1} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} unit="%" />
                <Tooltip content={<ChartTooltip unit="%" />} />
                <Bar dataKey="usage" name="Core Load" radius={[4, 4, 0, 0]}>
                  {core_utilization.slice(0, 16).map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        entry.usage >= threshold
                          ? '#EF4444'
                          : entry.usage >= threshold - 10
                          ? '#F59E0B'
                          : '#06B6D4'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard
        title="Node CPU Breakdown"
        subtitle="Click any resource row to inspect its individual CPU & core telemetry"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 font-semibold">Resource Name</th>
                <th className="pb-2.5 font-semibold">Type</th>
                <th className="pb-2.5 font-semibold">Region</th>
                <th className="pb-2.5 font-semibold">vCPUs</th>
                <th className="pb-2.5 font-semibold w-52">CPU Utilization</th>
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
                  <td className="py-3 font-mono text-slate-500">{r.region}</td>
                  <td className="py-3 font-mono">{r.cpu_cores} cores</td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar
                        value={r.cpu_usage}
                        status={r.cpu_usage >= threshold ? 'Critical' : r.cpu_usage >= threshold - 10 ? 'Warning' : 'Healthy'}
                      />
                      <span className="w-12 text-right font-mono font-semibold">
                        {r.cpu_usage.toFixed(1)}%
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
