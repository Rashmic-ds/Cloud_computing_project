import React from 'react';
import {
  Activity,
  BarChart3,
  BellRing,
  Cloud,
  Cpu,
  HardDrive,
  LayoutDashboard,
  MemoryStick,
  Network,
  Server,
  Settings,
  X,
} from 'lucide-react';

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'cpu', label: 'CPU Monitoring', icon: Cpu },
  { id: 'memory', label: 'Memory Monitoring', icon: MemoryStick },
  { id: 'storage', label: 'Storage Monitoring', icon: HardDrive },
  { id: 'network', label: 'Network Monitoring', icon: Network },
  { id: 'availability', label: 'Availability', icon: Activity },
  { id: 'resources', label: 'Cloud Resources', icon: Server },
  { id: 'alerts', label: 'Alerts & Notifications', icon: BellRing },
  { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function Sidebar({
  activeTab,
  onSelectTab,
  criticalCount = 0,
  mobileOpen,
  onCloseMobile,
  resourceCount = 0,
}) {
  const navContent = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white dark:border-slate-800/80 dark:bg-obsidian-900">
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 via-blue-600 to-purple-600 text-white shadow-glowCyan">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              StratosCloud
            </div>
            <div className="text-[11px] font-medium text-cyan-600 dark:text-cyan-400">
              Infra Telemetry v2.4
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Monitoring Console
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`group flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all ${
                active
                  ? 'bg-gradient-to-r from-cyan-500/15 via-blue-500/10 to-purple-500/15 text-cyan-700 ring-1 ring-cyan-500/30 dark:text-cyan-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`h-4 w-4 transition-colors ${
                    active
                      ? 'text-cyan-500 dark:text-cyan-400'
                      : 'text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300'
                  }`}
                />
                <span>{item.label}</span>
              </span>

              {item.id === 'alerts' && criticalCount > 0 && (
                <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                  {criticalCount}
                </span>
              )}
              {item.id === 'resources' && resourceCount > 0 && (
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {resourceCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer cluster status card */}
      <div className="border-t border-slate-200/80 p-4 dark:border-slate-800/80">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-obsidian-850">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Multi-Region Mesh
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            SQLite Time-Series Store • Simulated Cloud Adapter Active
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{navContent}</aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 w-72 max-w-[85vw]">{navContent}</div>
        </div>
      )}
    </>
  );
}
