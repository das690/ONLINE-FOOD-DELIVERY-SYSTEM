import axios from 'axios';
import store from '../redux/store';
import { logout } from '../redux/authSlice';

const DEFAULT_PROD_API = 'https://online-food-delivery-system-i0ik.onrender.com/api';
const LOCAL_DEV_API = 'http://localhost:5000/api';

// Normalize baseURL so that /api is always present whether or not VITE_API_URL includes it
export const normalizeApiUrl = (rawUrl) => {
  const clean = (rawUrl || DEFAULT_PROD_API).replace(/\/+$/, '');
  return clean.endsWith('/api') ? clean : `${clean}/api`;
};

const initialBaseURL = normalizeApiUrl(import.meta.env.VITE_API_URL);

const api = axios.create({
  baseURL: initialBaseURL,
  timeout: 30000,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isRetryableError = (error) => {
  if (axios.isCancel(error) || error.code === 'ERR_CANCELED') return false;
  const status = error.response?.status;
  return !error.response || error.code === 'ECONNABORTED' || [502, 503, 504].includes(status);
};

const isIdempotentRequest = (config) => {
  const method = (config?.method || 'get').toLowerCase();
  if (method === 'get' || method === 'head') return true;
  const url = config?.url || '';
  return url.includes('/auth/demo-login') || url.includes('/coupons/apply');
};

const isLocalhostBrowser = () =>
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1'].includes(window.location.hostname);

// Request interceptor to attach JWT token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for cold-start retries, dev fallback, and 401 logout sync
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;

    if (error.response && error.response.status === 401) {
      const currentToken = localStorage.getItem('token');
      if (currentToken) {
        console.warn('Session expired or unauthorized. Logging out.');
        store.dispatch(logout());
      }
      return Promise.reject(error);
    }

    if (config && isRetryableError(error) && isIdempotentRequest(config)) {
      config.__retryCount = config.__retryCount || 0;
      if (config.__retryCount < 2) {
        config.__retryCount += 1;
        await sleep(1200 * config.__retryCount);
        return api.request(config);
      }
    }

    // In local dev, if primary URL is unreachable (network error), try alternate local/Render backend once
    if (
      config &&
      import.meta.env.DEV &&
      isLocalhostBrowser() &&
      !error.response &&
      error.code !== 'ERR_CANCELED' &&
      !config.__didFailover
    ) {
      config.__didFailover = true;
      const currentBase = normalizeApiUrl(config.baseURL || api.defaults.baseURL);
      const fallbackBase = currentBase.includes('localhost') ? DEFAULT_PROD_API : LOCAL_DEV_API;
      try {
        config.baseURL = fallbackBase;
        const res = await api.request(config);
        api.defaults.baseURL = fallbackBase;
        return res;
      } catch (_fallbackErr) {
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

export const getActiveApiOrigin = () =>
  (api.defaults.baseURL || initialBaseURL).replace(/\/api\/?$/, '').replace(/\/+$/, '');

export default api;
