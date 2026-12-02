import React, { useEffect, useState } from 'react'
import { Calendar, Menu, RefreshCw } from 'lucide-react'
import { api } from './api'
import Sidebar, { NAV_ITEMS } from './components/Sidebar'
import OverviewPage from './pages/OverviewPage'
import { CpuPage, MemoryPage, NetworkPage, StoragePage } from './pages/ResourcePages'
import VirtualMachinesPage from './pages/VirtualMachinesPage'
import IntelligenceCenterPage from './pages/IntelligenceCenterPage'
import { AlertsPage, ReportsPage, SettingsPage } from './pages/ManagementPages'

export default function App() {
  const [activePage, setActivePage] = useState('overview')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [pool, setPool] = useState('ALL')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [refreshTick, setRefreshTick] = useState(0)
  const [healthMeta, setHealthMeta] = useState(null)
  const [activeAlertCount, setActiveAlertCount] = useState(0)

  const refreshMeta = async () => {
    try {
      const [h, a] = await Promise.all([api.health(), api.alerts({ status: 'Active', limit: 1 })])
      setHealthMeta(h)
      setActiveAlertCount(a.total || 0)
    } catch {
      // ignore on boot
    }
  }

  useEffect(() => {
    refreshMeta()
  }, [refreshTick])

  const activeItem = NAV_ITEMS.find((n) => n.id === activePage)

  const renderPage = () => {
    switch (activePage) {
      case 'overview':
        return <OverviewPage pool={pool} startDate={startDate} endDate={endDate} refreshTick={refreshTick} onNavigate={setActivePage} />
      case 'cpu':
        return <CpuPage pool={pool} startDate={startDate} endDate={endDate} refreshTick={refreshTick} onNavigate={setActivePage} />
      case 'memory':
        return <MemoryPage pool={pool} startDate={startDate} endDate={endDate} refreshTick={refreshTick} />
      case 'storage':
        return <StoragePage pool={pool} refreshTick={refreshTick} />
      case 'network':
        return <NetworkPage pool={pool} startDate={startDate} endDate={endDate} refreshTick={refreshTick} />
      case 'vms':
        return <VirtualMachinesPage pool={pool} refreshTick={refreshTick} />
      case 'intelligence':
        return <IntelligenceCenterPage refreshTick={refreshTick} />
      case 'alerts':
        return <AlertsPage refreshTick={refreshTick} onAlertChange={refreshMeta} />
      case 'reports':
        return <ReportsPage pool={pool} refreshTick={refreshTick} />
      case 'settings':
        return <SettingsPage onSaved={() => setRefreshTick((t) => t + 1)} />
      default:
        return null
    }
  }

  return (
    <div className="min-h-screen flex text-slate-100">
      <Sidebar
        activePage={activePage}
        onSelect={setActivePage}
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
        activeAlertCount={activeAlertCount}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-[#030712]/85 backdrop-blur-xl border-b border-slate-800/80 px-4 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                {activeItem?.label || 'Cloud Resource Monitoring Dashboard'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {healthMeta?.etl_audit
                  ? `${Number(healthMeta.etl_audit.mysql_raw_rows_loaded).toLocaleString()} MySQL telemetry rows | ${healthMeta.etl_audit.vm_count} VMs (${healthMeta.etl_audit.status})`
                  : 'Cloud Resource Monitoring Dashboard — Historical Telemetry + Live Host Storage'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Pool Filter */}
            <select
              value={pool}
              onChange={(e) => setPool(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/40"
            >
              <option value="ALL">All Pools (1,750 VMs)</option>
              <option value="fastStorage">fastStorage SAN (1,250 VMs)</option>
              <option value="rnd">rnd SAN/NAS (500 VMs)</option>
            </select>

            {/* Date Range */}
            <div className="hidden sm:flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="date"
                value={startDate}
                min="2013-06-30"
                max="2013-09-29"
                onChange={(e) => setStartDate(e.target.value)}
                className="bg-transparent text-slate-200 focus:outline-none text-xs"
              />
              <span className="text-slate-500">to</span>
              <input
                type="date"
                value={endDate}
                min="2013-06-30"
                max="2013-09-29"
                onChange={(e) => setEndDate(e.target.value)}
                className="bg-transparent text-slate-200 focus:outline-none text-xs"
              />
              {(startDate || endDate) && (
                <button
                  onClick={() => {
                    setStartDate('')
                    setEndDate('')
                  }}
                  className="text-[10px] text-cyan-400 hover:text-cyan-300 ml-1"
                >
                  Clear
                </button>
              )}
            </div>

            <button
              onClick={() => setRefreshTick((t) => t + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-cyan-300 font-medium transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1600px] w-full mx-auto">{renderPage()}</main>
      </div>
    </div>
  )
}
