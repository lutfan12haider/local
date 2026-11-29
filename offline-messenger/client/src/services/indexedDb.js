/**
 * IndexedDB Local Persistence Service for Offline LAN Messenger
 * Caches message history locally in the browser and maintains a durable outbox
 * for messages queued while Wi-Fi or the LAN server is temporarily unreachable.
 */

const DB_NAME = 'OfflineLanMessengerIDB';
const DB_VERSION = 1;

let dbPromise = null;

function openDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('messages')) {
        const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
        msgStore.createIndex('conversation_key', 'conversation_key', { unique: false });
        msgStore.createIndex('client_msg_id', 'client_msg_id', { unique: false });
        msgStore.createIndex('timestamp', 'timestamp', { unique: false });
      }

      if (!db.objectStoreNames.contains('outbox')) {
        const outboxStore = db.createObjectStore('outbox', { keyPath: 'client_msg_id' });
        outboxStore.createIndex('timestamp', 'timestamp', { unique: false });
      }

      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      console.warn('[IndexedDB] Failed to open local cache database:', request.error);
      resolve(null);
    };
  });

  return dbPromise;
}

export function getConversationKey(userId, targetId, conversationType = 'direct') {
  if (conversationType === 'group') {
    return `group:${targetId}`;
  }
  const sorted = [String(userId || ''), String(targetId || '')].sort();
  return `direct:${sorted[0]}:${sorted[1]}`;
}

export async function cacheMessages(currentUserId, messages = []) {
  const db = await openDatabase();
  if (!db || !Array.isArray(messages) || messages.length === 0) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction('messages', 'readwrite');
      const store = tx.objectStore('messages');

      for (const msg of messages) {
        if (!msg || !msg.id) continue;
        const peerOrGroupId =
          msg.conversation_type === 'group'
            ? msg.receiver_id
            : msg.sender_id === currentUserId
            ? msg.receiver_id
            : msg.sender_id;

        const convKey = getConversationKey(currentUserId, peerOrGroupId, msg.conversation_type);
        store.put({
          ...msg,
          conversation_key: convKey
        });
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCachedConversationMessages(currentUserId, targetId, conversationType = 'direct') {
  const db = await openDatabase();
  if (!db) return [];

  const convKey = getConversationKey(currentUserId, targetId, conversationType);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('messages', 'readonly');
      const store = tx.objectStore('messages');
      const index = store.index('conversation_key');
      const request = index.getAll(IDBKeyRange.only(convKey));

      request.onsuccess = () => {
        const rows = request.result || [];
        rows.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
        resolve(rows);
      };
      request.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function enqueueOutboxMessage(outboxItem) {
  const db = await openDatabase();
  if (!db || !outboxItem?.client_msg_id) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').put(outboxItem);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function removeOutboxMessage(clientMsgId) {
  const db = await openDatabase();
  if (!db || !clientMsgId) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').delete(clientMsgId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getOutboxMessages() {
  const db = await openDatabase();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction('outbox', 'readonly');
      const req = tx.objectStore('outbox').getAll();
      req.onsuccess = () => {
        const list = req.result || [];
        list.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCachedMeta(key, value) {
  const db = await openDatabase();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key, value, updatedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCachedMeta(key) {
  const db = await openDatabase();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function clearIndexedDbMessages(currentUserId, targetId = null, conversationType = null) {
  const db = await openDatabase();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction('messages', 'readwrite');
      const store = tx.objectStore('messages');

      if (!targetId) {
        store.clear();
      } else {
        const convKey = getConversationKey(currentUserId, targetId, conversationType);
        const index = store.index('conversation_key');
        const req = index.openCursor(IDBKeyRange.only(convKey));
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
