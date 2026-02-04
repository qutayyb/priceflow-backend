/**
 * Authentication Routes
 * =====================
 * /api/v1/auth
 */

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const { generateToken, generateRefreshToken, verifyToken, authenticate } = require('../middleware/auth');
const { 
  generateId, 
  generateToken: generateRandomToken, 
  hashToken, 
  hashPassword, 
  comparePassword,
  asyncHandler,
  isValidEmail
} = require('../utils/helpers');

/**
 * POST /auth/register
 * Create new account
 */
router.post('/register', asyncHandler(async (req, res) => {
  const { email, password, name, company } = req.body;
  
  // Validation
  if (!email || !password || !name) {
    return res.status(400).json({ error: 'Email, mot de passe et nom requis' });
  }
  
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Email invalide' });
  }
  
  if (password.length < 8) {
    return res.status(400).json({ error: 'Mot de passe: minimum 8 caractères' });
  }
  
  // Check if email exists
  const existing = await db.query(
    'SELECT id FROM users WHERE email = $1',
    [email.toLowerCase()]
  );
  
  if (existing.rows[0]) {
    return res.status(409).json({ error: 'Un compte avec cet email existe déjà' });
  }
  
  // Hash password
  const passwordHash = await hashPassword(password);
  
  // Create user
  const userId = generateId();
  const user = await db.insert('users', {
    id: userId,
    email: email.toLowerCase(),
    password_hash: passwordHash,
    name,
    company: company || null,
    role: 'admin',
    status: 'active'
  });
  
  // Create default subscription (free trial)
  await db.insert('subscriptions', {
    id: generateId(),
    user_id: userId,
    plan: 'starter',
    status: 'trialing',
    current_period_end: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) // 14 days
  });
  
  // Generate tokens
  const accessToken = generateToken(userId);
  const refreshToken = generateRefreshToken(userId);
  
  res.status(201).json({
    message: 'Compte créé avec succès',
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      company: user.company
    },
    accessToken,
    refreshToken
  });
}));

/**
 * POST /auth/login
 * Authenticate user
 */
router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  
  if (!email || !password) {
    return res.status(400).json({ error: 'Email et mot de passe requis' });
  }
  
  // Find user
  const result = await db.query(
    `SELECT u.*, s.plan, s.status as subscription_status
     FROM users u
     LEFT JOIN subscriptions s ON u.id = s.user_id
     WHERE u.email = $1`,
    [email.toLowerCase()]
  );
  
  const user = result.rows[0];
  
  if (!user) {
    return res.status(401).json({ error: 'Email ou mot de passe incorrect' });
  }
  
  // Check password
  const isValid = await comparePassword(password, user.password_hash);
  if (!isValid) {
    return res.status(401).json({ error: 'Email ou mot de passe incorrect' });
  }
  
  // Check account status
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Compte suspendu' });
  }
  
  // Update last login
  await db.query(
    'UPDATE users SET last_login = NOW() WHERE id = $1',
    [user.id]
  );
  
  // Generate tokens
  const accessToken = generateToken(user.id);
  const refreshToken = generateRefreshToken(user.id);
  
  res.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      company: user.company,
      plan: user.plan || 'free',
      subscriptionStatus: user.subscription_status
    },
    accessToken,
    refreshToken
  });
}));

/**
 * POST /auth/refresh
 * Refresh access token
 */
router.post('/refresh', asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  
  if (!refreshToken) {
    return res.status(400).json({ error: 'Refresh token manquant' });
  }
  
  const decoded = verifyToken(refreshToken);
  if (!decoded || decoded.type !== 'refresh') {
    return res.status(401).json({ error: 'Refresh token invalide' });
  }
  
  // Check user exists
  const user = await db.findById('users', decoded.userId);
  if (!user || user.status === 'suspended') {
    return res.status(401).json({ error: 'Utilisateur non trouvé ou suspendu' });
  }
  
  // Generate new tokens
  const newAccessToken = generateToken(decoded.userId);
  const newRefreshToken = generateRefreshToken(decoded.userId);
  
  res.json({
    accessToken: newAccessToken,
    refreshToken: newRefreshToken
  });
}));

/**
 * POST /auth/forgot-password
 * Request password reset
 */
router.post('/forgot-password', asyncHandler(async (req, res) => {
  const { email } = req.body;
  
  if (!email) {
    return res.status(400).json({ error: 'Email requis' });
  }
  
  // Always return success to prevent email enumeration
  const user = await db.findOne('users', 'email', email.toLowerCase());
  
  if (user) {
    // Generate reset token
    const resetToken = generateRandomToken(32);
    const tokenHash = hashToken(resetToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    
    // Delete old tokens
    await db.query('DELETE FROM password_resets WHERE user_id = $1', [user.id]);
    
    // Store new token
    await db.insert('password_resets', {
      id: generateId(),
      user_id: user.id,
      token_hash: tokenHash,
      expires_at: expiresAt
    });
    
    // TODO: Send email with resetToken
    console.log(`Password reset token for ${email}: ${resetToken}`);
  }
  
  res.json({ 
    message: 'Si un compte existe avec cet email, un lien de réinitialisation a été envoyé' 
  });
}));

/**
 * POST /auth/reset-password
 * Reset password with token
 */
router.post('/reset-password', asyncHandler(async (req, res) => {
  const { token, password } = req.body;
  
  if (!token || !password) {
    return res.status(400).json({ error: 'Token et nouveau mot de passe requis' });
  }
  
  if (password.length < 8) {
    return res.status(400).json({ error: 'Mot de passe: minimum 8 caractères' });
  }
  
  const tokenHash = hashToken(token);
  
  // Find valid token
  const result = await db.query(
    `SELECT user_id, expires_at FROM password_resets WHERE token_hash = $1`,
    [tokenHash]
  );
  
  const reset = result.rows[0];
  
  if (!reset) {
    return res.status(400).json({ error: 'Token invalide' });
  }
  
  if (new Date(reset.expires_at) < new Date()) {
    await db.query('DELETE FROM password_resets WHERE token_hash = $1', [tokenHash]);
    return res.status(400).json({ error: 'Token expiré' });
  }
  
  // Hash new password
  const passwordHash = await hashPassword(password);
  
  // Update password
  await db.query(
    'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
    [passwordHash, reset.user_id]
  );
  
  // Delete reset token
  await db.query('DELETE FROM password_resets WHERE user_id = $1', [reset.user_id]);
  
  res.json({ message: 'Mot de passe mis à jour avec succès' });
}));

/**
 * GET /auth/me
 * Get current user
 */
router.get('/me', authenticate, asyncHandler(async (req, res) => {
  const result = await db.query(
    `SELECT 
      u.id, u.email, u.name, u.company, u.role, u.status, u.created_at,
      s.plan, s.status as subscription_status, s.current_period_end,
      COUNT(DISTINCT sh.id) as shop_count,
      COUNT(DISTINCT p.id) as product_count
     FROM users u
     LEFT JOIN subscriptions s ON u.id = s.user_id
     LEFT JOIN shops sh ON u.id = sh.user_id
     LEFT JOIN products p ON sh.id = p.shop_id
     WHERE u.id = $1
     GROUP BY u.id, s.id`,
    [req.userId]
  );
  
  const user = result.rows[0];
  
  if (!user) {
    return res.status(404).json({ error: 'Utilisateur non trouvé' });
  }
  
  res.json({
    id: user.id,
    email: user.email,
    name: user.name,
    company: user.company,
    role: user.role,
    plan: user.plan || 'free',
    subscriptionStatus: user.subscription_status,
    currentPeriodEnd: user.current_period_end,
    shopCount: parseInt(user.shop_count) || 0,
    productCount: parseInt(user.product_count) || 0,
    createdAt: user.created_at
  });
}));

/**
 * PUT /auth/me
 * Update current user
 */
router.put('/me', authenticate, asyncHandler(async (req, res) => {
  const { name, company } = req.body;
  
  const updates = {};
  if (name) updates.name = name;
  if (company !== undefined) updates.company = company;
  
  if (Object.keys(updates).length === 0) {
    return res.json({ message: 'Rien à mettre à jour' });
  }
  
  const user = await db.update('users', req.userId, updates);
  
  res.json({
    id: user.id,
    email: user.email,
    name: user.name,
    company: user.company
  });
}));

module.exports = router;
