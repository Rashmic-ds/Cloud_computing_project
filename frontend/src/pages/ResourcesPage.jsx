import React, { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  Plus,
  Power,
  Search,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { ChartCard, ProgressBar, StatusBadge, formatDateTime } from '../components/ui';

const RESOURCE_TYPES = [
  'Web Server',
  'Application Server',
  'Database Server',
  'Storage Instance',
  'Virtual Machine',
];

const REGIONS = ['us-east-1', 'us-west-2', 'eu-west-1', 'eu-central-1', 'ap-south-1'];

export default function ResourcesPage({ initialSearch = '', refreshKey, onDataMutated }) {
  const [resources, setResources] = useState([]);
  const [search, setSearch] = useState(initialSearch);
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('id');
  const [sortDir, setSortDir] = useState('asc');
  const [modalOpen, setModalOpen] = useState(false);

  const [form, setForm] = useState({
    name: '',
    resource_type: 'Web Server',
    region: 'us-east-1',
    cpu_cores: 8,
    memory_total_gb: 32,
    storage_total_gb: 500,
    bandwidth_capacity_mbps: 2500,
  });

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    let active = true;
    api
      .getResources({
        search,
        resource_type: typeFilter,
        status: statusFilter,
        sort_by: sortBy,
        sort_dir: sortDir,
      })
      .then((res) => {
        if (active) setResources(res.resources || []);
      });
    return () => {
      active = false;
    };
  }, [search, typeFilter, statusFilter, sortBy, sortDir, refreshKey]);

  const handleSort = (column) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir('desc');
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    await api.createResource({
      ...form,
      cpu_cores: Number(form.cpu_cores),
      memory_total_gb: Number(form.memory_total_gb),
      storage_total_gb: Number(form.storage_total_gb),
      bandwidth_capacity_mbps: Number(form.bandwidth_capacity_mbps),
    });
    setModalOpen(false);
    setForm({ ...form, name: '' });
    onDataMutated();
  };

  const handleToggleState = async (res) => {
    const next = res.availability_state === 'Active' ? 'Inactive' : 'Active';
    await api.updateResource(res.id, { availability_state: next });
    onDataMutated();
  };

  const handleDelete = async (id) => {
    await api.deleteResource(id);
    onDataMutated();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Cloud Resource Inventory & Management
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Search, filter, sort, provision, and control monitored cloud infrastructure nodes
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
        >
          <Plus className="h-4 w-4" />
          Provision Resource
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800/80 dark:bg-obsidian-850">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ID, resource name, region, or type..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-slate-200"
        >
          <option value="all">All Resource Types</option>
          {RESOURCE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-slate-200"
        >
          <option value="all">All Statuses</option>
          <option value="Healthy">Healthy</option>
          <option value="Warning">Warning</option>
          <option value="Critical">Critical</option>
          <option value="Inactive">Inactive</option>
        </select>
      </div>

      {/* Resource Table */}
      <ChartCard
        title={`Managed Cloud Nodes (${resources.length})`}
        subtitle="Click column headers to sort metrics"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {[
                  { key: 'id', label: 'Resource ID' },
                  { key: 'name', label: 'Resource Name' },
                  { key: 'resource_type', label: 'Type' },
                  { key: 'cpu_usage', label: 'CPU %' },
                  { key: 'memory_usage', label: 'Memory %' },
                  { key: 'storage_usage', label: 'Storage %' },
                  { key: 'status', label: 'Availability' },
                  { key: 'last_monitored', label: 'Last Monitored' },
                ].map((col) => (
                  <th key={col.key} className="pb-3 pr-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className="inline-flex items-center gap-1 hover:text-cyan-500"
                    >
                      {col.label}
                      <ArrowUpDown className="h-3 w-3 opacity-60" />
                    </button>
                  </th>
                ))}
                <th className="pb-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {resources.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-3 pr-3 font-mono text-[11px] font-semibold text-cyan-600 dark:text-cyan-400">
                    {r.id}
                  </td>
                  <td className="py-3 pr-3">
                    <div className="flex items-center gap-2">
                      <Server className="h-3.5 w-3.5 text-slate-400" />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{r.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {r.region} • {r.ip_address}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-300">{r.resource_type}</td>
                  <td className="py-3 pr-3 w-28">
                    <div className="space-y-1">
                      <span className="font-mono font-semibold">{r.cpu_usage.toFixed(1)}%</span>
                      <ProgressBar value={r.cpu_usage} status={r.cpu_usage >= 80 ? 'Critical' : 'Healthy'} height="h-1.5" />
                    </div>
                  </td>
                  <td className="py-3 pr-3 w-28">
                    <div className="space-y-1">
                      <span className="font-mono font-semibold">{r.memory_usage.toFixed(1)}%</span>
                      <ProgressBar value={r.memory_usage} status={r.memory_usage >= 85 ? 'Critical' : 'Healthy'} height="h-1.5" />
                    </div>
                  </td>
                  <td className="py-3 pr-3 w-28">
                    <div className="space-y-1">
                      <span className="font-mono font-semibold">{r.storage_usage.toFixed(1)}%</span>
                      <ProgressBar value={r.storage_usage} status={r.storage_usage >= 90 ? 'Critical' : 'Healthy'} height="h-1.5" />
                    </div>
                  </td>
                  <td className="py-3 pr-3">
                    <div className="flex flex-col gap-1">
                      <StatusBadge status={r.status} size="xs" />
                      <span className="text-[10px] text-slate-400">{r.availability_state}</span>
                    </div>
                  </td>
                  <td className="py-3 pr-3 text-[11px] text-slate-500">
                    {formatDateTime(r.last_monitored)}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleState(r)}
                        title={r.availability_state === 'Active' ? 'Stop instance' : 'Start instance'}
                        className={`rounded-lg p-1.5 transition ${
                          r.availability_state === 'Active'
                            ? 'bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 dark:text-amber-400'
                            : 'bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(r.id)}
                        title="Decommission resource"
                        className="rounded-lg bg-rose-500/10 p-1.5 text-rose-600 transition hover:bg-rose-500/20 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {resources.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    No cloud resources match your current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </ChartCard>

      {/* Provision Resource Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-obsidian-850">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Provision New Cloud Resource
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  Resource Name
                </label>
                <input
                  required
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. prod-worker-node-09"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                    Resource Type
                  </label>
                  <select
                    value={form.resource_type}
                    onChange={(e) => setForm({ ...form, resource_type: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
                  >
                    {RESOURCE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                    Region
                  </label>
                  <select
                    value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
                  >
                    {REGIONS.map((reg) => (
                      <option key={reg} value={reg}>
                        {reg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                    vCPU Cores
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="128"
                    value={form.cpu_cores}
                    onChange={(e) => setForm({ ...form, cpu_cores: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                    Memory (GB)
                  </label>
                  <input
                    type="number"
                    min="2"
                    max="2048"
                    value={form.memory_total_gb}
                    onChange={(e) => setForm({ ...form, memory_total_gb: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                    Storage (GB)
                  </label>
                  <input
                    type="number"
                    min="20"
                    max="50000"
                    value={form.storage_total_gb}
                    onChange={(e) => setForm({ ...form, storage_total_gb: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                    Bandwidth (Mbps)
                  </label>
                  <input
                    type="number"
                    min="100"
                    max="100000"
                    value={form.bandwidth_capacity_mbps}
                    onChange={(e) => setForm({ ...form, bandwidth_capacity_mbps: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-obsidian-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-2 font-semibold text-white shadow-sm"
                >
                  Deploy Instance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
