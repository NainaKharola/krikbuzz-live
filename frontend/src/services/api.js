import axios from 'axios';

/**
 * Ensures the API base URL always ends with `/api` (without duplicating `/api/api`)
 * so requests like `/auth/signup`, `/auth/login`, `/auth/me`, and `/matches/...`
 * always match the Express backend mounted at `/api`.
 */
export function normalizeApiBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '/api';
  if (cleaned === '/api' || cleaned.endsWith('/api')) return cleaned;
  return `${cleaned}/api`;
}

const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_URL);

/**
 * Ensures the WebSocket URL uses ws:// or wss:// and always ends with `/ws`.
 * If VITE_WS_URL is omitted when VITE_API_URL points at a remote backend origin,
 * derives the WebSocket endpoint from API_BASE_URL instead of the Vercel origin.
 */
export function normalizeWsBaseUrl(rawWsUrl, apiBaseUrl = '/api') {
  const cleanedWs = String(rawWsUrl || '').trim().replace(/\/+$/, '');
  if (cleanedWs) {
    const withWsScheme = cleanedWs
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://');
    return withWsScheme.endsWith('/ws') ? withWsScheme : `${withWsScheme}/ws`;
  }

  if (/^https?:\/\//i.test(apiBaseUrl)) {
    const origin = apiBaseUrl.replace(/\/api$/i, '');
    return `${origin.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://')}/ws`;
  }

  return `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;
}

export const WS_BASE_URL = normalizeWsBaseUrl(import.meta.env.VITE_WS_URL, API_BASE_URL);

// Temporary safe diagnostic (public URLs only, never secrets) to verify the deployed bundle config.
if (typeof window !== 'undefined') {
  console.info('[Krikbuzz API] resolved config', {
    apiBaseUrl: API_BASE_URL,
    wsBaseUrl: WS_BASE_URL,
  });
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
  },
});

const TOKEN_STORAGE_KEY = 'krikbuzz_token';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

// Attach Bearer token to every outgoing API request
api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const authApi = {
  signup: (payload) => api.post('/auth/signup', payload).then((r) => r.data),
  login: (payload) => api.post('/auth/login', payload).then((r) => r.data),
  me: () => api.get('/auth/me').then((r) => r.data),
};

export const matchApi = {
  list: () => api.get('/matches').then((r) => r.data.matches),
  get: (id) => api.get(`/matches/${id}`).then((r) => r.data.match),
  ballsSince: (id, since = 0) =>
    api.get(`/matches/${id}/balls`, { params: { since } }).then((r) => r.data.balls),
  simulate: (id, payload = {}) =>
    api.post(`/matches/${id}/simulate`, payload).then((r) => r.data),
};

export const predictionApi = {
  submit: (matchId, payload) =>
    api.post(`/matches/${matchId}/predictions`, payload).then((r) => r.data.prediction),
  mine: (matchId) =>
    api.get(`/matches/${matchId}/predictions/me`).then((r) => r.data.predictions),
  leaderboard: (matchId) =>
    api.get(`/matches/${matchId}/leaderboard`).then((r) => r.data.leaderboard),
};

export const chatApi = {
  list: (matchId, limit = 60) =>
    api.get(`/matches/${matchId}/chat`, { params: { limit } }).then((r) => r.data.messages),
  send: (matchId, text) =>
    api.post(`/matches/${matchId}/chat`, { text }).then((r) => r.data.message),
};

export const askApi = {
  ask: (matchId, question) =>
    api.post(`/matches/${matchId}/ask`, { question }).then((r) => r.data),
};
