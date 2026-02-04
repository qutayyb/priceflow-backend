/**
 * Logger Utility
 * Using Winston for structured logging
 */

const winston = require('winston');
const { config } = require('../config/env');

// Custom log format
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.printf(({ level, message, timestamp, stack, ...meta }) => {
    let log = `${timestamp} [${level.toUpperCase()}]: ${message}`;
    
    // Add metadata if present
    if (Object.keys(meta).length > 0) {
      log += ` ${JSON.stringify(meta)}`;
    }
    
    // Add stack trace for errors
    if (stack) {
      log += `\n${stack}`;
    }
    
    return log;
  })
);

// JSON format for production
const jsonFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  winston.format.json()
);

// Create logger
const logger = winston.createLogger({
  level: config.isDevelopment ? 'debug' : 'info',
  format: config.isProduction ? jsonFormat : logFormat,
  defaultMeta: { service: 'priceflow' },
  transports: [
    // Console output
    new winston.transports.Console({
      format: config.isDevelopment
        ? winston.format.combine(
            winston.format.colorize(),
            logFormat
          )
        : jsonFormat
    })
  ]
});

// Add file transports in production
if (config.isProduction) {
  logger.add(
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5
    })
  );
  
  logger.add(
    new winston.transports.File({
      filename: 'logs/combined.log',
      maxsize: 5242880,
      maxFiles: 5
    })
  );
}

// ============================================
// Specialized Logging Functions
// ============================================

/**
 * Log repricing event
 */
function logRepricing(event) {
  logger.info('Repricing event', {
    type: 'repricing',
    productId: event.productId,
    oldPrice: event.oldPrice,
    newPrice: event.newPrice,
    reason: event.reason,
    module: event.module,
    blocked: event.blocked
  });
}

/**
 * Log API request
 */
function logRequest(req, res, duration) {
  const level = res.statusCode >= 400 ? 'warn' : 'info';
  
  logger[level]('API Request', {
    type: 'request',
    method: req.method,
    path: req.originalUrl,
    status: res.statusCode,
    duration: `${duration}ms`,
    userId: req.user?.id,
    ip: req.ip
  });
}

/**
 * Log authentication event
 */
function logAuth(event) {
  logger.info('Auth event', {
    type: 'auth',
    action: event.action,
    userId: event.userId,
    email: event.email,
    success: event.success,
    ip: event.ip
  });
}

/**
 * Log alert triggered
 */
function logAlert(alert) {
  const level = alert.severity === 'critical' ? 'error' : 
                alert.severity === 'warning' ? 'warn' : 'info';
  
  logger[level]('Alert triggered', {
    type: 'alert',
    alertType: alert.type,
    severity: alert.severity,
    shopId: alert.shopId,
    productId: alert.productId,
    message: alert.message
  });
}

/**
 * Log billing event
 */
function logBilling(event) {
  logger.info('Billing event', {
    type: 'billing',
    action: event.action,
    userId: event.userId,
    plan: event.plan,
    amount: event.amount,
    stripeId: event.stripeId
  });
}

/**
 * Log cron job execution
 */
function logCron(job) {
  logger.info('Cron job', {
    type: 'cron',
    job: job.name,
    status: job.status,
    duration: job.duration,
    processed: job.processed,
    errors: job.errors
  });
}

/**
 * Log module intelligence execution
 */
function logModule(module) {
  logger.debug('Module execution', {
    type: 'module',
    module: module.name,
    shopId: module.shopId,
    productsProcessed: module.productsProcessed,
    duration: module.duration,
    recommendations: module.recommendations
  });
}

// ============================================
// Request Logger Middleware
// ============================================

function requestLogger() {
  return (req, res, next) => {
    const start = Date.now();
    
    // Log after response
    res.on('finish', () => {
      const duration = Date.now() - start;
      logRequest(req, res, duration);
    });
    
    next();
  };
}

module.exports = {
  logger,
  logRepricing,
  logRequest,
  logAuth,
  logAlert,
  logBilling,
  logCron,
  logModule,
  requestLogger
};
