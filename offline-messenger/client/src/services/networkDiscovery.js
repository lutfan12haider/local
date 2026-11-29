/**
 * LAN Server Discovery, Automatic IP Change Detection & Network Diagnostic Service
 * Supports:
 * 1. Saved connection configuration probing (last known IP & multi-homed interfaces)
 * 2. UDP Broadcast discovery via reachable LAN endpoints (/api/discovery/servers)
 * 3. mDNS (.local hostname) resolution when DHCP reassigns the server's local IP
 * 4. Fast concurrent /24 LAN subnet scan fallback when the server's IP changes
 * 5. Clear distinction between same-LAN reconnection vs. different networks / client isolation
 */

export function normalizeServerUrl(ipOrUrl, port = '3000') {
  const raw = String(ipOrUrl || '').trim();
  if (!raw) {
    return getDefaultServerUrl();
  }

  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    try {
      const parsed = new URL(raw);
      if (!parsed.port && port && parsed.hostname !== window.location.hostname) {
        parsed.port = String(port);
      }
      return parsed.origin;
    } catch {
      return raw.replace(/\/+$/, '');
    }
  }

  if (raw.includes(':')) {
    return `http://${raw.replace(/\/+$/, '')}`;
  }
  const cleanPort = String(port || '3000').trim();
  return `http://${raw}:${cleanPort}`;
}

export function parseHostAndPort(serverUrl) {
  try {
    const parsed = new URL(serverUrl);
    return {
      ip: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? '443' : '80')
    };
  } catch {
    return {
      ip: window.location.hostname || '127.0.0.1',
      port: '3000'
    };
  }
}

export function isPrivateLanIp(ip) {
  if (!ip) return false;
  return (
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(ip)
  );
}

export function getIpv4SubnetPrefix(ip) {
  if (!isPrivateLanIp(ip)) return null;
  const parts = ip.split('.');
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}` : null;
}

export function getDefaultServerUrl() {
  try {
    const rawConfig = localStorage.getItem('lan_messenger_connection_config_v1');
    if (rawConfig) {
      const parsed = JSON.parse(rawConfig);
      if (parsed?.serverUrl) return parsed.serverUrl;
    }
  } catch {
    // ignore
  }

  const saved = localStorage.getItem('lan_messenger_server_url');
  if (saved) return saved;

  const { protocol, hostname, port } = window.location;
  if (port === '5173') {
    return `${protocol}//${hostname}:3000`;
  }
  return window.location.origin;
}

/**
 * Probes a candidate LAN server URL and diagnoses potential network blocks
 * (such as Wi-Fi Client Isolation, firewall filtering, or wrong subnet).
 */
export async function probeServerConnection(serverUrl, timeoutMs = 3500) {
  const cleanUrl = normalizeServerUrl(serverUrl);
  const controller = new AbortController();
  const startTime = performance.now();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${cleanUrl}/api/health`, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    });
    clearTimeout(timer);

    const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
    if (!response.ok) {
      return {
        reachable: false,
        serverUrl: cleanUrl,
        latencyMs,
        errorCode: `HTTP_${response.status}`,
        title: `Server responded with HTTP ${response.status}`,
        message: 'A web server is running at this address, but it did not respond as an Offline LAN Messenger server.',
        diagnostics: [
          'Verify that the Offline LAN Messenger Node.js server is running on the target port.',
          'Check if another service is occupying port 3000 on that device.'
        ]
      };
    }

    const data = await response.json();
    if (!data || data.app !== 'OfflineLANMessenger') {
      return {
        reachable: false,
        serverUrl: cleanUrl,
        latencyMs,
        errorCode: 'INVALID_SERVICE',
        title: 'Unrecognized Service on Port',
        message: 'The target IP and port are reachable, but they are not running Offline LAN Messenger.',
        diagnostics: ['Check the server port configured on the host machine.']
      };
    }

    return {
      reachable: true,
      serverUrl: cleanUrl,
      latencyMs,
      health: data
    };
  } catch (err) {
    clearTimeout(timer);
    const isTimeout = err.name === 'AbortError';
    const { ip, port } = parseHostAndPort(cleanUrl);
    const isPrivate = isPrivateLanIp(ip);

    return {
      reachable: false,
      serverUrl: cleanUrl,
      errorCode: isTimeout ? 'CONNECTION_TIMEOUT' : 'NETWORK_UNREACHABLE',
      title: isTimeout
        ? `Connection Timed Out (${ip}:${port})`
        : `Cannot Reach LAN Host (${ip}:${port})`,
      message: isPrivate
        ? 'Could not establish a local network connection to the target host. If both devices are on the same Wi-Fi, peer-to-peer traffic may be blocked by router Client Isolation or host firewall rules.'
        : 'Unable to connect to the specified server address.',
      diagnostics: [
        'Wi-Fi Client Isolation (AP Isolation): Guest Wi-Fi networks and public hotspots often block direct device-to-device LAN packets. Connect both devices to a standard private Wi-Fi network or mobile hotspot.',
        `Firewall Restriction: Ensure the host computer allows inbound TCP traffic on port ${port} (and UDP port 41234 for discovery) in Windows Defender Firewall / OS firewall.`,
        'Different Network / Subnet Mismatch: Verify both devices are connected to the same Wi-Fi router (e.g., 192.168.0.x) and neither device has an active VPN.',
        `Server Process: Confirm the server is running on ${ip}:${port} and listening on 0.0.0.0.`
      ]
    };
  }
}

/**
 * Discovers available Offline LAN Messenger servers using UDP broadcast query
 * via reachable endpoints, mDNS (.local), and saved known interfaces.
 */
export async function discoverLocalServers(currentServerUrl, savedConfig = null) {
  const discovered = new Map();
  const port = savedConfig?.port || parseHostAndPort(currentServerUrl).port || 3000;

  const candidates = new Set([
    normalizeServerUrl(currentServerUrl),
    getDefaultServerUrl(),
    `${window.location.protocol}//${window.location.hostname}:${port}`,
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`
  ]);

  if (savedConfig?.mdnsHost) {
    candidates.add(`http://${savedConfig.mdnsHost}:${port}`);
  }
  if (Array.isArray(savedConfig?.knownAddresses)) {
    for (const addr of savedConfig.knownAddresses) {
      candidates.add(`http://${addr}:${port}`);
    }
  }

  for (const candidateUrl of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const res = await fetch(`${candidateUrl}/api/discovery/servers`, {
        signal: controller.signal,
        cache: 'no-store'
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.servers)) {
          for (const srv of data.servers) {
            const url = `http://${srv.ip}:${srv.port}`;
            discovered.set(url, {
              ...srv,
              url
            });
            if (Array.isArray(srv.allAddresses)) {
              for (const extraIp of srv.allAddresses) {
                const extraUrl = `http://${extraIp}:${srv.port}`;
                if (!discovered.has(extraUrl)) {
                  discovered.set(extraUrl, {
                    ...srv,
                    ip: extraIp,
                    url: extraUrl
                  });
                }
              }
            }
          }
        }
        if (Array.isArray(data.localInterfaces)) {
          for (const iface of data.localInterfaces) {
            const candPort = parseHostAndPort(candidateUrl).port || port;
            const url = `http://${iface.address}:${candPort}`;
            if (!discovered.has(url)) {
              discovered.set(url, {
                id: `${iface.address}:${candPort}`,
                serverName: `${iface.interfaceName} (${iface.address})`,
                hostname: iface.interfaceName,
                ip: iface.address,
                port: Number(candPort),
                url,
                lastSeen: new Date().toISOString()
              });
            }
          }
        }
      }
    } catch {
      // Ignore unreachable candidate during scan
    }
  }

  // Also check direct health of candidates if UDP endpoint wasn't reached
  if (discovered.size === 0) {
    for (const candidateUrl of candidates) {
      const probe = await probeServerConnection(candidateUrl, 1400);
      if (probe.reachable && probe.health) {
        const h = probe.health;
        const ips =
          h.addresses && h.addresses.length > 0
            ? h.addresses
            : [parseHostAndPort(probe.serverUrl).ip];
        for (const ip of ips) {
          const url = `http://${ip}:${h.port}`;
          discovered.set(url, {
            id: h.serverId || `${ip}:${h.port}`,
            serverId: h.serverId,
            serverName: h.serverName,
            hostname: h.hostname,
            mdnsHost: h.mdnsHost,
            ip,
            port: h.port,
            url,
            lastSeen: h.timestamp
          });
        }
        break;
      }
    }
  }

  return Array.from(discovered.values());
}

/**
 * Generates a prioritized list of candidate IPs in a /24 subnet to scan when a server's
 * local DHCP IP address changes. Searches nearby IPs around the previous last octet first.
 */
function buildPrioritizedSubnetIps(subnetPrefix, oldLastOctet = 36) {
  const seen = new Set();
  const result = [];
  const addOctet = (n) => {
    if (n >= 1 && n <= 254 && !seen.has(n)) {
      seen.add(n);
      result.push(`${subnetPrefix}.${n}`);
    }
  };

  // 1. Immediate neighborhood around old DHCP IP (e.g., oldIp ± 25)
  for (let delta = 1; delta <= 25; delta++) {
    addOctet(oldLastOctet + delta);
    addOctet(oldLastOctet - delta);
  }

  // 2. Common home/office router DHCP pools (2..150)
  for (let i = 2; i <= 150; i++) {
    addOctet(i);
  }

  // 3. Remaining /24 range
  for (let i = 151; i <= 254; i++) {
    addOctet(i);
  }

  return result;
}

/**
 * Automatically discovers the server's current URL when reconnecting or when the server's
 * local IP address changes.
 *
 * Stages:
 * 1. Probes the previously saved serverUrl and all saved knownAddresses.
 * 2. Probes mDNS hostname (http://<hostname>.local:<port>), current origin, and UDP broadcast discovery.
 * 3. Performs a fast concurrent /24 subnet scan on the saved subnet if the server's DHCP IP changed.
 * 4. If all discovery fails, distinguishes between device offline, different network/subnet, and LAN host unreachable.
 */
export async function autoDiscoverServerEndpoint(savedConfig = {}, { enableSubnetSweep = true } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      found: false,
      networkState: 'device-offline',
      title: 'Device Wi-Fi Disconnected',
      message:
        'Your device is currently offline. Reconnect to your local Wi-Fi network and chat will resume automatically.'
    };
  }

  const port = Number(savedConfig?.port || parseHostAndPort(savedConfig?.serverUrl).port || 3000);
  const previousUrl = normalizeServerUrl(savedConfig?.serverUrl || getDefaultServerUrl(), port);
  const { ip: previousIp } = parseHostAndPort(previousUrl);
  const targetServerId = savedConfig?.serverId || null;
  const targetHostname = savedConfig?.hostname || null;

  // Stage 1: Probe saved primary URL first
  const primaryProbe = await probeServerConnection(previousUrl, 1600);
  if (primaryProbe.reachable && primaryProbe.health) {
    return {
      found: true,
      serverUrl: primaryProbe.serverUrl,
      health: primaryProbe.health,
      ipChanged: false,
      discoveryMethod: 'saved-ip'
    };
  }

  // Stage 2: Probe mDNS (.local), current page origin/hostname, localhost, and known multi-homed IPs
  const stage2Candidates = new Set();
  if (savedConfig?.mdnsHost) {
    stage2Candidates.add(`http://${savedConfig.mdnsHost}:${port}`);
  }
  if (window.location.hostname) {
    stage2Candidates.add(`http://${window.location.hostname}:${port}`);
  }
  stage2Candidates.add(`http://localhost:${port}`);
  stage2Candidates.add(`http://127.0.0.1:${port}`);

  if (Array.isArray(savedConfig?.knownAddresses)) {
    for (const addr of savedConfig.knownAddresses) {
      if (addr && addr !== previousIp) {
        stage2Candidates.add(`http://${addr}:${port}`);
      }
    }
  }

  for (const candidate of stage2Candidates) {
    if (candidate === previousUrl) continue;
    const probe = await probeServerConnection(candidate, 1500);
    if (probe.reachable && probe.health) {
      const h = probe.health;
      // Prefer a concrete LAN IPv4 address if reported by health endpoint
      const preferredIp =
        Array.isArray(h.addresses) && h.addresses.length > 0 && isPrivateLanIp(previousIp)
          ? h.addresses[0]
          : parseHostAndPort(probe.serverUrl).ip;
      const resolvedUrl = `http://${preferredIp}:${h.port || port}`;
      return {
        found: true,
        serverUrl: resolvedUrl,
        health: h,
        ipChanged: resolvedUrl !== previousUrl,
        discoveryMethod: candidate.includes('.local') ? 'mdns' : 'known-interface'
      };
    }
  }

  // Stage 2b: Query UDP Broadcast discovery endpoint on any reachable local server
  const udpDiscovered = await discoverLocalServers(previousUrl, savedConfig);
  if (udpDiscovered.length > 0) {
    const matching =
      udpDiscovered.find(
        (s) =>
          (targetServerId && s.serverId === targetServerId) ||
          (targetHostname && s.hostname === targetHostname)
      ) || udpDiscovered[0];

    const probe = await probeServerConnection(matching.url, 1500);
    if (probe.reachable && probe.health) {
      return {
        found: true,
        serverUrl: probe.serverUrl,
        health: probe.health,
        ipChanged: probe.serverUrl !== previousUrl,
        discoveryMethod: 'udp-broadcast'
      };
    }
  }

  // Stage 3: Fast Concurrent /24 Subnet Scan if previous IP was a private LAN IPv4 address
  const subnetPrefix = getIpv4SubnetPrefix(previousIp);
  if (enableSubnetSweep && subnetPrefix) {
    const oldLastOctet = Number(previousIp.split('.')[3]) || 36;
    const candidateIps = buildPrioritizedSubnetIps(subnetPrefix, oldLastOctet);
    const BATCH_SIZE = 28;
    // Scan up to 112 prioritized IPs in the /24 subnet per discovery pass (~3.5s max)
    const maxToScan = Math.min(candidateIps.length, 112);

    for (let i = 0; i < maxToScan; i += BATCH_SIZE) {
      const batch = candidateIps.slice(i, i + BATCH_SIZE);
      const controllers = batch.map(() => new AbortController());
      const timer = setTimeout(() => {
        controllers.forEach((c) => c.abort());
      }, 850);

      const batchResults = await Promise.all(
        batch.map(async (ip, idx) => {
          const url = `http://${ip}:${port}`;
          try {
            const res = await fetch(`${url}/api/health`, {
              method: 'GET',
              signal: controllers[idx].signal,
              headers: { Accept: 'application/json' },
              cache: 'no-store'
            });
            if (!res.ok) return null;
            const data = await res.json();
            if (data && data.app === 'OfflineLANMessenger') {
              return { url, health: data };
            }
            return null;
          } catch {
            return null;
          }
        })
      );

      clearTimeout(timer);
      const hits = batchResults.filter(Boolean);
      if (hits.length > 0) {
        const bestHit =
          hits.find(
            (h) =>
              (targetServerId && h.health.serverId === targetServerId) ||
              (targetHostname && h.health.hostname === targetHostname)
          ) || hits[0];

        return {
          found: true,
          serverUrl: bestHit.url,
          health: bestHit.health,
          ipChanged: bestHit.url !== previousUrl,
          discoveryMethod: 'lan-subnet-scan'
        };
      }
    }
  }

  // Stage 4: Determine whether client moved to a different network or server is offline on the same LAN
  const pageHost = window.location.hostname;
  const pageSubnet = getIpv4SubnetPrefix(pageHost);
  const isDifferentSubnet =
    Boolean(subnetPrefix && pageSubnet && subnetPrefix !== pageSubnet) ||
    Boolean(
      subnetPrefix &&
        pageHost &&
        pageHost !== 'localhost' &&
        pageHost !== '127.0.0.1' &&
        !isPrivateLanIp(pageHost)
    );

  if (isDifferentSubnet) {
    return {
      found: false,
      networkState: 'different-network',
      title: 'Different Network Detected',
      message: `Your device appears to be on a different network (${pageHost}) than the saved LAN server (${
        savedConfig?.serverName || savedConfig?.hostname || previousIp
      } on subnet ${subnetPrefix}.x). Connect to the same Wi-Fi router as the server to reconnect automatically.`
    };
  }

  return {
    found: false,
    networkState: 'lan-unreachable',
    title: 'LAN Server Unreachable — Automatic Discovery Retrying',
    message: `Could not reach ${
      savedConfig?.serverName || savedConfig?.hostname || 'the LAN server'
    } at ${previousUrl}${
      savedConfig?.mdnsHost ? ` or mDNS (${savedConfig.mdnsHost}:${port})` : ''
    }${
      subnetPrefix ? ` or across subnet ${subnetPrefix}.x:${port}` : ''
    }. Verify the host server is running and both devices are on the same Wi-Fi network without Client Isolation.`
  };
}
