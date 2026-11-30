import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import AlertsPage from './pages/AlertsPage';
import AnalyticsPage from './pages/AnalyticsPage';
import AvailabilityPage from './pages/AvailabilityPage';
import CpuMonitoringPage from './pages/CpuMonitoringPage';
import MemoryMonitoringPage from './pages/MemoryMonitoringPage';
import NetworkMonitoringPage from './pages/NetworkMonitoringPage';
import OverviewPage from './pages/OverviewPage';
import ResourcesPage from './pages/ResourcesPage';
import SettingsPage from './pages/SettingsPage';
import StorageMonitoringPage from './pages/StorageMonitoringPage';

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [timeRange, setTimeRange] = useState('24h');
  const [theme, setTheme] = useState('dark');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [overviewData, setOverviewData] = useState(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const fetchOverview = useCallback(async () => {
    try {
      const data = await api.getOverview(timeRange);
      setOverviewData(data);
      setErrorBanner('');
    } catch (err) {
      setErrorBanner('Unable to reach monitoring backend API. Ensure FastAPI server is running on port 8000.');
    }
  }, [timeRange]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview, refreshKey]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => {
      setRefreshKey((k) => k + 1);
    }, 5000);
    return () => clearInterval(timer);
  }, [autoRefresh]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await api.simulateTick();
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setErrorBanner('Refresh failed — backend unreachable.');
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  const handleSimulateSpike = async (resourceId, targetMetric) => {
    setIsRefreshing(true);
    try {
      await api.simulateTick({ resource_id: resourceId, target_metric: targetMetric });
      setRefreshKey((k) => k + 1);
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  const handleDataMutated = () => {
    setRefreshKey((k) => k + 1);
  };

  const criticalKpi = overviewData?.kpis?.find((k) => k.key === 'critical_alerts');
  const criticalCount = criticalKpi ? Number(criticalKpi.value || 0) : 0;
  const resourceCount = overviewData?.resources?.length || 0;

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900 transition-colors dark:bg-obsidian-950 dark:text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        criticalCount={criticalCount}
        resourceCount={resourceCount}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          activeTab={activeTab}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onRefresh={handleManualRefresh}
          isRefreshing={isRefreshing}
          onSimulateSpike={handleSimulateSpike}
          globalSearch={globalSearch}
          onGlobalSearchChange={setGlobalSearch}
          onSearchSubmit={() => setActiveTab('resources')}
          onOpenMobile={() => setMobileOpen(true)}
          timeRange={timeRange}
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
        />

        <main className="flex-1 p-4 sm:p-6">
          {errorBanner && (
            <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-600 dark:text-rose-300">
              {errorBanner}
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewPage
              data={overviewData}
              timeRange={timeRange}
              onTimeRangeChange={setTimeRange}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'cpu' && (
            <CpuMonitoringPage
              timeRange={timeRange}
              onTimeRangeChange={setTimeRange}
              refreshKey={refreshKey}
            />
          )}
          {activeTab === 'memory' && (
            <MemoryMonitoringPage
              timeRange={timeRange}
              onTimeRangeChange={setTimeRange}
              refreshKey={refreshKey}
            />
          )}
          {activeTab === 'storage' && (
            <StorageMonitoringPage
              timeRange={timeRange}
              onTimeRangeChange={setTimeRange}
              refreshKey={refreshKey}
            />
          )}
          {activeTab === 'network' && (
            <NetworkMonitoringPage
              timeRange={timeRange}
              onTimeRangeChange={setTimeRange}
              refreshKey={refreshKey}
            />
          )}
          {activeTab === 'availability' && (
            <AvailabilityPage
              timeRange={timeRange}
              onTimeRangeChange={setTimeRange}
              refreshKey={refreshKey}
              onDataMutated={handleDataMutated}
            />
          )}
          {activeTab === 'resources' && (
            <ResourcesPage
              initialSearch={globalSearch}
              refreshKey={refreshKey}
              onDataMutated={handleDataMutated}
            />
          )}
          {activeTab === 'alerts' && (
            <AlertsPage refreshKey={refreshKey} onDataMutated={handleDataMutated} />
          )}
          {activeTab === 'analytics' && (
            <AnalyticsPage
              timeRange={timeRange}
              onTimeRangeChange={setTimeRange}
              refreshKey={refreshKey}
            />
          )}
          {activeTab === 'settings' && <SettingsPage onDataMutated={handleDataMutated} />}
        </main>
      </div>
    </div>
  );
}
