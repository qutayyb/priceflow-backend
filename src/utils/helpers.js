/**
 * Utility Functions
 * =================
 */

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');

// ============================================
// ID & TOKEN GENERATION
// ============================================

function generateId() {
  return uuidv4();
}

function generateToken(length = 32) {
  return crypto.randomBytes(length).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// ============================================
// PASSWORD
// ============================================

async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

async function comparePassword(password, hash) {
  return bcrypt.compare(password, hash);
}

// ============================================
// MATH
// ============================================

function round(num, decimals = 2) {
  return Math.round(num * Math.pow(10, decimals)) / Math.pow(10, decimals);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function percentChange(oldValue, newValue) {
  if (oldValue === 0) return newValue === 0 ? 0 : 100;
  return round(((newValue - oldValue) / oldValue) * 100, 2);
}

/**
 * Calculate margin
 */
function calculateMargin(sellingPrice, costPrice, commissionRate = 15) {
  const commission = sellingPrice * (commissionRate / 100);
  const profit = sellingPrice - commission - costPrice;
  const marginPercent = costPrice > 0 ? (profit / costPrice) * 100 : 0;
  
  return {
    sellingPrice: round(sellingPrice),
    costPrice: round(costPrice),
    commission: round(commission),
    profit: round(profit),
    marginPercent: round(marginPercent)
  };
}

// ============================================
// VALIDATION
// ============================================

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidUUID(str) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
}

function isValidEAN(ean) {
  return /^\d{8}$|^\d{13}$/.test(ean);
}

// ============================================
// PLAN LIMITS
// ============================================

const PLAN_LIMITS = {
  free: { maxSkus: 50, maxShops: 1, maxRepricesPerDay: 100 },
  starter: { maxSkus: 500, maxShops: 1, maxRepricesPerDay: 1000 },
  pro: { maxSkus: 5000, maxShops: 5, maxRepricesPerDay: 10000 },
  enterprise: { maxSkus: 999999, maxShops: 999, maxRepricesPerDay: 100000 }
};

function getPlanLimits(plan) {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.free;
}

// ============================================
// ASYNC HELPERS
// ============================================

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = {
  generateId,
  generateToken,
  hashToken,
  hashPassword,
  comparePassword,
  round,
  clamp,
  percentChange,
  calculateMargin,
  isValidEmail,
  isValidUUID,
  isValidEAN,
  getPlanLimits,
  PLAN_LIMITS,
  asyncHandler
};
