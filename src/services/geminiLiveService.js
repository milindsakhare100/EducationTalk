import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BASE_URL } from '../utils/urls';

const CANDIDATE_HOSTS = [
  BASE_URL,
  Platform.OS === 'android' ? 'http://10.0.2.2:5002' : 'http://localhost:5002',
  'http://192.168.0.155:5002',
];

let cachedBaseUrl = null;

async function getBaseUrl() {
  if (cachedBaseUrl) return cachedBaseUrl;
  try {
    const saved = await AsyncStorage.getItem('agro_backend_host');
    if (saved) {
      cachedBaseUrl = saved;
      return saved;
    }
  } catch (_) {}
  cachedBaseUrl = BASE_URL;
  return BASE_URL;
}

async function fetchBackendEndpoint(endpoint, options = {}, timeoutMs = 8000) {
  const primaryBase = await getBaseUrl();
  const hostsToTry = [primaryBase, ...CANDIDATE_HOSTS.filter(h => h !== primaryBase)];

  let lastError = null;

  for (let i = 0; i < hostsToTry.length; i++) {
    const host = hostsToTry[i];
    const url = `${host}/api/agro${endpoint}`;
    const controller = new AbortController();
    const curTimeout = i === 0 ? timeoutMs : 3500;
    const timeoutId = setTimeout(() => controller.abort(), curTimeout);

    try {
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Server returned ${res.status}: ${errorText}`);
      }

      if (host !== cachedBaseUrl) {
        cachedBaseUrl = host;
        AsyncStorage.setItem('agro_backend_host', host).catch(() => {});
      }

      return await res.json();
    } catch (err) {
      clearTimeout(timeoutId);
      lastError = err;
      if (i < hostsToTry.length - 1) {
        continue;
      }
    }
  }

  throw lastError;
}

/**
 * Fetch an ephemeral Gemini Live token from the configured backend.
 */
export async function getLiveEphemeralTokenApi() {
  const res = await fetchBackendEndpoint('/ephemeral-token', { method: 'GET' }, 3500);
  if (res && res.token) {
    return res;
  }

  throw new Error('Unable to obtain Live token from backend.');
}
