/**
 * Authentication Middleware
 */
const jwt = require('jsonwebtoken');
const { config } = require('../config/env');
const { query } = require('../config/database');
const { get, set, TTL, KEYS } = require('../config/redis');

function generateToken(userId) {
  return jwt.sign({ userId }, config.jwt.secret, { expiresIn: config.jwt.expiresIn });
}

function generateRefreshToken(userId) {
  return jwt.sign({ userId, type: 'refresh' }, config.jwt.secret, { expiresIn: config.jwt.refreshExpiresIn });
}

function verifyRefreshToken(token) {
  try {
    const decoded = jwt.verify(token, config.jwt.secret);
    if (decoded.type !== 'refresh') return null;
    return decoded.userId;
  } catch { return null; }
}

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Token manquant' });
    }
    
    const token = authHeader.split(' ')[1];
    
    let decoded;
    try {
      decoded = jwt.verify(token, config.jwt.secret);
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token expiré' });
      }
      return res.status(401).json({ error: 'Token invalide' });
    }
    
    const cacheKey = KEYS.USER + decoded.userId;
    let user = await get(cacheKey);
    
    if (!user) {
      const result = await query(
        `SELECT u.*, s.plan, s.status as subscription_status
         FROM users u LEFT JOIN subscriptions s ON u.id = s.user_id WHERE u.id = $1`,
        [decoded.userId]
      );
      
      if (!result.rows[0]) {
        return res.status(401).json({ error: 'Utilisateur non trouvé' });
      }
      
      user = result.rows[0];
      await set(cacheKey, JSON.stringify(user), TTL.MEDIUM);
    } else if (typeof user === 'string') {
      user = JSON.parse(user);
    }
    
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Compte suspendu' });
    }
    
    req.userId = decoded.userId;
    req.user = user;
    req.plan = user.plan || 'free';
    
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(500).json({ error: 'Erreur d\'authentification' });
  }
}

async function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return next();
  return authenticate(req, res, next);
}

module.exports = { generateToken, generateRefreshToken, verifyRefreshToken, authenticate, optionalAuth };
