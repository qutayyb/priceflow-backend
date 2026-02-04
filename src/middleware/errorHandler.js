/**
 * Error Handling Middleware
 */
const { config } = require('../config/env');

class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
  }
}

class ValidationError extends AppError {
  constructor(message) { super(message, 400, 'VALIDATION_ERROR'); }
}

class AuthenticationError extends AppError {
  constructor(message = 'Non authentifié') { super(message, 401, 'AUTHENTICATION_ERROR'); }
}

class ForbiddenError extends AppError {
  constructor(message = 'Accès refusé') { super(message, 403, 'FORBIDDEN_ERROR'); }
}

class NotFoundError extends AppError {
  constructor(resource = 'Ressource') { super(`${resource} non trouvé(e)`, 404, 'NOT_FOUND'); }
}

class ConflictError extends AppError {
  constructor(message = 'Conflit') { super(message, 409, 'CONFLICT_ERROR'); }
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function notFoundHandler(req, res) {
  res.status(404).json({ error: 'Route non trouvée', code: 'NOT_FOUND', path: req.originalUrl });
}

function errorHandler(err, req, res, next) {
  console.error('Error:', err.message);
  if (config.isDevelopment) console.error(err.stack);
  
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Erreur interne du serveur';
  let code = err.code || 'INTERNAL_ERROR';
  
  if (err.code === '23505') { statusCode = 409; message = 'Cette ressource existe déjà'; code = 'DUPLICATE_ERROR'; }
  if (err.name === 'JsonWebTokenError') { statusCode = 401; message = 'Token invalide'; code = 'INVALID_TOKEN'; }
  if (err.name === 'TokenExpiredError') { statusCode = 401; message = 'Token expiré'; code = 'TOKEN_EXPIRED'; }
  if (err.type === 'StripeCardError') { statusCode = 400; code = 'PAYMENT_ERROR'; }
  
  res.status(statusCode).json({ error: message, code, ...(config.isDevelopment && { stack: err.stack }) });
}

function successResponse(res, data, statusCode = 200) {
  res.status(statusCode).json(data);
}

function paginatedResponse(res, data, { page, limit, total }) {
  res.json({ data, pagination: { page: parseInt(page), limit: parseInt(limit), total: parseInt(total), totalPages: Math.ceil(total / limit) } });
}

module.exports = {
  AppError, ValidationError, AuthenticationError, ForbiddenError, NotFoundError, ConflictError,
  asyncHandler, notFoundHandler, errorHandler, successResponse, paginatedResponse
};
