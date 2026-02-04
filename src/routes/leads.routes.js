/**
 * Leads Routes
 * For landing page lead capture
 */

const express = require('express');
const router = express.Router();

const { db } = require('../config');
const { authLimiter } = require('../middleware/rateLimit');
const { asyncHandler, successResponse, ConflictError } = require('../middleware/errorHandler');
const { generateId } = require('../utils');

/**
 * POST /leads
 * Capture lead from landing page
 */
router.post('/',
  authLimiter,
  asyncHandler(async (req, res) => {
    const { email, source = 'landing' } = req.body;
    
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Email invalide' });
    }
    
    // Check if already exists
    const existing = await db.query(
      'SELECT id FROM leads WHERE email = $1',
      [email.toLowerCase()]
    );
    
    if (existing.rows[0]) {
      return successResponse(res, { 
        message: 'Vous êtes déjà inscrit !',
        alreadyExists: true 
      });
    }
    
    // Create lead
    await db.insert('leads', {
      id: generateId(),
      email: email.toLowerCase(),
      source,
      ip_address: req.ip,
      user_agent: req.headers['user-agent']
    });
    
    successResponse(res, { 
      message: 'Bienvenue ! Nous vous contacterons bientôt.',
      success: true 
    }, 201);
  })
);

/**
 * GET /leads/count
 * Get lead count (public for social proof)
 */
router.get('/count', asyncHandler(async (req, res) => {
  const result = await db.query('SELECT COUNT(*) FROM leads');
  successResponse(res, { 
    count: parseInt(result.rows[0].count) || 0 
  });
}));

module.exports = router;
