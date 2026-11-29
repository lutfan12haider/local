const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const KEY_FILE_PATH = path.join(__dirname, '.encryption.key');

/**
 * Loads or generates a persistent 256-bit (32-byte) key for AES-256-GCM encryption
 * and HMAC session signing. Persisted on disk so server restarts preserve decryption capability.
 */
function getOrCreateMasterKey() {
  if (process.env.LAN_MESSENGER_SECRET_KEY) {
    return crypto.createHash('sha256').update(process.env.LAN_MESSENGER_SECRET_KEY).digest();
  }
  try {
    if (fs.existsSync(KEY_FILE_PATH)) {
      const hex = fs.readFileSync(KEY_FILE_PATH, 'utf8').trim();
      if (hex.length === 64) {
        return Buffer.from(hex, 'hex');
      }
    }
  } catch (err) {
    console.warn('[Crypto] Failed reading existing key file, generating new key:', err.message);
  }

  const newKey = crypto.randomBytes(32);
  try {
    fs.mkdirSync(path.dirname(KEY_FILE_PATH), { recursive: true });
    fs.writeFileSync(KEY_FILE_PATH, newKey.toString('hex'), { mode: 0o600 });
  } catch (err) {
    console.warn('[Crypto] Could not write key file to disk:', err.message);
  }
  return newKey;
}

const MASTER_KEY = getOrCreateMasterKey();
const SERVER_ID = `srv_${crypto.createHash('sha256').update(MASTER_KEY).digest('hex').slice(0, 16)}`;

/**
 * Encrypts a UTF-8 plaintext string using AES-256-GCM.
 * Returns { ciphertext, iv, authTag } encoded as hex strings.
 */
function encryptPayload(plaintext) {
  const text = String(plaintext ?? '');
  const iv = crypto.randomBytes(12); // 96-bit IV recommended for GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex')
  };
}

/**
 * Decrypts an AES-256-GCM ciphertext back to UTF-8 plaintext.
 * If iv or authTag is null/empty (e.g. legacy unencrypted row), returns ciphertext as-is.
 */
function decryptPayload(ciphertext, iv, authTag) {
  if (!iv || !authTag || ciphertext === null || ciphertext === undefined) {
    return String(ciphertext ?? '');
  }
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      MASTER_KEY,
      Buffer.from(iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(authTag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'hex')),
      decipher.final()
    ]);
    return decrypted.toString('utf8');
  } catch (err) {
    console.error('[Crypto] Decryption failed or integrity check failed:', err.message);
    return '[Encrypted Message - Integrity Verification Failed]';
  }
}

/**
 * Creates a stateless HMAC-SHA256 signed session token for local LAN authentication.
 */
function createSessionToken(userId, deviceId) {
  const issuedAt = Date.now();
  const payload = `${userId}:${deviceId}:${issuedAt}`;
  const signature = crypto
    .createHmac('sha256', MASTER_KEY)
    .update(payload)
    .digest('hex');
  return Buffer.from(`${payload}:${signature}`, 'utf8').toString('base64url');
}

/**
 * Verifies an HMAC-SHA256 session token and returns { valid, userId, deviceId, issuedAt }.
 */
function verifySessionToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false };
  }
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    const parts = decoded.split(':');
    if (parts.length !== 4) {
      return { valid: false };
    }
    const [userId, deviceId, issuedAtStr, providedSig] = parts;
    const payload = `${userId}:${deviceId}:${issuedAtStr}`;
    const expectedSig = crypto
      .createHmac('sha256', MASTER_KEY)
      .update(payload)
      .digest('hex');

    const providedBuf = Buffer.from(providedSig, 'hex');
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return { valid: false };
    }
    return {
      valid: true,
      userId,
      deviceId,
      issuedAt: Number(issuedAtStr)
    };
  } catch {
    return { valid: false };
  }
}

/**
 * Hash a session token for safe storage in SQLite Users table.
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

module.exports = {
  SERVER_ID,
  encryptPayload,
  decryptPayload,
  createSessionToken,
  verifySessionToken,
  hashToken
};
