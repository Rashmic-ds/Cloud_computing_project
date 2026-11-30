const API_BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  getOverview: (range = '24h') => request(`/overview?range=${range}`),
  getCpuMetrics: (range = '24h', resourceId = 'all') =>
    request(`/metrics/cpu?range=${range}&resource_id=${encodeURIComponent(resourceId)}`),
  getMemoryMetrics: (range = '24h', resourceId = 'all') =>
    request(`/metrics/memory?range=${range}&resource_id=${encodeURIComponent(resourceId)}`),
  getStorageMetrics: (range = '24h', resourceId = 'all') =>
    request(`/metrics/storage?range=${range}&resource_id=${encodeURIComponent(resourceId)}`),
  getNetworkMetrics: (range = '24h', resourceId = 'all') =>
    request(`/metrics/network?range=${range}&resource_id=${encodeURIComponent(resourceId)}`),
  getAvailabilityMetrics: (range = '24h', resourceId = 'all') =>
    request(`/metrics/availability?range=${range}&resource_id=${encodeURIComponent(resourceId)}`),
  getAnalytics: (range = '24h') => request(`/analytics?range=${range}`),
  getResources: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/resources${qs ? `?${qs}` : ''}`);
  },
  createResource: (payload) =>
    request('/resources', { method: 'POST', body: JSON.stringify(payload) }),
  updateResource: (id, payload) =>
    request(`/resources/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteResource: (id) =>
    request(`/resources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getAlerts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/alerts${qs ? `?${qs}` : ''}`);
  },
  acknowledgeAlert: (id) => request(`/alerts/${id}/acknowledge`, { method: 'POST' }),
  acknowledgeAllAlerts: () => request('/alerts/acknowledge-all', { method: 'POST' }),
  getSettings: () => request('/settings'),
  updateSettings: (payload) =>
    request('/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  simulateTick: (payload = null) =>
    request('/simulate/tick', {
      method: 'POST',
      body: payload ? JSON.stringify(payload) : undefined,
    }),
  getExportUrl: (range = '24h') => `${API_BASE}/reports/export?range=${range}`,
};
