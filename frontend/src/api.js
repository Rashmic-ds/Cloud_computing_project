const BASE = '/api'

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data
}

export const api = {
  health: () => request('/health'),
  overview: (params = {}) => request(`/overview?${new URLSearchParams(params)}`),
  cpu: (params = {}) => request(`/metrics/cpu?${new URLSearchParams(params)}`),
  memory: (params = {}) => request(`/metrics/memory?${new URLSearchParams(params)}`),
  storage: (params = {}) => request(`/metrics/storage?${new URLSearchParams(params)}`),
  network: (params = {}) => request(`/metrics/network?${new URLSearchParams(params)}`),
  vms: (params = {}) => request(`/vms?${new URLSearchParams(params)}`),
  vmDetail: (vmCode, params = {}) => request(`/vms/${encodeURIComponent(vmCode)}?${new URLSearchParams(params)}`),
  intelligence: () => request('/intelligence'),
  recomputeIntelligence: () => request('/intelligence/recompute', { method: 'POST' }),
  vmForecast: (vmCode) => request(`/intelligence/vm-forecast/${encodeURIComponent(vmCode)}`),
  alerts: (params = {}) => request(`/alerts?${new URLSearchParams(params)}`),
  ackAlert: (id) => request(`/alerts/${id}/acknowledge`, { method: 'PATCH' }),
  resolveAlert: (id) => request(`/alerts/${id}/resolve`, { method: 'PATCH' }),
  ackAllAlerts: () => request('/alerts/acknowledge-all', { method: 'POST' }),
  reportsAnalytics: (params = {}) => request(`/reports/analytics?${new URLSearchParams(params)}`),
  settings: () => request('/settings'),
  updateThresholds: (thresholds) =>
    request('/settings/thresholds', { method: 'PUT', body: JSON.stringify({ thresholds }) }),
  collectHost: () => request('/host/collect', { method: 'POST' }),
  csvExportUrl: (type) => `${BASE}/reports/export/csv?type=${encodeURIComponent(type)}`,
  pdfExportUrl: () => `${BASE}/reports/export/pdf`,
}
