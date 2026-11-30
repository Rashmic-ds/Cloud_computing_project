import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Search,
} from 'lucide-react';
import { api } from '../api/client';
import { ChartCard, StatMiniCard, StatusBadge, formatDateTime } from '../components/ui';

export default function AlertsPage({ refreshKey, onDataMutated }) {
  const [alerts, setAlerts] = useState([]);
  const [counts, setCounts] = useState({ Critical: 0, Warning: 0, Healthy: 0 });
  const [severity, setSeverity] = useState('all');
  const [ackFilter, setAckFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    api
      .getAlerts({ severity, acknowledged: ackFilter, search })
      .then((res) => {
        if (active) {
          setAlerts(res.alerts || []);
          setCounts(res.active_counts || { Critical: 0, Warning: 0, Healthy: 0 });
        }
      });
    return () => {
      active = false;
    };
  }, [severity, ackFilter, search, refreshKey]);

  const handleAcknowledge = async (id) => {
    await api.acknowledgeAlert(id);
    onDataMutated();
  };

  const handleAcknowledgeAll = async () => {
    await api.acknowledgeAllAlerts();
    onDataMutated();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Intelligent Alert & Incident Center
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Automated threshold evaluation across CPU, Memory, Storage, Network, and Availability
          </p>
        </div>
        <button
          type="button"
          onClick={handleAcknowledgeAll}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
        >
          <CheckCheck className="h-4 w-4" />
          Acknowledge All Active
        </button>
      </div>

      {/* Severity Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatMiniCard
          title="Critical Alerts (Active)"
          value={counts.Critical}
          subtitle="Immediate attention required"
          icon={AlertOctagon}
          accent="rose"
        />
        <StatMiniCard
          title="Warning Alerts (Active)"
          value={counts.Warning}
          subtitle="Approaching configured threshold"
          icon={AlertTriangle}
          accent="amber"
        />
        <StatMiniCard
          title="Healthy Notifications"
          value={counts.Healthy}
          subtitle="Verified recoveries & status checks"
          icon={CheckCircle2}
          accent="emerald"
        />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800/80 dark:bg-obsidian-850">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search alerts by resource, metric, or message..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
          />
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-obsidian-900">
          {['all', 'Critical', 'Warning', 'Healthy'].map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverity(sev)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                severity === sev
                  ? 'bg-gradient-to-r from-cyan-500 to-purple-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {sev === 'all' ? 'All Severities' : sev}
            </button>
          ))}
        </div>

        <select
          value={ackFilter}
          onChange={(e) => setAckFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-obsidian-900 dark:text-slate-200"
        >
          <option value="all">All States</option>
          <option value="unread">Unacknowledged</option>
          <option value="acknowledged">Acknowledged</option>
        </select>
      </div>

      {/* Alert Timeline List */}
      <ChartCard title={`Alert Log (${alerts.length})`} subtitle="Sorted newest first">
        <div className="space-y-3">
          {alerts.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No alerts found matching your filter criteria.
            </div>
          ) : (
            alerts.map((alert) => {
              const borderStyle =
                alert.severity === 'Critical'
                  ? 'border-l-4 border-l-rose-500'
                  : alert.severity === 'Warning'
                  ? 'border-l-4 border-l-amber-500'
                  : 'border-l-4 border-l-emerald-500';

              return (
                <div
                  key={alert.id}
                  className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-obsidian-900/70 ${borderStyle} ${
                    alert.acknowledged ? 'opacity-65' : ''
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={alert.severity} size="xs" />
                      <span className="rounded-md bg-slate-200/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {alert.metric_type}
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {alert.title}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                        {alert.resource_name}
                      </span>{' '}
                      • {alert.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
                      <span>Triggered: {formatDateTime(alert.created_at)}</span>
                      <span className="font-mono">
                        Reading: {alert.current_value} | Limit: {alert.threshold_value}
                      </span>
                    </div>
                  </div>

                  <div>
                    {alert.acknowledged ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        Acknowledged
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAcknowledge(alert.id)}
                        className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300"
                      >
                        Acknowledge
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </ChartCard>
    </div>
  );
}
