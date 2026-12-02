const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const multer = require('multer');
const { verifySessionToken } = require('../database/crypto');

const MAX_USERNAME_LENGTH = 36;
const MAX_MESSAGE_LENGTH = 10000;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB over LAN

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'image/bmp'
]);

const ALLOWED_DOC_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico',
  '.pdf', '.txt', '.md', '.csv', '.json', '.xml', '.yaml', '.yml', '.toml', '.ini', '.log', '.env',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.html', '.htm', '.css', '.scss', '.less',
  '.py', '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.php', '.rb', '.swift', '.kt',
  '.sql', '.sh', '.bash', '.ps1', '.bat', '.cmd', '.dockerfile',
  '.zip', '.tar', '.gz', '.7z', '.rar',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.mp3', '.wav', '.ogg', '.mp4', '.webm', '.mov'
]);

/**
 * Validates and sanitizes a username.
 */
function validateUsername(username) {
  if (typeof username !== 'string') {
    return { valid: false, error: 'Username must be a text string.' };
  }
  const trimmed = username.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) {
    return { valid: false, error: 'Username must be at least 2 characters long.' };
  }
  if (trimmed.length > MAX_USERNAME_LENGTH) {
    return { valid: false, error: `Username cannot exceed ${MAX_USERNAME_LENGTH} characters.` };
  }
  if (!/^[\p{L}\p{N}_\-. ()[\]]+$/u.test(trimmed)) {
    return {
      valid: false,
      error: 'Username can only contain letters, numbers, spaces, parentheses, underscores, hyphens, and dots.'
    };
  }
  return { valid: true, username: trimmed };
}

/**
 * Validates an incoming message payload.
 * Defaults receiverId to 'public-chat' for the global local chatroom if omitted.
 */
function validateMessageInput({ message, messageType = 'text', receiverId = 'public-chat', fileMetadata }) {
  const cleanReceiverId =
    receiverId && typeof receiverId === 'string' ? receiverId.trim() : 'public-chat';
  const allowedTypes = new Set(['text', 'image', 'document', 'system']);
  if (!allowedTypes.has(messageType)) {
    return { valid: false, error: 'Invalid message_type.' };
  }

  const text = String(message ?? '');
  if (messageType === 'text' && text.trim().length === 0) {
    return { valid: false, error: 'Message text cannot be empty.' };
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Message exceeds maximum length of ${MAX_MESSAGE_LENGTH} characters.`
    };
  }

  return {
    valid: true,
    cleanMessage: text,
    receiverId: cleanReceiverId,
    messageType,
    fileMetadata: fileMetadata || null
  };
}

/**
 * Express middleware to verify the local HMAC session token.
 */
function createAuthMiddleware(db) {
  return function authenticateSession(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearerToken || req.headers['x-session-token'] || req.query.token;

    const verified = verifySessionToken(token);
    if (!verified.valid) {
      return res.status(401).json({
        error: 'Unauthorized LAN session. Please join or reconnect your session.',
        code: 'AUTH_INVALID_TOKEN'
      });
    }

    const user = db.getUserById(verified.userId);
    if (!user || user.device_id !== verified.deviceId) {
      return res.status(401).json({
        error: 'Session user not found or device mismatch. Please log in again.',
        code: 'AUTH_USER_NOT_FOUND'
      });
    }

    req.user = user;
    req.sessionToken = token;
    next();
  };
}

/**
 * Multer configuration for LAN image and document uploads.
 */
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
    const safeExt = ALLOWED_DOC_EXTENSIONS.has(ext) ? ext : '.bin';
    const uniqueName = `${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}${safeExt}`;
    cb(null, uniqueName);
  }
});

const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    // Allow any standard file or extensionless text/code file up to MAX_FILE_SIZE_BYTES
    if (!ext || ALLOWED_DOC_EXTENSIONS.has(ext) || ALLOWED_IMAGE_MIMES.has(file.mimetype) || file.mimetype.startsWith('text/')) {
      return cb(null, true);
    }
    return cb(null, true);
  }
});

function classifyUploadedFile(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const isImage =
    ALLOWED_IMAGE_MIMES.has(file.mimetype) ||
    ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'].includes(ext);
  return isImage ? 'image' : 'document';
}

module.exports = {
  validateUsername,
  validateMessageInput,
  createAuthMiddleware,
  uploadMiddleware,
  classifyUploadedFile,
  UPLOADS_DIR,
  MAX_MESSAGE_LENGTH,
  MAX_FILE_SIZE_BYTES
};
