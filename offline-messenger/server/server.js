const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const { MessengerDatabase } = require('./database/db');
const { UdpDiscoveryService, getLocalNetworkInterfaces } = require('./sockets/udpDiscovery');
const { setupSocketHandlers } = require('./sockets/socketHandler');
const { createApiRouter } = require('./routes/api');
const { UPLOADS_DIR } = require('./middleware/auth');

function createMessengerServer({
  port = Number(process.env.PORT || 3000),
  host = process.env.HOST || '0.0.0.0',
  dbPath = process.env.DB_PATH,
  udpPort = Number(process.env.UDP_DISCOVERY_PORT || 41234),
  enableUdp = process.env.DISABLE_UDP !== 'true',
  passcode = process.env.LAN_PASSCODE || '',
  serverName = process.env.SERVER_NAME || `${os.hostname()} LAN Hub`
} = {}) {
  const app = express();
  const httpServer = http.createServer(app);

  // Initialize persistent on-disk SQLite database
  const db = new MessengerDatabase(dbPath);

  // Configure Socket.IO for resilient LAN WebSocket + polling fallback communication
  const io = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
    },
    pingInterval: 10000,
    pingTimeout: 8000,
    maxHttpBufferSize: 25 * 1024 * 1024
  });

  const udpService = enableUdp
    ? new UdpDiscoveryService({ serverPort: port, serverName, udpPort })
    : null;

  const socketManager = setupSocketHandlers(io, db);

  app.use(
    cors({
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-session-token'],
      exposedHeaders: ['Content-Disposition', 'X-Files-Count']
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Serve uploaded images & documents over the local network
  app.use('/uploads', express.static(UPLOADS_DIR));

  // Mount REST API routes
  const serverConfig = { port, host, passcode, serverName };
  app.use(
    '/api',
    createApiRouter({
      db,
      io,
      udpService,
      socketManager,
      serverConfig
    })
  );

  // Serve built React frontend if available (allows any device on Wi-Fi to open http://<LAN_IP>:3000)
  const clientDistPath = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) {
        return next();
      }
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        app: 'Offline LAN Messenger Server',
        status: 'running',
        hint: 'Run "npm run build" to serve the web UI directly from this port, or start the Vite client.'
      });
    });
  }

  function start() {
    return new Promise((resolve, reject) => {
      httpServer.on('error', reject);
      httpServer.listen(port, host, () => {
        const actualPort = httpServer.address().port;
        serverConfig.port = actualPort;
        if (udpService) {
          udpService.serverPort = actualPort;
          udpService.start();
        }

        const interfaces = getLocalNetworkInterfaces();
        console.log('\n============================================================');
        console.log('  OFFLINE LAN MESSENGER SERVER RUNNING');
        console.log('============================================================');
        console.log(`  Host Binding : ${host}:${actualPort}`);
        console.log(`  Local Access : http://localhost:${actualPort}`);
        if (interfaces.length > 0) {
          console.log('  LAN Access (Connect other Wi-Fi devices to):');
          for (const iface of interfaces) {
            console.log(`    -> http://${iface.address}:${actualPort}  (${iface.interfaceName})`);
          }
        } else {
          console.log('  LAN Access   : No active external IPv4 LAN interface detected');
        }
        console.log(`  SQLite DB    : ${db.dbPath}`);
        console.log(`  Encryption   : AES-256-GCM (at-rest message encryption active)`);
        console.log('============================================================\n');

        resolve({
          httpServer,
          app,
          io,
          db,
          udpService,
          port: actualPort
        });
      });
    });
  }

  function stop() {
    return new Promise((resolve) => {
      if (udpService) {
        udpService.stop();
      }
      io.close(() => {
        httpServer.close(() => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolve();
        });
      });
    });
  }

  return {
    app,
    httpServer,
    io,
    db,
    udpService,
    start,
    stop
  };
}

if (require.main === module) {
  const server = createMessengerServer();
  server.start().catch((err) => {
    console.error('[Server] Fatal startup error:', err);
    process.exit(1);
  });

  const shutdown = async () => {
    console.log('\n[Server] Shutting down cleanly...');
    await server.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  createMessengerServer
};
