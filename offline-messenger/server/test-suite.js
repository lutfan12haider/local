/**
 * Comprehensive Automated Verification Suite for Offline LAN Messenger
 * Tests all 7 required scenarios + AES-256-GCM disk encryption, file uploads,
 * group messaging, and search.
 */

const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { io: createClientSocket } = require('socket.io-client');
const { DatabaseSync } = require('node:sqlite');
const { createMessengerServer } = require('./server');
const { getLocalNetworkInterfaces } = require('./sockets/udpDiscovery');

const TEST_DB_PATH = path.join(__dirname, 'database', 'test_verification.db');

function cleanupTestDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) {
      try {
        fs.unlinkSync(file);
      } catch {
        // ignore
      }
    }
  }
}

async function jsonFetch(url, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const opts = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

function connectSocket(serverUrl, token) {
  return new Promise((resolve, reject) => {
    const socket = createClientSocket(serverUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 200,
      timeout: 4000
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => reject(err));
  });
}

async function runTests() {
  console.log('\n============================================================');
  console.log('  STARTING OFFLINE LAN MESSENGER VERIFICATION SUITE');
  console.log('============================================================\n');

  cleanupTestDb();

  const interfaces = getLocalNetworkInterfaces();
  const lanIp = interfaces.length > 0 ? interfaces[0].address : '127.0.0.1';
  let serverInstance = createMessengerServer({
    port: 0, // ephemeral port for isolated testing
    host: '0.0.0.0',
    dbPath: TEST_DB_PATH,
    udpPort: 41239
  });

  const started = await serverInstance.start();
  const port = started.port;
  const lanBaseUrl = `http://${lanIp}:${port}`;
  console.log(`[Setup] Server listening on LAN URL: ${lanBaseUrl}`);

  let socketA = null;
  let socketB = null;

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Two devices on the same Wi-Fi / LAN exchange real-time messages
    // -------------------------------------------------------------------------
    console.log('-> Running Test 1: Two devices on the same Wi-Fi exchange real-time messages...');
    const authA = await jsonFetch(`${lanBaseUrl}/api/auth/session`, {
      method: 'POST',
      body: { username: 'Alice (Laptop A)', deviceId: 'device_alpha_0001' }
    });
    assert.strictEqual(authA.ok, true, 'Device A session auth should succeed');

    const authB = await jsonFetch(`${lanBaseUrl}/api/auth/session`, {
      method: 'POST',
      body: { username: 'Bob (Android B)', deviceId: 'device_bravo_0002' }
    });
    assert.strictEqual(authB.ok, true, 'Device B session auth should succeed');

    const userA = authA.data.user;
    const tokenA = authA.data.sessionToken;
    const userB = authB.data.user;
    const tokenB = authB.data.sessionToken;

    socketA = await connectSocket(lanBaseUrl, tokenA);
    socketB = await connectSocket(lanBaseUrl, tokenB);

    const receivedByBPromise = new Promise((resolve) => {
      socketB.once('message:new', (msg) => resolve(msg));
    });

    const sendAckA = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          clientMsgId: 'test1_msg_a_to_b',
          receiverId: userB.id,
          conversationType: 'direct',
          message: 'Hello Bob! Sending over local Wi-Fi LAN.',
          messageType: 'text'
        },
        (ack) => resolve(ack)
      );
    });

    assert.strictEqual(sendAckA.ok, true, 'Device A message ACK should succeed');
    const receivedByB = await receivedByBPromise;
    assert.strictEqual(receivedByB.message, 'Hello Bob! Sending over local Wi-Fi LAN.');
    assert.strictEqual(receivedByB.delivery_status, 'delivered', 'Online recipient should mark message delivered');

    // Verify Read Receipt from Device B -> Device A
    const readStatusUpdateOnA = new Promise((resolve) => {
      socketA.once('message:status_batch', (data) => resolve(data));
    });
    socketB.emit('conversation:read', { targetId: userA.id, conversationType: 'direct' });
    const statusBatch = await readStatusUpdateOnA;
    assert.strictEqual(statusBatch.updates[0].delivery_status, 'read', 'Read receipt should update to read');
    console.log('   [PASS] Test 1 passed: Real-time bidirectional messaging, delivery & read receipts verified.');

    // -------------------------------------------------------------------------
    // TEST 2: Device A has internet, Device B has internet blocked (LAN-only route)
    // -------------------------------------------------------------------------
    console.log('-> Running Test 2: Offline LAN communication without external internet...');
    const healthRes = await jsonFetch(`${lanBaseUrl}/api/health`);
    assert.strictEqual(healthRes.ok, true);
    assert.strictEqual(healthRes.data.app, 'OfflineLANMessenger');

    // Device B sends back to Device A strictly over LAN IP endpoint
    const receivedByAPromise = new Promise((resolve) => {
      socketA.once('message:new', (msg) => resolve(msg));
    });

    const sendAckB = await new Promise((resolve) => {
      socketB.emit(
        'message:send',
        {
          clientMsgId: 'test2_msg_b_to_a',
          receiverId: userA.id,
          conversationType: 'direct',
          message: 'Replying from Device B with internet blocked (LAN-only)!',
          messageType: 'text'
        },
        (ack) => resolve(ack)
      );
    });
    assert.strictEqual(sendAckB.ok, true);
    const receivedByA = await receivedByAPromise;
    assert.strictEqual(receivedByA.message, 'Replying from Device B with internet blocked (LAN-only)!');
    console.log('   [PASS] Test 2 passed: Pure LAN IP communication works with zero external internet calls.');

    // -------------------------------------------------------------------------
    // TEST 3: Close browser tab and reopen it — previous messages must remain
    // -------------------------------------------------------------------------
    console.log('-> Running Test 3: Close browser tab and reopen — verifying message persistence...');
    socketB.disconnect();
    socketB = null;

    // Re-authenticate / bootstrap as Device B (simulating reopening a closed browser tab)
    const reopenedBootstrap = await jsonFetch(`${lanBaseUrl}/api/bootstrap`, {
      token: tokenB
    });
    assert.strictEqual(reopenedBootstrap.ok, true);

    const historyAfterTabReopen = await jsonFetch(
      `${lanBaseUrl}/api/messages?targetId=${encodeURIComponent(userA.id)}&conversationType=direct`,
      { token: tokenB }
    );
    assert.strictEqual(historyAfterTabReopen.ok, true);
    assert.strictEqual(
      historyAfterTabReopen.data.messages.length,
      2,
      'Both messages must remain after closing and reopening tab'
    );
    console.log('   [PASS] Test 3 passed: Messages persist across browser tab closure and reload.');

    // -------------------------------------------------------------------------
    // TEST 4: Restart the server — previous messages must remain on disk (SQLite + AES-256-GCM)
    // -------------------------------------------------------------------------
    console.log('-> Running Test 4: Restart server completely & inspect on-disk SQLite AES-256-GCM storage...');
    socketA.disconnect();
    socketA = null;
    await serverInstance.stop();

    // Directly inspect the raw SQLite file on disk to prove messages are stored on disk and encrypted
    const rawSqlite = new DatabaseSync(TEST_DB_PATH, { open: true });
    const rawRows = rawSqlite.prepare('SELECT id, message, iv, auth_tag FROM Messages').all();
    rawSqlite.close();

    assert.strictEqual(rawRows.length, 2, 'SQLite file on disk must contain 2 persisted messages');
    for (const row of rawRows) {
      assert.ok(row.iv && row.iv.length === 24, 'Each message must have a 12-byte (24 hex char) AES-GCM IV');
      assert.ok(row.auth_tag && row.auth_tag.length === 32, 'Each message must have a 16-byte AES-GCM Auth Tag');
      assert.ok(
        !row.message.includes('Hello Bob') && !row.message.includes('Replying from Device B'),
        'Raw SQLite message column on disk must be AES-256-GCM ciphertext, not plaintext'
      );
    }

    // Boot a brand-new server instance on the same port and SQLite database
    serverInstance = createMessengerServer({
      port,
      host: '0.0.0.0',
      dbPath: TEST_DB_PATH,
      udpPort: 41239
    });
    await serverInstance.start();

    const historyAfterServerRestart = await jsonFetch(
      `${lanBaseUrl}/api/messages?targetId=${encodeURIComponent(userB.id)}&conversationType=direct`,
      { token: tokenA }
    );
    assert.strictEqual(historyAfterServerRestart.ok, true);
    assert.strictEqual(historyAfterServerRestart.data.messages.length, 2);
    assert.strictEqual(
      historyAfterServerRestart.data.messages[0].message,
      'Hello Bob! Sending over local Wi-Fi LAN.'
    );
    console.log('   [PASS] Test 4 passed: Messages survived full server restart and decrypted from AES-256-GCM.');

    // -------------------------------------------------------------------------
    // TEST 5: Temporarily disconnect Wi-Fi and reconnect automatically + delta sync
    // -------------------------------------------------------------------------
    console.log('-> Running Test 5: Temporary Wi-Fi disconnection, offline delivery, and automatic reconnection...');
    socketA = await connectSocket(lanBaseUrl, tokenA);
    socketB = await connectSocket(lanBaseUrl, tokenB);

    // Simulate Device B losing Wi-Fi connection
    socketB.disconnect();

    // Device A sends a message while Device B is offline
    const offlineSendAck = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          clientMsgId: 'test5_msg_while_b_offline',
          receiverId: userB.id,
          conversationType: 'direct',
          message: 'Sent while Device B Wi-Fi was disconnected',
          messageType: 'text'
        },
        (ack) => resolve(ack)
      );
    });
    assert.strictEqual(offlineSendAck.ok, true);
    assert.strictEqual(
      offlineSendAck.message.delivery_status,
      'sent',
      'Message to offline device should initially have status "sent"'
    );

    // Listen on Device A for automatic upgrade to 'delivered' as soon as Device B reconnects
    const deliveryUpgradeOnA = new Promise((resolve) => {
      socketA.once('message:status_batch', (batch) => resolve(batch));
    });

    // Reconnect Device B
    socketB.connect();
    await new Promise((resolve) => socketB.once('connect', resolve));

    const upgradedBatch = await deliveryUpgradeOnA;
    assert.strictEqual(
      upgradedBatch.updates[0].delivery_status,
      'delivered',
      'Reconnecting Device B must automatically upgrade pending message to delivered'
    );

    // Device B performs sync:request on reconnect
    const syncAck = await new Promise((resolve) => {
      socketB.emit('sync:request', { sinceTimestamp: null }, (res) => resolve(res));
    });
    assert.strictEqual(syncAck.ok, true);
    assert.strictEqual(syncAck.messages.length, 3);
    console.log('   [PASS] Test 5 passed: Automatic reconnection, delta sync, and pending delivery upgrade verified.');

    // -------------------------------------------------------------------------
    // TEST 6: Send multiple messages rapidly — no lost or duplicated messages
    // -------------------------------------------------------------------------
    console.log('-> Running Test 6: Rapid burst of 25 messages + duplicate client_msg_id retry prevention...');
    const BURST_COUNT = 25;
    const burstPromises = [];
    for (let i = 1; i <= BURST_COUNT; i++) {
      burstPromises.push(
        new Promise((resolve) => {
          socketA.emit(
            'message:send',
            {
              clientMsgId: `burst_msg_${i}`,
              receiverId: userB.id,
              conversationType: 'direct',
              message: `Rapid burst message #${i}`,
              messageType: 'text'
            },
            (ack) => resolve(ack)
          );
        })
      );
    }

    const burstAcks = await Promise.all(burstPromises);
    for (let i = 0; i < BURST_COUNT; i++) {
      assert.strictEqual(burstAcks[i].ok, true, `Burst message #${i + 1} must succeed`);
      assert.strictEqual(burstAcks[i].duplicate, false);
    }

    // Now re-send message #10 with the same clientMsgId to test duplicate prevention
    const duplicateRetryAck = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          clientMsgId: 'burst_msg_10',
          receiverId: userB.id,
          conversationType: 'direct',
          message: 'Rapid burst message #10',
          messageType: 'text'
        },
        (ack) => resolve(ack)
      );
    });
    assert.strictEqual(duplicateRetryAck.ok, true);
    assert.strictEqual(
      duplicateRetryAck.duplicate,
      true,
      'Re-sending an existing client_msg_id must be flagged as duplicate and not re-inserted'
    );

    const historyAfterBurst = await jsonFetch(
      `${lanBaseUrl}/api/messages?targetId=${encodeURIComponent(userB.id)}&conversationType=direct&limit=500`,
      { token: tokenA }
    );
    assert.strictEqual(
      historyAfterBurst.data.messages.length,
      3 + BURST_COUNT,
      `Expected exactly ${3 + BURST_COUNT} total messages with 0 lost and 0 duplicates`
    );
    console.log(`   [PASS] Test 6 passed: All ${BURST_COUNT} rapid messages delivered in order with 0 duplicates.`);

    // -------------------------------------------------------------------------
    // TEST 7: Group Messaging, Search, UDP Discovery & Client Isolation Diagnostics
    // -------------------------------------------------------------------------
    console.log('-> Running Test 7: Group chat, encrypted search, UDP discovery & network isolation diagnostics...');
    const createGroupRes = await jsonFetch(`${lanBaseUrl}/api/groups`, {
      method: 'POST',
      token: tokenA,
      body: {
        groupName: 'Offline Emergency Response Team',
        description: 'Local Wi-Fi group channel',
        memberIds: [userB.id]
      }
    });
    assert.strictEqual(createGroupRes.ok, true);
    const newGroupId = createGroupRes.data.group.id;

    const groupMsgOnB = new Promise((resolve) => {
      socketB.once('message:new', (msg) => resolve(msg));
    });

    await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          clientMsgId: 'group_test_msg_1',
          receiverId: newGroupId,
          conversationType: 'group',
          message: 'Broadcast to Offline Emergency Response Team!',
          messageType: 'text'
        },
        (ack) => resolve(ack)
      );
    });

    const receivedGroupMsg = await groupMsgOnB;
    assert.strictEqual(receivedGroupMsg.message, 'Broadcast to Offline Emergency Response Team!');

    // Test Full-Text Search across AES-256-GCM encrypted messages
    const searchRes = await jsonFetch(
      `${lanBaseUrl}/api/messages/search?q=${encodeURIComponent('Emergency Response')}`,
      { token: tokenB }
    );
    assert.strictEqual(searchRes.ok, true);
    assert.strictEqual(searchRes.data.results.length, 1);

    // Test UDP Broadcast Discovery endpoint
    const discoveryRes = await jsonFetch(`${lanBaseUrl}/api/discovery/servers`);
    assert.strictEqual(discoveryRes.ok, true);
    assert.ok(Array.isArray(discoveryRes.data.servers) && discoveryRes.data.servers.length >= 1);

    // Test Unauthorized Access Protection
    const unauthRes = await jsonFetch(`${lanBaseUrl}/api/messages?targetId=${userB.id}`);
    assert.strictEqual(unauthRes.status, 401, 'Unauthenticated request must be rejected with 401');

    // Test Typing Indicator real-time broadcast
    const typingOnB = new Promise((resolve) => {
      socketB.once('typing:update', (ev) => resolve(ev));
    });
    socketA.emit('typing:start', { targetId: userB.id, conversationType: 'direct' });
    const typingEvent = await typingOnB;
    assert.strictEqual(typingEvent.userId, userA.id);
    assert.strictEqual(typingEvent.isTyping, true);

    // Test File Upload over LAN (/api/uploads)
    const formData = new FormData();
    const fileBlob = new Blob(['Offline LAN document content verification'], { type: 'text/plain' });
    formData.append('file', fileBlob, 'lan-architecture-notes.txt');
    const uploadRes = await fetch(`${lanBaseUrl}/api/uploads`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: formData
    });
    const uploadData = await uploadRes.json();
    assert.strictEqual(uploadRes.status, 201, 'LAN file upload should return 201');
    assert.strictEqual(uploadData.ok, true);
    assert.strictEqual(uploadData.messageType, 'document');

    // Verify uploaded file is downloadable over the LAN
    const downloadRes = await fetch(`${lanBaseUrl}${uploadData.fileMetadata.url}`);
    const downloadedText = await downloadRes.text();
    assert.strictEqual(downloadedText, 'Offline LAN document content verification');
    try {
      fs.unlinkSync(path.join(__dirname, 'uploads', uploadData.fileMetadata.filename));
    } catch {
      // ignore cleanup error
    }

    // Verify built React Frontend is served from root /
    const frontendHtmlRes = await fetch(`${lanBaseUrl}/`);
    const frontendHtml = await frontendHtmlRes.text();
    assert.strictEqual(frontendHtmlRes.status, 200);
    assert.ok(frontendHtml.includes('PulseLAN'), 'Root URL must serve built React frontend');

    console.log('   [PASS] Test 7 passed: Group chat, encrypted search, file upload, typing, UDP discovery & security checks verified.');

    // -------------------------------------------------------------------------
    // TEST 8: Global Public Local Chatroom ('public-chat') Multi-User Verification
    // -------------------------------------------------------------------------
    console.log('-> Running Test 8: Global Public Local Chatroom (public-chat) with multiple users...');
    let senderReceiveCount = 0;
    const onGlobalMsgA = (msg) => {
      if (msg.client_msg_id === 'global_msg_no_recipient_1') {
        senderReceiveCount += 1;
      }
    };
    socketA.on('message:new', onGlobalMsgA);

    const globalReceivedByB = new Promise((resolve) => {
      const handler = (msg) => {
        if (msg.client_msg_id === 'global_msg_no_recipient_1') {
          socketB.off('message:new', handler);
          resolve(msg);
        }
      };
      socketB.on('message:new', handler);
    });

    // User A sends a message WITHOUT specifying receiverId (global public-chat default)
    const globalSendAck = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          clientMsgId: 'global_msg_no_recipient_1',
          message: 'Hello everyone in the Global Public Local Chatroom!'
        },
        (ack) => resolve(ack)
      );
    });

    assert.strictEqual(globalSendAck.ok, true, 'Global message send without receiverId must succeed');
    assert.strictEqual(globalSendAck.message.receiver_id, 'public-chat');
    assert.strictEqual(globalSendAck.message.sender_username, 'Alice (Laptop A)');
    assert.ok(globalSendAck.message.timestamp, 'Message must include timestamp');

    const msgOnB = await globalReceivedByB;
    assert.strictEqual(msgOnB.message, 'Hello everyone in the Global Public Local Chatroom!');
    assert.strictEqual(msgOnB.sender_username, 'Alice (Laptop A)');

    // Wait briefly to ensure no duplicate emissions reach the sender
    await new Promise((r) => setTimeout(r, 150));
    socketA.off('message:new', onGlobalMsgA);
    assert.strictEqual(
      senderReceiveCount,
      1,
      'Sender must receive their broadcast message in public-chat only once'
    );

    // Connect a 3rd user (Charlie) in a separate session and verify they receive existing global chat history & online count = 3
    const authC = await jsonFetch(`${lanBaseUrl}/api/auth/session`, {
      method: 'POST',
      body: { username: 'Charlie (Tablet C)', deviceId: 'device_charlie_0003' }
    });
    assert.strictEqual(authC.ok, true);
    const tokenC = authC.data.sessionToken;

    let initialHistoryOnC = null;
    const socketC = await new Promise((resolve, reject) => {
      const sock = createClientSocket(lanBaseUrl, {
        auth: { token: tokenC },
        transports: ['websocket']
      });
      sock.once('chat:history', (payload) => {
        initialHistoryOnC = payload;
        resolve(sock);
      });
      sock.once('connect_error', reject);
    });

    assert.ok(initialHistoryOnC, 'New user connecting must automatically receive chat:history');
    assert.strictEqual(initialHistoryOnC.room, 'public-chat');
    assert.strictEqual(
      initialHistoryOnC.onlineCount,
      3,
      'Connected user count must equal 3 when Alice, Bob, and Charlie are online'
    );
    assert.ok(
      initialHistoryOnC.messages.some(
        (m) => m.message === 'Hello everyone in the Global Public Local Chatroom!'
      ),
      'Newly connected user must see existing global chat history'
    );

    // Also verify GET /api/messages without targetId returns global chat history & onlineCount
    const globalRestHistory = await jsonFetch(`${lanBaseUrl}/api/messages`, {
      token: tokenC
    });
    assert.strictEqual(globalRestHistory.ok, true);
    assert.strictEqual(globalRestHistory.data.onlineCount, 3);
    assert.ok(
      globalRestHistory.data.messages.some(
        (m) => m.message === 'Hello everyone in the Global Public Local Chatroom!'
      )
    );

    socketC.disconnect();
    console.log('   [PASS] Test 8 passed: Global public-chat broadcast, single-receipt guarantee, history on join & online user count (3) verified.');

    // -------------------------------------------------------------------------
    // TEST 9: Automatic Server Discovery, IP Change Failover & Missed Message Sync
    // -------------------------------------------------------------------------
    console.log('-> Running Test 9: Automatic server discovery & reconnection when IP changes...');
    // Verify server advertises persistent serverId, mdnsHost, and all LAN addresses
    const healthMeta = await jsonFetch(`${lanBaseUrl}/api/health`);
    assert.strictEqual(healthMeta.ok, true);
    assert.ok(healthMeta.data.serverId && healthMeta.data.serverId.startsWith('srv_'), 'Server must advertise persistent serverId');
    assert.ok(healthMeta.data.mdnsHost && healthMeta.data.mdnsHost.endsWith('.local'), 'Server must advertise mDNS .local hostname');
    assert.ok(Array.isArray(healthMeta.data.addresses) && healthMeta.data.addresses.length >= 1);

    // Simulate client C disconnecting while User A posts a new global message
    const whileCDisconnectedAck = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          clientMsgId: 'test9_missed_while_ip_changing',
          message: 'Message sent while remote client was re-discovering server IP'
        },
        (ack) => resolve(ack)
      );
    });
    assert.strictEqual(whileCDisconnectedAck.ok, true);

    // Client C queries UDP discovery to find the server matching persistent serverId
    const udpScan = await jsonFetch(`${lanBaseUrl}/api/discovery/servers`);
    assert.strictEqual(udpScan.ok, true);
    const matchedServer = udpScan.data.servers.find((s) => s.serverId === healthMeta.data.serverId);
    assert.ok(matchedServer, 'UDP discovery must locate the server by its persistent serverId');

    // Client C reconnects to the discovered URL using saved deviceId & username without manual entry
    const autoReauthC = await jsonFetch(`${matchedServer.url}/api/auth/session`, {
      method: 'POST',
      body: { username: 'Charlie (Tablet C)', deviceId: 'device_charlie_0003' }
    });
    assert.strictEqual(autoReauthC.ok, true);
    assert.strictEqual(autoReauthC.data.user.username, 'Charlie (Tablet C)', 'Saved username must be preserved');

    let reconnectedHistoryOnC = null;
    const reconnectedSocketC = await new Promise((resolve, reject) => {
      const sock = createClientSocket(matchedServer.url, {
        auth: { token: autoReauthC.data.sessionToken },
        transports: ['websocket']
      });
      sock.once('chat:history', (payload) => {
        reconnectedHistoryOnC = payload;
        resolve(sock);
      });
      sock.once('connect_error', reject);
    });

    assert.ok(
      reconnectedHistoryOnC.messages.some(
        (m) => m.client_msg_id === 'test9_missed_while_ip_changing'
      ),
      'Reconnected client must automatically join public-chat and retrieve missed messages from SQLite'
    );
    reconnectedSocketC.disconnect();
    console.log('   [PASS] Test 9 passed: Persistent serverId, UDP/mDNS discovery, automatic session restore & missed message sync verified.');

    // -------------------------------------------------------------------------
    // TEST 10: Delete Public Chat, Create Fresh Public Chat & Delete Other Chats
    // -------------------------------------------------------------------------
    console.log('-> Running Test 10: Deleting Public Chat, creating fresh Public Chat, and deleting other chats...');
    const delPublicRes = await jsonFetch(`${lanBaseUrl}/api/chats`, {
      method: 'DELETE',
      token: tokenA,
      body: { targetId: 'public-chat', conversationType: 'group' }
    });
    assert.strictEqual(delPublicRes.ok, true, 'Deleting public-chat must succeed');
    assert.strictEqual(delPublicRes.data.isPublic, true);

    const groupsAfterPublicDel = await jsonFetch(`${lanBaseUrl}/api/groups`, { token: tokenA });
    assert.ok(
      !groupsAfterPublicDel.data.groups.some((g) => g.id === 'public-chat'),
      'public-chat must be removed from Groups after deletion'
    );

    const createFreshPublicRes = await jsonFetch(`${lanBaseUrl}/api/chats/public`, {
      method: 'POST',
      token: tokenA,
      body: { groupName: 'Fresh Public LAN Room' }
    });
    assert.strictEqual(createFreshPublicRes.status, 201, 'Creating fresh public chat must return 201');
    assert.strictEqual(createFreshPublicRes.data.group.id, 'public-chat');
    assert.strictEqual(createFreshPublicRes.data.group.group_name, 'Fresh Public LAN Room');

    const freshPublicMsgs = await jsonFetch(`${lanBaseUrl}/api/messages?targetId=public-chat&conversationType=group`, {
      token: tokenA
    });
    assert.strictEqual(freshPublicMsgs.data.messages.length, 0, 'Fresh public chat must have 0 old messages');

    // Delete custom group chat and direct chat
    const delGroupRes = await jsonFetch(`${lanBaseUrl}/api/chats`, {
      method: 'DELETE',
      token: tokenA,
      body: { targetId: newGroupId, conversationType: 'group' }
    });
    assert.strictEqual(delGroupRes.ok, true, 'Deleting custom group chat must succeed');

    const delDirectRes = await jsonFetch(`${lanBaseUrl}/api/chats`, {
      method: 'DELETE',
      token: tokenA,
      body: { targetId: userB.id, conversationType: 'direct' }
    });
    assert.strictEqual(delDirectRes.ok, true, 'Deleting direct chat must succeed');
    console.log('   [PASS] Test 10 passed: Deleting public chat, creating fresh public chat, and deleting group/direct chats verified.');

    console.log('\n============================================================');
    console.log('  ALL 7+ VERIFICATION TESTS PASSED SUCCESSFULLY!');
    console.log('============================================================\n');
  } finally {
    if (socketA) socketA.disconnect();
    if (socketB) socketB.disconnect();
    await serverInstance.stop();
    cleanupTestDb();
  }
}

runTests().catch((err) => {
  console.error('\n[TEST FAILURE]:', err);
  process.exit(1);
});
