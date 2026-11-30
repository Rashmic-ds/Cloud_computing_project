import React, { useEffect, useState } from 'react';
import { CheckCircle2, CloudCog, Save, Sliders } from 'lucide-react';
import { api } from '../api/client';
import { ChartCard } from '../components/ui';

export default function SettingsPage({ onDataMutated }) {
  const [settings, setSettings] = useState(null);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    api.getSettings().then((res) => setSettings(res.settings));
  }, []);

  if (!settings) {
    return <div className="h-72 animate-pulse rounded-2xl bg-slate-200 dark:bg-obsidian-850" />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    const res = await api.updateSettings({
      ...settings,
      cpu_threshold: Number(settings.cpu_threshold),
      memory_threshold: Number(settings.memory_threshold),
      storage_threshold: Number(settings.storage_threshold),
      network_threshold_mbps: Number(settings.network_threshold_mbps),
      refresh_interval_sec: Number(settings.refresh_interval_sec),
    });
    setSettings(res.settings);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 3000);
    onDataMutated();
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Alert Thresholds & Telemetry Engine Settings
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Configure automated alert triggers, polling cadence, and cloud monitoring provider adapters
        </p>
      </div>

      {savedBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          Settings saved to SQLite database and applied across all monitored resources.
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <ChartCard
          title="Intelligent Alert Thresholds"
          subtitle="Resources crossing these limits automatically trigger Critical or Warning alerts"
          action={<Sliders className="h-4 w-4 text-cyan-500" />}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                CPU Critical Threshold (%)
              </label>
              <input
                type="number"
                min="10"
                max="100"
                step="1"
                value={settings.cpu_threshold}
                onChange={(e) => setSettings({ ...settings, cpu_threshold: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-slate-400">Default: 80% (Warning starts 10% below)</p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Memory Critical Threshold (%)
              </label>
              <input
                type="number"
                min="10"
                max="100"
                step="1"
                value={settings.memory_threshold}
                onChange={(e) => setSettings({ ...settings, memory_threshold: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-slate-400">Default: 85% (Warning starts 10% below)</p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Storage Critical Threshold (%)
              </label>
              <input
                type="number"
                min="10"
                max="100"
                step="1"
                value={settings.storage_threshold}
                onChange={(e) => setSettings({ ...settings, storage_threshold: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-slate-400">Default: 90% (Warning starts 10% below)</p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Network Traffic Threshold (Mbps)
              </label>
              <input
                type="number"
                min="50"
                max="50000"
                step="10"
                value={settings.network_threshold_mbps}
                onChange={(e) => setSettings({ ...settings, network_threshold_mbps: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-slate-400">Per-interface ingress/egress alert trigger</p>
            </div>
          </div>
        </ChartCard>

        <ChartCard
          title="Provider Adapter & Collection Cadence"
          subtitle="Pluggable monitoring architecture ready for real cloud APIs"
          action={<CloudCog className="h-4 w-4 text-purple-500" />}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Telemetry Provider Adapter
              </label>
              <select
                value={settings.provider_mode}
                onChange={(e) => setSettings({ ...settings, provider_mode: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
              >
                <option value="simulated">Simulated Cloud Telemetry Engine (Active)</option>
                <option value="aws_cloudwatch">AWS CloudWatch Adapter (Bridge Mode)</option>
                <option value="azure_monitor">Azure Monitor Adapter (Bridge Mode)</option>
                <option value="gcp_monitoring">GCP Cloud Monitoring Adapter (Bridge Mode)</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Backend Polling Interval (seconds)
              </label>
              <input
                type="number"
                min="2"
                max="300"
                value={settings.refresh_interval_sec}
                onChange={(e) => setSettings({ ...settings, refresh_interval_sec: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
              />
            </div>
          </div>

          <label className="mt-4 flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.auto_alerts_enabled)}
              onChange={(e) => setSettings({ ...settings, auto_alerts_enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-500"
            />
            Enable automatic threshold-based alert generation
          </label>
        </ChartCard>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-purple-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
          >
            <Save className="h-4 w-4" />
            Save Configuration
          </button>
        </div>
      </form>
    </div>
  );
}
