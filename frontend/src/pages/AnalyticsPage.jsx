import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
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
  DownloadCsvButton,
  TimeRangePicker,
} from '../components/ui';

export default function AnalyticsPage({ timeRange, onTimeRangeChange, refreshKey }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    api.getAnalytics(timeRange).then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [timeRange, refreshKey]);

  if (!data) {
    return <div className="h-80 animate-pulse rounded-2xl bg-slate-200 dark:bg-obsidian-850" />;
  }

  const { timeseries, storage_doughnut, health_distribution } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Performance Analytics & Historical Reports
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Interactive multi-dimensional infrastructure analytics with CSV report export
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TimeRangePicker value={timeRange} onChange={onTimeRangeChange} />
          <DownloadCsvButton range={timeRange} label="Download CSV Report" />
        </div>
      </div>

      {/* 6 Required Analytics Charts */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* 1. CPU Utilization Line Chart */}
        <ChartCard
          title="1. CPU Utilization Line Chart"
          subtitle="Average vs Peak compute trend (%)"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={timeseries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} minTickGap={22} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} unit="%" />
                <Tooltip content={<ChartTooltip unit="%" />} />
                <Line type="monotone" dataKey="cpu" name="Avg CPU" stroke="#06B6D4" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="cpu_peak" name="Peak CPU" stroke="#3B82F6" strokeWidth={1.8} strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* 2. Memory Usage Area Chart */}
        <ChartCard
          title="2. Memory Usage Area Chart"
          subtitle="Cluster-wide RAM utilization curve (%)"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeseries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="anaMemGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} minTickGap={22} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} unit="%" />
                <Tooltip content={<ChartTooltip unit="%" />} />
                <Area type="monotone" dataKey="memory" name="Memory Usage" stroke="#8B5CF6" strokeWidth={2.5} fill="url(#anaMemGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* 3. Storage Utilization Doughnut Chart */}
        <ChartCard
          title="3. Storage Utilization Doughnut Chart"
          subtitle="Allocated vs Free cloud storage footprint (GB)"
        >
          <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={storage_doughnut}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={4}
                  >
                    {storage_doughnut.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} stroke="transparent" />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip unit=" GB" />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-3">
              {storage_doughnut.map((item) => (
                <div
                  key={item.name}
                  className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-obsidian-900"
                >
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                    {item.name}
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
                    {item.value.toLocaleString()} GB
                  </div>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>

        {/* 4. Network Incoming vs Outgoing Bar Chart */}
        <ChartCard
          title="4. Network Incoming vs Outgoing Bar Chart"
          subtitle="Ingress & egress traffic comparison (Mbps)"
        >
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeseries.slice(-12)} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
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

        {/* 5. Cloud Availability Trend Chart */}
        <ChartCard
          title="5. Cloud Availability Trend Chart"
          subtitle="Historical SLA uptime trend (%)"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={timeseries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} minTickGap={22} />
                <YAxis domain={[80, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} unit="%" />
                <Tooltip content={<ChartTooltip unit="%" />} />
                <Line type="monotone" dataKey="availability" name="Availability" stroke="#10B981" strokeWidth={2.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* 6. Resource Health Distribution Chart */}
        <ChartCard
          title="6. Resource Health Distribution Chart"
          subtitle="Breakdown of Healthy, Warning, and Critical cloud instances"
        >
          <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={health_distribution}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={50}
                    outerRadius={80}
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
            <div className="space-y-2.5">
              {health_distribution.map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-obsidian-900"
                >
                  <span className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                    {item.name}
                  </span>
                  <span className="font-mono text-sm font-bold" style={{ color: item.color }}>
                    {item.value} nodes
                  </span>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
