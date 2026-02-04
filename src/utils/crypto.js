/**
 * Crypto Utilities
 * Password hashing and token generation
 */

const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const SALT_ROUNDS = 12;

/**
 * Hash a password
 * @param {string} password - Plain text password
 * @returns {Promise<string>} Hashed password
 */
async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Compare password with hash
 * @param {string} password - Plain text password
 * @param {string} hash - Hashed password
 * @returns {Promise<boolean>}
 */
async function comparePassword(password, hash) {
  return bcrypt.compare(password, hash);
}

/**
 * Generate a secure random token
 * @param {number} length - Token length in bytes (output is hex, so 2x chars)
 * @returns {string} Random hex token
 */
function generateToken(length = 32) {
  return crypto.randomBytes(length).toString('hex');
}

/**
 * Generate a short code (for email verification, etc.)
 * @param {number} length - Code length
 * @returns {string} Random numeric code
 */
function generateCode(length = 6) {
  const max = Math.pow(10, length);
  const min = Math.pow(10, length - 1);
  return Math.floor(Math.random() * (max - min) + min).toString();
}

/**
 * Hash a token for storage (one-way)
 * @param {string} token - Token to hash
 * @returns {string} SHA256 hash
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Generate API key
 * Format: pf_live_xxxxxxxxxxxxxxxxxxxx or pf_test_xxxxxxxxxxxxxxxxxxxx
 * @param {boolean} isLive - Whether this is a live key
 * @returns {string} API key
 */
function generateApiKey(isLive = false) {
  const prefix = isLive ? 'pf_live_' : 'pf_test_';
  const key = crypto.randomBytes(24).toString('base64url');
  return `${prefix}${key}`;
}

/**
 * Encrypt sensitive data (AES-256-GCM)
 * @param {string} data - Data to encrypt
 * @param {string} key - Encryption key (32 bytes / 64 hex chars)
 * @returns {string} Encrypted data (iv:authTag:ciphertext)
 */
function encrypt(data, key) {
  const keyBuffer = Buffer.from(key, 'hex');
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer, iv);
  
  let encrypted = cipher.update(data, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  const authTag = cipher.getAuthTag().toString('hex');
  
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Decrypt sensitive data
 * @param {string} encryptedData - Encrypted string (iv:authTag:ciphertext)
 * @param {string} key - Encryption key (32 bytes / 64 hex chars)
 * @returns {string} Decrypted data
 */
function decrypt(encryptedData, key) {
  const [ivHex, authTagHex, ciphertext] = encryptedData.split(':');
  
  const keyBuffer = Buffer.from(key, 'hex');
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuffer, iv);
  decipher.setAuthTag(authTag);
  
  let decrypted = decipher.update(ciphertext, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
}

/**
 * Generate encryption key
 * @returns {string} 64 character hex string (32 bytes)
 */
function generateEncryptionKey() {
  return crypto.randomBytes(32).toString('hex');
}

module.exports = {
  hashPassword,
  comparePassword,
  generateToken,
  generateCode,
  hashToken,
  generateApiKey,
  encrypt,
  decrypt,
  generateEncryptionKey
};
