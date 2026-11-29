import { getDefaultServerUrl, normalizeServerUrl, parseHostAndPort } from './networkDiscovery';

const SESSION_STORAGE_KEY = 'lan_messenger_session_v1';
const DEVICE_ID_KEY = 'lan_messenger_device_id_v1';
const TAB_OVERRIDE_KEY = 'lan_messenger_tab_session_override_v1';
const CONNECTION_CONFIG_KEY = 'lan_messenger_connection_config_v1';

/**
 * Generates a unique, persistent device ID stored in localStorage.
 * If the user explicitly starts an isolated tab session (for multi-device testing on one machine),
 * uses a tab-scoped device ID in sessionStorage.
 */
export function getOrCreateDeviceId(useTabIsolation = false) {
  const storage = useTabIsolation ? sessionStorage : localStorage;
  let deviceId = storage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    const randomPart =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    deviceId = `dev_${randomPart}`;
    storage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
}

/**
 * Saves persistent server connection configuration on the client device so the user
 * never needs to manually re-enter the server IP address after the first connection.
 */
export function saveConnectionConfig(config = {}) {
  try {
    const existing = loadConnectionConfig() || {};
    const serverUrl = normalizeServerUrl(config.serverUrl || existing.serverUrl || getDefaultServerUrl());
    const { ip, port } = parseHostAndPort(serverUrl);

    const knownAddressesSet = new Set([
      ...(Array.isArray(existing.knownAddresses) ? existing.knownAddresses : []),
      ...(Array.isArray(config.knownAddresses) ? config.knownAddresses : []),
      ip
    ].filter(Boolean));

    const merged = {
      ...existing,
      ...config,
      serverUrl,
      ip,
      port: Number(config.port || port || 3000),
      knownAddresses: Array.from(knownAddressesSet),
      updatedAt: new Date().toISOString()
    };

    localStorage.setItem(CONNECTION_CONFIG_KEY, JSON.stringify(merged));
    localStorage.setItem('lan_messenger_server_url', serverUrl);
    return merged;
  } catch {
    return null;
  }
}

export function loadConnectionConfig() {
  try {
    const raw = localStorage.getItem(CONNECTION_CONFIG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadSavedSession() {
  try {
    const tabSession = sessionStorage.getItem(TAB_OVERRIDE_KEY);
    if (tabSession) {
      return JSON.parse(tabSession);
    }
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(sessionData, isTabIsolated = false) {
  const serialized = JSON.stringify(sessionData);
  if (isTabIsolated) {
    sessionStorage.setItem(TAB_OVERRIDE_KEY, serialized);
  } else {
    localStorage.setItem(SESSION_STORAGE_KEY, serialized);
    sessionStorage.removeItem(TAB_OVERRIDE_KEY);
  }
  if (sessionData?.serverUrl) {
    localStorage.setItem('lan_messenger_server_url', sessionData.serverUrl);
    saveConnectionConfig({
      serverUrl: sessionData.serverUrl,
      username: sessionData.user?.username,
      deviceId: sessionData.user?.device_id,
      userId: sessionData.user?.id,
      serverId: sessionData.serverInfo?.serverId,
      serverName: sessionData.serverInfo?.serverName,
      hostname: sessionData.serverInfo?.hostname,
      mdnsHost: sessionData.serverInfo?.mdnsHost,
      port: sessionData.serverInfo?.port,
      knownAddresses: sessionData.serverInfo?.addresses
    });
  }
}

export function clearSavedSession() {
  sessionStorage.removeItem(TAB_OVERRIDE_KEY);
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

/**
 * Helper to execute authenticated REST requests against the selected LAN server.
 */
export async function apiRequest(endpoint, { method = 'GET', body, token, serverUrl } = {}) {
  const baseUrl = normalizeServerUrl(serverUrl || getDefaultServerUrl());
  const headers = {
    Accept: 'application/json'
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-session-token'] = token;
  }

  const options = {
    method,
    headers
  };

  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const response = await fetch(`${baseUrl}${endpoint}`, options);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = new Error(data.error || `Request failed with status ${response.status}`);
    err.status = response.status;
    err.code = data.code;
    throw err;
  }

  return data;
}

export function resolveAssetUrl(relativeOrFullUrl, serverUrl) {
  if (!relativeOrFullUrl) return '';
  if (
    relativeOrFullUrl.startsWith('http://') ||
    relativeOrFullUrl.startsWith('https://') ||
    relativeOrFullUrl.startsWith('data:') ||
    relativeOrFullUrl.startsWith('blob:')
  ) {
    return relativeOrFullUrl;
  }
  const base = normalizeServerUrl(serverUrl || getDefaultServerUrl());
  return `${base}${relativeOrFullUrl.startsWith('/') ? '' : '/'}${relativeOrFullUrl}`;
}
