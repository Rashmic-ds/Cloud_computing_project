import React, { useEffect, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, Gauge, Network } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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

export default function NetworkMonitoringPage({ timeRange, onTimeRangeChange, refreshKey }) {
  const [resourceId, setResourceId] = useState('all');
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    api.getNetworkMetrics(timeRange, resourceId).then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [timeRange, resourceId, refreshKey]);

  if (!data) {
    return <div className="h-72 animate-pulse rounded-2xl bg-slate-200 dark:bg-obsidian-850" />;
  }

  const { summary, timeseries, per_resource, threshold_mbps } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Network I/O & Bandwidth Telemetry
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ingress & egress traffic flow, NIC saturation, and throughput trends
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ResourceSelector resources={per_resource} value={resourceId} onChange={setResourceId} />
          <TimeRangePicker value={timeRange} onChange={onTimeRangeChange} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatMiniCard
          title="Incoming Traffic (Download)"
          value={`${summary.incoming_mbps} Mbps`}
          subtitle="Aggregate ingress flow"
          icon={ArrowDownCircle}
          accent="cyan"
        />
        <StatMiniCard
          title="Outgoing Traffic (Upload)"
          value={`${summary.outgoing_mbps} Mbps`}
          subtitle="Aggregate egress flow"
          icon={ArrowUpCircle}
          accent="purple"
        />
        <StatMiniCard
          title="Total Throughput"
          value={`${(summary.total_throughput_mbps / 1000).toFixed(2)} Gbps`}
          subtitle={`Interface alert limit: ${threshold_mbps} Mbps`}
          icon={Network}
          accent="emerald"
        />
        <StatMiniCard
          title="Bandwidth Utilization"
          value={`${summary.bandwidth_utilization_pct}%`}
          subtitle={`Capacity: ${(summary.bandwidth_capacity_mbps / 1000).toFixed(1)} Gbps`}
          icon={Gauge}
          accent="amber"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ChartCard
          title="Network Traffic Trends (Ingress vs Egress)"
          subtitle="Continuous traffic profile across selected interval (Mbps)"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeseries} margin={{ top: 10, right: 16, left: -6, bottom: 0 }}>
                <defs>
                  <linearGradient id="netInGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="netOutGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} minTickGap={22} />
                <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <Tooltip content={<ChartTooltip unit=" Mbps" />} />
                <Area
                  type="monotone"
                  dataKey="network_in"
                  name="Incoming (Download)"
                  stroke="#06B6D4"
                  strokeWidth={2.5}
                  fill="url(#netInGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="network_out"
                  name="Outgoing (Upload)"
                  stroke="#8B5CF6"
                  strokeWidth={2.5}
                  fill="url(#netOutGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Upload vs Download Comparison"
          subtitle="Recent interval incoming vs outgoing throughput (Mbps)"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeseries.slice(-14)} margin={{ top: 10, right: 16, left: -6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <Tooltip content={<ChartTooltip unit=" Mbps" />} />
                <Bar dataKey="network_in" name="Download (In)" fill="#06B6D4" radius={[4, 4, 0, 0]} />
                <Bar dataKey="network_out" name="Upload (Out)" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Interface Throughput by Resource" subtitle="Per-node ingress, egress, and NIC utilization">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 font-semibold">Resource Name</th>
                <th className="pb-2.5 font-semibold">Region</th>
                <th className="pb-2.5 font-semibold">Incoming</th>
                <th className="pb-2.5 font-semibold">Outgoing</th>
                <th className="pb-2.5 font-semibold">NIC Capacity</th>
                <th className="pb-2.5 font-semibold w-48">Bandwidth Load</th>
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
                  <td className="py-3 font-mono text-slate-500">{r.region}</td>
                  <td className="py-3 font-mono text-cyan-600 dark:text-cyan-400">{r.network_in_mbps} Mbps</td>
                  <td className="py-3 font-mono text-purple-600 dark:text-purple-400">{r.network_out_mbps} Mbps</td>
                  <td className="py-3 font-mono">{r.bandwidth_capacity_mbps} Mbps</td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar value={r.utilization_pct} status={r.status} />
                      <span className="w-12 text-right font-mono font-semibold">
                        {r.utilization_pct}%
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
