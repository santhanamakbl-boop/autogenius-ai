const SESSION_KEY = 'ag_session_id';

export function getSessionId() {
  try {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = 'ag_' + Math.random().toString(36).slice(2, 11);
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return 'ag_memory_session';
  }
}

async function apiFetch(path, options = {}) {
  const sessionId = getSessionId();
  const headers = {
    'content-type': 'application/json',
    'x-session-id': sessionId,
    ...(options.headers || {}),
  };

  const res = await fetch(path, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('audio/')) {
    if (!res.ok) throw new Error(`Audio request failed (${res.status})`);
    return res.blob();
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  health: () => apiFetch('/api/health'),
  listVehicles: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.body && filters.body !== 'Any') params.set('body', filters.body);
    if (filters.fuel && filters.fuel !== 'Any') params.set('fuel', filters.fuel);
    if (filters.maxPrice) params.set('maxPrice', String(filters.maxPrice));
    if (filters.tag) params.set('tag', filters.tag);
    const qs = params.toString();
    return apiFetch('/api/vehicles' + (qs ? `?${qs}` : ''));
  },
  getVehicle: (slug) => apiFetch(`/api/vehicles/${encodeURIComponent(slug)}`),
  reportImageStatus: (slug, imageId, status) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(slug)}/images/${imageId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),
  scoreFinder: (preferences, weights) =>
    apiFetch('/api/finder/score', {
      method: 'POST',
      body: JSON.stringify({ preferences, weights }),
    }),
  compare: (vehicleNames) =>
    apiFetch(`/api/compare?vehicles=${encodeURIComponent(vehicleNames.join(','))}`),
  calculateEmi: (payload) =>
    apiFetch('/api/emi/calculate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getPreferences: () => apiFetch('/api/preferences'),
  updatePreferences: (patch) =>
    apiFetch('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getSaved: () => apiFetch('/api/saved'),
  toggleSaved: (vehicleName, saved = null) =>
    apiFetch('/api/saved', {
      method: 'POST',
      body: JSON.stringify({ vehicle_name: vehicleName, saved }),
    }),
  getAssistantHistory: () => apiFetch('/api/assistant/history'),
  clearAssistantHistory: () => apiFetch('/api/assistant/history', { method: 'DELETE' }),
  chatAssistant: (message, pageContext) =>
    apiFetch('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ message, pageContext }),
    }),
  getVoiceConfig: () => apiFetch('/api/voice/config'),
  synthesizeSpeech: (text, options = {}) =>
    apiFetch('/api/voice/tts', {
      method: 'POST',
      body: JSON.stringify({ text, ...options }),
    }),
  transcribeAudio: (audioBase64, mimeType, language) =>
    apiFetch('/api/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audioBase64, mimeType, language }),
    }),
};
