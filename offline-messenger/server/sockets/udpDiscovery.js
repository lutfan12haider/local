const dgram = require('node:dgram');
const os = require('node:os');
const { SERVER_ID } = require('../database/crypto');

const DEFAULT_UDP_PORT = Number(process.env.UDP_DISCOVERY_PORT || 41234);
const MDNS_MULTICAST_ADDR = '224.0.0.251';
const DISCOVERY_MAGIC = 'OFFLINE_LAN_MESSENGER_V1';

function getMdnsHostname() {
  const cleanHost = os
    .hostname()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `${cleanHost || 'pulselan-host'}.local`;
}

/**
 * Enumerates all non-internal IPv4 network interfaces on the host machine,
 * including calculated subnet broadcast addresses for directed UDP broadcast.
 */
function getLocalNetworkInterfaces() {
  const interfaces = os.networkInterfaces();
  const results = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        const ipParts = addr.address.split('.').map(Number);
        const maskParts = (addr.netmask || '255.255.255.0').split('.').map(Number);
        const broadcastParts = ipParts.map((octet, idx) => (octet | (~maskParts[idx] & 255)));
        results.push({
          interfaceName: name,
          address: addr.address,
          netmask: addr.netmask,
          cidr: addr.cidr || `${addr.address}/24`,
          broadcast: broadcastParts.join('.'),
          mac: addr.mac
        });
      }
    }
  }

  return results;
}

class UdpDiscoveryService {
  constructor({ serverPort, serverName, udpPort = DEFAULT_UDP_PORT }) {
    this.serverPort = serverPort;
    this.serverName = serverName || `${os.hostname()} LAN Server`;
    this.udpPort = udpPort;
    this.socket = null;
    this.beaconInterval = null;
    this.discoveredServers = new Map();
    this.isBound = false;
  }

  getAnnouncementPayload(type = 'ANNOUNCE') {
    const interfaces = getLocalNetworkInterfaces();
    const addresses = interfaces.map((i) => i.address);
    const mdnsHost = getMdnsHostname();
    return {
      magic: DISCOVERY_MAGIC,
      type,
      serverId: SERVER_ID,
      serverName: this.serverName,
      hostname: os.hostname(),
      mdnsHost,
      mdnsUrl: `http://${mdnsHost}:${this.serverPort}`,
      port: this.serverPort,
      addresses: addresses.length > 0 ? addresses : ['127.0.0.1'],
      interfaces,
      timestamp: new Date().toISOString()
    };
  }

  start() {
    if (this.socket) return;

    try {
      this.socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

      this.socket.on('error', (err) => {
        console.warn(`[UDP Discovery] Socket warning (${err.code || err.message}). Manual IP connection remains available.`);
      });

      this.socket.on('message', (msg, rinfo) => {
        try {
          const data = JSON.parse(msg.toString('utf8'));
          if (!data || data.magic !== DISCOVERY_MAGIC) return;

          if (data.type === 'DISCOVER_REQUEST') {
            // Reply directly to requester via UDP unicast and broadcast
            const reply = Buffer.from(JSON.stringify(this.getAnnouncementPayload('DISCOVER_RESPONSE')));
            this.socket.send(reply, rinfo.port, rinfo.address);
          } else if (data.type === 'ANNOUNCE' || data.type === 'DISCOVER_RESPONSE') {
            const primaryIp = rinfo.address || (data.addresses && data.addresses[0]) || '127.0.0.1';
            const serverKey = data.serverId || `${primaryIp}:${data.port}`;
            this.discoveredServers.set(serverKey, {
              id: serverKey,
              serverId: data.serverId || serverKey,
              serverName: data.serverName,
              hostname: data.hostname,
              mdnsHost: data.mdnsHost || getMdnsHostname(),
              mdnsUrl: data.mdnsUrl || `http://${data.mdnsHost || getMdnsHostname()}:${data.port}`,
              ip: primaryIp,
              allAddresses: data.addresses || [primaryIp],
              port: data.port,
              url: `http://${primaryIp}:${data.port}`,
              lastSeen: new Date().toISOString()
            });
          }
        } catch {
          // Ignore malformed UDP packets on the LAN
        }
      });

      this.socket.bind(this.udpPort, '0.0.0.0', () => {
        this.isBound = true;
        try {
          this.socket.setBroadcast(true);
        } catch (err) {
          console.warn('[UDP Discovery] Could not enable SO_BROADCAST:', err.message);
        }
        try {
          this.socket.addMembership(MDNS_MULTICAST_ADDR);
        } catch {
          // Multicast membership optional if OS restricts 224.0.0.251 on custom UDP port
        }
        this.registerSelf();
        this.broadcastBeacon();
        this.beaconInterval = setInterval(() => this.broadcastBeacon(), 5000);
      });
    } catch (err) {
      console.warn('[UDP Discovery] Failed to initialize UDP discovery service:', err.message);
      this.registerSelf();
    }
  }

  registerSelf() {
    const interfaces = getLocalNetworkInterfaces();
    const allIps = interfaces.map((i) => i.address);
    const primaryIp = allIps[0] || '127.0.0.1';
    const mdnsHost = getMdnsHostname();

    this.discoveredServers.set(SERVER_ID, {
      id: SERVER_ID,
      serverId: SERVER_ID,
      serverName: this.serverName,
      hostname: os.hostname(),
      mdnsHost,
      mdnsUrl: `http://${mdnsHost}:${this.serverPort}`,
      ip: primaryIp,
      allAddresses: allIps.length > 0 ? allIps : ['127.0.0.1'],
      port: this.serverPort,
      url: `http://${primaryIp}:${this.serverPort}`,
      isSelf: true,
      lastSeen: new Date().toISOString()
    });
  }

  broadcastBeacon(type = 'ANNOUNCE') {
    this.registerSelf();
    if (!this.socket || !this.isBound) return;

    const payload = Buffer.from(JSON.stringify(this.getAnnouncementPayload(type)));
    const interfaces = getLocalNetworkInterfaces();
    const targets = new Set(['255.255.255.255', '127.0.0.1']);
    for (const iface of interfaces) {
      if (iface.broadcast) targets.add(iface.broadcast);
    }

    for (const targetIp of targets) {
      try {
        this.socket.send(payload, this.udpPort, targetIp);
      } catch {
        // Ignore unreachable broadcast interface errors
      }
    }
  }

  /**
   * Sends an immediate UDP broadcast discovery probe across all LAN interfaces
   * and returns the list of discovered servers after a short collection window.
   */
  async scanLanServers(waitMs = 450) {
    this.registerSelf();
    if (this.socket && this.isBound) {
      const probe = Buffer.from(
        JSON.stringify({
          magic: DISCOVERY_MAGIC,
          type: 'DISCOVER_REQUEST',
          timestamp: new Date().toISOString()
        })
      );
      const interfaces = getLocalNetworkInterfaces();
      const targets = new Set(['255.255.255.255', '127.0.0.1']);
      for (const iface of interfaces) {
        if (iface.broadcast) targets.add(iface.broadcast);
      }
      for (const targetIp of targets) {
        try {
          this.socket.send(probe, this.udpPort, targetIp);
        } catch {
          // Ignore send errors on restricted interfaces
        }
      }
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }

    // Prune stale entries older than 60s
    const cutoff = Date.now() - 60000;
    for (const [key, srv] of this.discoveredServers.entries()) {
      if (!srv.isSelf && new Date(srv.lastSeen).getTime() < cutoff) {
        this.discoveredServers.delete(key);
      }
    }

    return Array.from(this.discoveredServers.values());
  }

  stop() {
    if (this.beaconInterval) {
      clearInterval(this.beaconInterval);
      this.beaconInterval = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore close errors
      }
      this.socket = null;
      this.isBound = false;
    }
  }
}

module.exports = {
  UdpDiscoveryService,
  getLocalNetworkInterfaces,
  getMdnsHostname,
  DEFAULT_UDP_PORT
};
