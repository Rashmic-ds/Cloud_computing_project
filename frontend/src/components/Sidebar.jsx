import React from 'react'
import {
  Activity,
  Bell,
  BrainCircuit,
  Cpu,
  FileBarChart2,
  HardDrive,
  LayoutDashboard,
  MemoryStick,
  Network,
  Server,
  Settings,
  X,
} from 'lucide-react'

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'cpu', label: 'CPU Monitoring', icon: Cpu },
  { id: 'memory', label: 'Memory Monitoring', icon: MemoryStick },
  { id: 'storage', label: 'Storage Monitoring', icon: HardDrive },
  { id: 'network', label: 'Network Monitoring', icon: Network },
  { id: 'vms', label: 'Virtual Machines', icon: Server },
  { id: 'intelligence', label: 'Cloud Intelligence Center', icon: BrainCircuit, highlight: true },
  { id: 'alerts', label: 'Alerts & Notifications', icon: Bell },
  { id: 'reports', label: 'Reports & Analytics', icon: FileBarChart2 },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export default function Sidebar({ activePage, onSelect, mobileOpen, onClose, activeAlertCount = 0 }) {
  const navContent = (
    <div className="flex flex-col h-full bg-[#070b16]/95 border-r border-slate-800/80 w-72 px-4 py-5 select-none">
      <div className="flex items-center justify-between px-2 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-white leading-tight tracking-tight">CLOUD MONITOR</h1>
            <p className="text-[11px] text-cyan-400 font-medium">Bitbrains GWA-T-12 + AI</p>
          </div>
        </div>
        <button onClick={onClose} className="lg:hidden p-1.5 text-slate-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const isActive = activePage === item.id
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelect(item.id)
                onClose()
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-sm font-medium transition-all duration-150 ${
                isActive
                  ? item.highlight
                    ? 'bg-gradient-to-r from-purple-600/30 via-blue-600/25 to-cyan-500/20 text-white border border-purple-400/40 shadow-lg shadow-purple-950/40'
                    : 'bg-gradient-to-r from-cyan-500/20 to-blue-600/15 text-cyan-200 border border-cyan-500/30'
                  : item.highlight
                    ? 'text-purple-200/90 hover:bg-purple-500/10 border border-transparent hover:border-purple-500/25'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? item.highlight
                        ? 'text-purple-300'
                        : 'text-cyan-400'
                      : item.highlight
                        ? 'text-purple-400'
                        : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'alerts' && activeAlertCount > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-500/25 text-rose-300 border border-rose-500/40">
                  {activeAlertCount}
                </span>
              )}
              {item.highlight && (
                <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-purple-500/25 text-purple-200 border border-purple-400/30">
                  AI
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="mt-4 pt-4 border-t border-slate-800/80 px-2">
        <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 text-[11px] space-y-1">
          <div className="flex items-center gap-2 text-cyan-300 font-semibold">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
            Historical Trace Mode
          </div>
          <p className="text-slate-400 leading-relaxed">
            Telemetry: Bitbrains GWA-T-12 (Jul–Sep 2013). Storage capacity: Live local host via <code className="text-emerald-300">psutil</code>.
          </p>
        </div>
      </div>
    </div>
  )

  return (
    <>
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  )
}
