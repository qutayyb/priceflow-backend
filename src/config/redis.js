/**
 * Redis Cache Configuration
 */
const { config } = require('./env');

let Redis, redis = null;

const TTL = { SHORT: 60, MEDIUM: 300, LONG: 3600, DAY: 86400 };
const KEYS = { USER: 'user:', SHOP: 'shop:', PRODUCT: 'product:', RATE: 'rate:' };

async function initRedis() {
  if (redis) return redis;
  if (!config.redis.url || !config.redis.token) {
    console.warn('⚠️ Redis not configured - caching disabled');
    return null;
  }
  try {
    Redis = (await import('@upstash/redis')).Redis;
    redis = new Redis({ url: config.redis.url, token: config.redis.token });
    return redis;
  } catch (error) {
    console.error('Redis init failed:', error.message);
    return null;
  }
}

async function get(key) {
  const r = await initRedis();
  if (!r) return null;
  try { return await r.get(key); } catch { return null; }
}

async function set(key, value, ttl = TTL.MEDIUM) {
  const r = await initRedis();
  if (!r) return false;
  try { await r.set(key, value, { ex: ttl }); return true; } catch { return false; }
}

async function del(key) {
  const r = await initRedis();
  if (!r) return false;
  try { await r.del(key); return true; } catch { return false; }
}

async function testConnection() {
  const r = await initRedis();
  if (!r) return false;
  try { await r.ping(); console.log('✅ Redis connected'); return true; }
  catch { console.error('❌ Redis connection failed'); return false; }
}

module.exports = { initRedis, get, set, del, testConnection, TTL, KEYS };
