import React, { useEffect, useState } from 'react';
import {
  Clock,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Sun,
  Zap,
} from 'lucide-react';
import { DownloadCsvButton } from './ui';
import { NAV_ITEMS } from './Sidebar';

export default function Header({
  activeTab,
  theme,
  onToggleTheme,
  onRefresh,
  isRefreshing,
  onSimulateSpike,
  globalSearch,
  onGlobalSearchChange,
  onSearchSubmit,
  onOpenMobile,
  timeRange,
  autoRefresh,
  onToggleAutoRefresh,
}) {
  const [now, setNow] = useState(() => new Date());
  const [spikeOpen, setSpikeOpen] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter' && globalSearch.trim()) {
      onSearchSubmit();
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur-md dark:border-slate-800/80 dark:bg-obsidian-900/85 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: mobile menu + title */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobile}
            className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
                {currentNav.label}
              </h1>
              <button
                type="button"
                onClick={onToggleAutoRefresh}
                title="Toggle live telemetry auto-refresh"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                  autoRefresh
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-slate-300 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                <span className="relative flex h-2 w-2">
                  {autoRefresh && (
                    <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  )}
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      autoRefresh ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                </span>
                {autoRefresh ? 'LIVE' : 'PAUSED'}
              </button>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Clock className="h-3.5 w-3.5 text-cyan-500" />
              <span className="font-mono">
                {now.toLocaleDateString(undefined, {
                  weekday: 'short',
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}{' '}
                • {now.toLocaleTimeString()}
              </span>
            </div>
          </div>
        </div>

        {/* Right: search + actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Resource Search */}
          <div className="relative hidden md:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => onGlobalSearchChange(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search resources (Enter)..."
              className="w-52 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 outline-none transition focus:w-64 focus:border-cyan-500 dark:border-slate-800 dark:bg-obsidian-850 dark:text-slate-100"
            />
          </div>

          {/* Simulate Spike Menu for Live Demo */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setSpikeOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs font-semibold text-purple-700 transition hover:bg-purple-500/20 dark:text-purple-300"
            >
              <Zap className="h-3.5 w-3.5" />
              Simulate Event
            </button>
            {spikeOpen && (
              <div
                onMouseLeave={() => setSpikeOpen(false)}
                className="absolute right-0 mt-2 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-obsidian-850"
              >
                {[
                  { id: 'cpu', label: 'Trigger CPU Spike (>85%)', res: 'res-web-01' },
                  { id: 'memory', label: 'Trigger Memory Spike (>88%)', res: 'res-app-01' },
                  { id: 'network', label: 'Trigger Network Surge', res: 'res-web-02' },
                  { id: 'outage', label: 'Simulate Node Outage', res: 'res-vm-02' },
                  { id: 'recover', label: 'Recover All Spiked Nodes', res: null },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSpikeOpen(false);
                      onSimulateSpike(opt.res, opt.id);
                    }}
                    className="block w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <DownloadCsvButton range={timeRange} label="CSV" />

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-obsidian-850 dark:text-slate-200 dark:hover:bg-slate-800"
            title="Refresh metrics now"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-cyan-500' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-obsidian-850 dark:text-slate-200 dark:hover:bg-slate-800"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-purple-600" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
