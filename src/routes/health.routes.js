/**
 * Health Check Routes
 */
const express = require('express');
const router = express.Router();
const { db, redis, stripe } = require('../config');

router.get('/', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), uptime: process.uptime() });
});

router.get('/ready', async (req, res) => {
  const checks = { database: false, redis: false, stripe: false };
  
  try { checks.database = await db.testConnection(); } catch {}
  try { checks.redis = await redis.testConnection(); } catch {}
  try { checks.stripe = await stripe.testConnection(); } catch {}
  
  const allHealthy = Object.values(checks).every(Boolean);
  res.status(allHealthy ? 200 : 503).json({ status: allHealthy ? 'ready' : 'degraded', checks });
});

module.exports = router;
