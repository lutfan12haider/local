# PulseLAN — Offline-First LAN Messenger

A production-minded, real-time messaging application that operates **100% offline over a local Wi-Fi or Ethernet network (LAN)**. Multiple computers, laptops, tablets, and Android/iOS phones connected to the same Wi-Fi router or mobile hotspot can exchange 1-to-1 and group messages, images, and documents even when the internet connection is unplugged or blocked on one or all devices.

---

## 1. Architecture Overview

```
+-------------------------------------------------------------------------+
|                     Local Wi-Fi Router / Switch (LAN)                   |
|                  (No WAN / Internet Connection Required)                |
+-------------------+---------------------------------+-------------------+
                    |                                 |
                    v                                 v
+---------------------------------------+   +-----------------------------+
| Host Device (e.g. 192.168.0.36:3000)  |   | Peer Devices (Phones / PCs) |
| - Node.js + Express REST API          |   | - Connect via Browser to    |
| - Socket.IO WebSocket Server          |<->|   http://192.168.0.36:3000  |
| - UDP Broadcast Beacon (Port 41234)   |   | - React + Vite SPA          |
| - SQLite On-Disk DB (WAL Mode)        |   | - IndexedDB Local Cache &   |
| - AES-256-GCM Encrypted Messages      |   |   Offline Outbox Queue      |
+---------------------------------------+   +-----------------------------+
```

- **Host-Server LAN Model**: One computer runs the Node.js server bound to `0.0.0.0:3000` (all network interfaces). It serves both the built React frontend and the WebSocket/REST backend.
- **Zero External Dependencies**: No Google Fonts CDNs, no external avatar APIs, no Firebase/Supabase/Pusher, and no internet login calls. Every icon, stylesheet, and asset is bundled locally.
- **Dual Persistence**:
  - **Server-side**: On-disk SQLite database (`server/database/messenger.db`) running in `WAL` (Write-Ahead Logging) mode with automatic schema migrations.
  - **Client-side**: Browser `IndexedDB` (`OfflineLanMessengerIDB`) for instant offline conversation rendering and durable outbox queuing during temporary Wi-Fi drops.

---

## 2. Project Structure

```text
offline-messenger/
  client/
    index.html
    vite.config.js
    package.json
    src/
      components/
        ChatArea.jsx          # Message list, attachments, receipts, typing indicator
        NewGroupModal.jsx     # Group creation modal
        SearchModal.jsx       # Full-history message search modal
        Sidebar.jsx           # Contacts, groups, unread badges, presence indicator
      pages/
        WelcomePage.jsx       # Username setup, UDP LAN discovery, manual IP & diagnostics
        ChatPage.jsx          # Main messaging layout
        SettingsModal.jsx     # Username edit, IP/Port config, theme, clear history
      hooks/
        useMessenger.js       # Socket.IO lifecycle, outbox flush, delta sync, deduplication
      services/
        api.js                # REST wrapper, HMAC session & persistent device_id storage
        indexedDb.js          # IndexedDB message cache and offline outbox engine
        networkDiscovery.js   # UDP discovery client & Wi-Fi Client Isolation diagnostics
      styles/
        index.css             # Responsive Dark & Light theme styling
  server/
    database/
      crypto.js               # AES-256-GCM encryption/decryption & HMAC-SHA256 tokens
      migrations.js           # Versioned SQLite schema migrations (Users, Messages, Groups, GroupMembers)
      db.js                   # SQLite data access layer (node:sqlite DatabaseSync)
      messenger.db            # Created automatically on disk at startup
    middleware/
      auth.js                 # Session token authentication, input & file upload validation
    routes/
      api.js                  # Express REST API (/api/health, /api/discovery, /api/auth, /api/messages, /api/uploads)
    sockets/
      socketHandler.js        # Socket.IO real-time messaging, presence, delivery & read receipts
      udpDiscovery.js         # UDP broadcast discovery beacon and scanner (Port 41234)
    uploads/                  # Local storage for images and documents shared over LAN
    server.js                 # Express + HTTP + Socket.IO + UDP server entry point
    test-suite.js             # Automated end-to-end verification test suite (Tests 1-7)
  package.json
  README.md
```

---

## 3. Installation & Startup Instructions

### Prerequisites
- **Node.js** v22.5+ (tested on Node.js `v26.13.0`, which includes the native built-in `node:sqlite` engine).

### Step 1: Install Dependencies
From the `offline-messenger` directory:

```bash
cd offline-messenger
npm --prefix server install
npm --prefix client install
```

### Step 2: Build the Frontend Bundle
Build the production React bundle so the Node.js server can serve the application directly to any phone or computer on the Wi-Fi network:

```bash
npm run build
```

### Step 3: Start the LAN Server
```bash
npm start
```
*(Or run `node server/server.js` directly. You can customize the port with `PORT=3000 node server/server.js`.)*

When started, the server prints all detected LAN IPv4 addresses on your machine, for example:
```text
============================================================
  OFFLINE LAN MESSENGER SERVER RUNNING
============================================================
  Host Binding : 0.0.0.0:3000
  Local Access : http://localhost:3000
  LAN Access (Connect other Wi-Fi devices to):
    -> http://192.168.0.36:3000  (Wi-Fi)
  SQLite DB    : ...\offline-messenger\server\database\messenger.db
  Encryption   : AES-256-GCM (at-rest message encryption active)
============================================================
```

### Step 4: Run the Automated Test Suite (Optional)
To verify all 7 offline LAN scenarios (real-time messaging, offline device communication, tab closure persistence, server restart persistence, Wi-Fi drop reconnection, rapid message deduplication, and encryption):
```bash
npm test
```

---

## 4. Connecting Multiple Devices (Computers & Android Phones)

### A. Finding the Host Computer's Local IP Address
1. The server automatically logs your LAN IP address in the terminal on startup (e.g., `http://192.168.0.36:3000`).
2. You can also verify manually:
   - **Windows**: Run `ipconfig` in PowerShell/CMD and look for **IPv4 Address** under your `Wireless LAN adapter Wi-Fi`.
   - **macOS / Linux**: Run `ifconfig` or `ip addr`.

### B. Connecting from the Host Computer
1. Open `http://localhost:3000` (or `http://192.168.0.36:3000`) in your browser.
2. Enter your display name (e.g., `Alex (Host PC)`) and click **Connect to Local Network**.
3. **Multi-Tab Testing Tip**: To test two users on a single computer without needing two separate browsers, open a second tab, check **"Isolate this browser tab as a separate virtual device"**, and sign in with a second username.

### C. Connecting from an Android Phone, iPhone, Tablet, or Another Laptop
1. Connect the second device to the **same Wi-Fi router** (even if that device has internet access blocked or parental/firewall rules blocking WAN access).
2. Open Chrome, Firefox, or Safari on the second device and navigate to the host's LAN URL printed in the terminal:
   ```text
   http://<HOST_LAN_IP>:3000
   ```
   *(For example: `http://192.168.0.36:3000`)*
3. Alternatively, if running the frontend separately on Device B, use the **Welcome Screen**:
   - Click **Rescan LAN** under **Automatic LAN Discovery** to detect the host via UDP broadcast (`Port 41234`), OR
   - Enter the host's IP (`192.168.0.36`) and port (`3000`) manually and click **Test IP Connection**.
4. Enter a username (e.g., `Sarah (Android)`) and click **Connect to Local Network**.

### D. Windows Firewall & Router Client Isolation Troubleshooting
If your phone or second laptop times out when connecting to `http://<HOST_LAN_IP>:3000`:
1. **Windows Defender Firewall**: Ensure Node.js is allowed through Windows Firewall on **Private** networks, or open TCP port `3000` and UDP port `41234` in an elevated PowerShell prompt:
   ```powershell
   New-NetFirewallRule -DisplayName "PulseLAN Messenger TCP" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow
   New-NetFirewallRule -DisplayName "PulseLAN Discovery UDP" -Direction Inbound -LocalPort 41234 -Protocol UDP -Action Allow
   ```
2. **Wi-Fi Client Isolation (AP Isolation)**: Public Wi-Fi, university/corporate networks, and router "Guest Wi-Fi" SSIDs often enable **AP/Client Isolation**, which blocks direct device-to-device packets at the router layer.
   - **Solution**: Connect both devices to a standard private home Wi-Fi SSID, OR enable a **Mobile Wi-Fi Hotspot** on the phone/laptop (even with mobile data turned OFF!) and connect the other device directly to that hotspot.

---

## 5. Completed Features & Known Limitations

### Completed Features
- **Offline-First LAN Architecture**: Binds to `0.0.0.0` across all LAN interfaces; zero external internet requests or cloud services.
- **Automatic UDP Broadcast Discovery + Manual IP Fallback**: Broadcasts presence beacons on UDP port `41234` and responds to discovery scans, with manual IP:Port entry and live latency probing.
- **1-to-1 & Group Messaging**: Includes a default `General LAN Lobby` for all connected devices plus custom group creation and member selection.
- **Durable SQLite Persistence**: WAL-mode on-disk SQLite database with automated schema migrations (`Users`, `Messages`, `Groups`, `GroupMembers`). Messages persist across tab closures, browser restarts, and server restarts.
- **IndexedDB Local Cache & Offline Outbox**: Caches conversations in the browser and queues outgoing messages during temporary Wi-Fi drops, flushing them automatically in order upon reconnection.
- **Duplicate-Message Prevention**: Deterministic `client_msg_id` with a SQLite `UNIQUE` constraint and idempotent upsert prevents duplicate messages during rapid sends or network retries.
- **Delivery & Read Receipts**: Live transition from `Queued` -> `Sent` (✓) -> `Delivered` (✓✓) -> `Read` (highlighted ✓✓).
- **Live Presence & Typing Indicators**: Real-time online/offline status dots, last-seen timestamps, and animated typing indicators.
- **LAN File Sharing**: Send images (with inline preview and lightbox) and documents (up to 25 MB) directly over the local network.
- **Encrypted Message Search**: Instant in-chat filtering and full-history server search across decrypted messages.
- **Security**: AES-256-GCM authenticated encryption at rest for all message payloads in SQLite, HMAC-SHA256 signed local session tokens, strict input and file upload validation, and optional LAN session passcode.
- **Built-in Wi-Fi Drop Simulator & Client Isolation Diagnostics**: Test temporary disconnections directly from Settings and diagnose unreachable hosts on the Welcome Screen.

### Known Limitations
- **Wi-Fi Client Isolation (AP Isolation)**: When a router or public/guest access point enforces Layer-2 Client Isolation, direct device-to-device packets are dropped by the router hardware. The app detects unreachable private IPs and displays actionable troubleshooting steps.
- **Encryption Scope**: Messages are encrypted at rest on disk using **AES-256-GCM** and authenticated via **HMAC-SHA256** session tokens over the LAN. As required by the security specification, the application does not claim multi-device PKI end-to-end encryption (E2EE), because the local Node.js server decrypts payloads to support server-backed full-text search and multi-device history synchronization without an external key server.
- **Host Availability**: Since the Node.js host device acts as the local server and SQLite storage hub, the host computer must remain powered on and connected to the Wi-Fi network for peers to exchange new messages (though peers can still view cached history and queue outgoing messages in IndexedDB while the host is temporarily unreachable).
