/**
 * Environment Configuration
 */
require('dotenv').config();

const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isDevelopment: process.env.NODE_ENV !== 'production',
  isProduction: process.env.NODE_ENV === 'production',
  port: parseInt(process.env.PORT, 10) || 3001,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    refreshExpiresIn: '30d'
  },
  
  database: { url: process.env.DATABASE_URL },
  
  supabase: {
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    serviceKey: process.env.SUPABASE_SERVICE_KEY
  },
  
  redis: {
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN
  },
  
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY,
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET
  },
  
  resend: { apiKey: process.env.RESEND_API_KEY },
  anthropic: { apiKey: process.env.ANTHROPIC_API_KEY },
  
  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 900000,
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || 100
  },
  
  repricing: {
    intervalMinutes: parseInt(process.env.REPRICING_INTERVAL_MINUTES, 10) || 15,
    maxChangePercent: parseInt(process.env.MAX_PRICE_CHANGE_PERCENT, 10) || 15
  },
  
  plans: {
    free: { maxSkus: 50, maxShops: 1, maxRepricesPerDay: 100 },
    starter: { maxSkus: 500, maxShops: 1, maxRepricesPerDay: 1000 },
    pro: { maxSkus: 5000, maxShops: 5, maxRepricesPerDay: 10000 },
    enterprise: { maxSkus: 999999, maxShops: 999, maxRepricesPerDay: 100000 }
  }
};

function validateEnv() {
  const required = ['JWT_SECRET', 'DATABASE_URL'];
  const missing = required.filter(key => !process.env[key]);
  
  if (missing.length > 0) {
    console.error('❌ Missing required environment variables:', missing.join(', '));
    process.exit(1);
  }
  console.log('✅ Environment variables validated');
}

module.exports = { config, validateEnv };
