/**
 * PriceFlow Backend - Main Application
 * Version 2.0
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

// Load environment first
const { config, validateEnv } = require('./config/env');

// Initialize app
const app = express();

// ============================================
// MIDDLEWARE
// ============================================

// Security headers
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

// CORS
app.use(cors({
  origin: [
    config.frontendUrl,
    'http://localhost:3000',
    'http://localhost:5173',
    'https://priceflow-eight.vercel.app'
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Body parsing (except for webhook routes)
app.use((req, res, next) => {
  if (req.originalUrl.includes('/webhooks/stripe')) {
    next();
  } else {
    express.json({ limit: '10mb' })(req, res, next);
  }
});

app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    if (config.isDevelopment || duration > 1000) {
      console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
    }
  });
  next();
});

// ============================================
// ROUTES
// ============================================

// API routes
const routes = require('./routes');
app.use('/api/v1', routes);

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'PriceFlow API',
    version: '2.0.0',
    status: 'running',
    docs: '/api/v1/health'
  });
});

// ============================================
// ERROR HANDLING
// ============================================

const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

app.use(notFoundHandler);
app.use(errorHandler);

// ============================================
// STARTUP
// ============================================

async function startServer() {
  console.log('🚀 Starting PriceFlow API Server...');
  console.log(`📍 Environment: ${config.nodeEnv}`);
  
  // Validate environment
  validateEnv();
  
  // Test database connection
  const { testConnection: testDb } = require('./config/database');
  const dbConnected = await testDb();
  
  if (!dbConnected && config.isProduction) {
    console.error('❌ Database connection required in production');
    process.exit(1);
  }
  
  // Test Redis connection
  const { testConnection: testRedis } = require('./config/redis');
  await testRedis();
  
  // Test Stripe connection
  const { testConnection: testStripe } = require('./config/stripe');
  await testStripe();
  
  // Start server
  const server = app.listen(config.port, () => {
    console.log(`✅ PriceFlow API running on port ${config.port}`);
    console.log(`📡 Frontend URL: ${config.frontendUrl}`);
    console.log('');
    console.log('Available endpoints:');
    console.log('  GET  /api/v1/health');
    console.log('  POST /api/v1/auth/register');
    console.log('  POST /api/v1/auth/login');
    console.log('  GET  /api/v1/shops');
    console.log('  GET  /api/v1/products');
    console.log('  POST /api/v1/repricing/calculate');
    console.log('  GET  /api/v1/billing/status');
    console.log('  POST /api/v1/leads');
  });
  
  // Graceful shutdown
  process.on('SIGTERM', async () => {
    console.log('SIGTERM received, shutting down...');
    server.close(async () => {
      const { closePool } = require('./config/database');
      await closePool();
      process.exit(0);
    });
  });
}

// Start
startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

module.exports = app;
