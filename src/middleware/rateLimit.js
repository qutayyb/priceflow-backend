/**
 * Rate Limiting Middleware
 */
const rateLimit = require('express-rate-limit');
const { config } = require('../config/env');

const generalLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.maxRequests,
  message: { error: 'Trop de requêtes', code: 'RATE_LIMIT' },
  keyGenerator: (req) => req.userId || req.ip
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Trop de tentatives', code: 'AUTH_RATE_LIMIT' },
  keyGenerator: (req) => req.ip
});

const repricingLimiter = rateLimit({
  windowMs: 60000,
  max: 30,
  message: { error: 'Limite de repricing atteinte', code: 'REPRICING_RATE_LIMIT' },
  keyGenerator: (req) => req.userId || req.ip
});

const webhookLimiter = rateLimit({
  windowMs: 60000,
  max: 1000,
  message: { error: 'Trop de webhooks', code: 'WEBHOOK_RATE_LIMIT' },
  keyGenerator: (req) => req.ip
});

module.exports = { generalLimiter, authLimiter, repricingLimiter, webhookLimiter };
