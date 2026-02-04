/**
 * Competitor Routes
 * =================
 * /api/v1/competitors
 */

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { generateId, asyncHandler, isValidUUID } = require('../utils/helpers');

router.use(authenticate);

/**
 * GET /competitors/product/:productId
 * Get competitors for a product
 */
router.get('/product/:productId', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.productId)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Verify ownership
  const product = await db.query(
    `SELECT p.id, p.current_price FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [req.params.productId, req.userId]
  );
  
  if (!product.rows[0]) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  const myPrice = parseFloat(product.rows[0].current_price);
  
  const result = await db.query(
    `SELECT * FROM competitors WHERE product_id = $1 ORDER BY (price + shipping) ASC`,
    [req.params.productId]
  );
  
  let myPosition = 1;
  const competitors = result.rows.map(c => {
    const totalPrice = parseFloat(c.price) + parseFloat(c.shipping);
    if (totalPrice < myPrice) myPosition++;
    
    return {
      id: c.id,
      sellerName: c.seller_name,
      price: parseFloat(c.price),
      shipping: parseFloat(c.shipping),
      totalPrice,
      rating: c.rating ? parseFloat(c.rating) : null,
      stockStatus: c.stock_status,
      matchType: c.match_type,
      url: c.url,
      lastSeen: c.last_seen,
      createdAt: c.created_at
    };
  });
  
  res.json({
    productId: req.params.productId,
    myPrice,
    myPosition,
    totalCompetitors: competitors.length,
    competitors
  });
}));

/**
 * POST /competitors
 * Add competitor
 */
router.post('/', asyncHandler(async (req, res) => {
  const { product_id, seller_name, price, shipping, url, match_type } = req.body;
  
  if (!product_id || !seller_name || price === undefined) {
    return res.status(400).json({ error: 'product_id, seller_name et price requis' });
  }
  
  if (!isValidUUID(product_id)) {
    return res.status(400).json({ error: 'product_id invalide' });
  }
  
  // Verify ownership
  const product = await db.query(
    `SELECT p.id FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [product_id, req.userId]
  );
  
  if (!product.rows[0]) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  const competitor = await db.insert('competitors', {
    id: generateId(),
    product_id,
    seller_name,
    price,
    shipping: shipping || 0,
    url: url || null,
    match_type: match_type || 'exact',
    last_seen: new Date()
  });
  
  res.status(201).json({
    id: competitor.id,
    sellerName: competitor.seller_name,
    price: parseFloat(competitor.price),
    shipping: parseFloat(competitor.shipping),
    matchType: competitor.match_type,
    createdAt: competitor.created_at
  });
}));

/**
 * PUT /competitors/:id
 * Update competitor
 */
router.put('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Verify ownership
  const existing = await db.query(
    `SELECT c.id FROM competitors c
     JOIN products p ON c.product_id = p.id
     JOIN shops s ON p.shop_id = s.id
     WHERE c.id = $1 AND s.user_id = $2`,
    [req.params.id, req.userId]
  );
  
  if (!existing.rows[0]) {
    return res.status(404).json({ error: 'Concurrent non trouvé' });
  }
  
  const { price, shipping, match_type, stock_status } = req.body;
  
  const updates = { last_seen: new Date() };
  if (price !== undefined) updates.price = price;
  if (shipping !== undefined) updates.shipping = shipping;
  if (match_type) updates.match_type = match_type;
  if (stock_status) updates.stock_status = stock_status;
  
  const competitor = await db.update('competitors', req.params.id, updates);
  
  res.json({
    id: competitor.id,
    price: parseFloat(competitor.price),
    shipping: parseFloat(competitor.shipping),
    matchType: competitor.match_type,
    lastSeen: competitor.last_seen
  });
}));

/**
 * DELETE /competitors/:id
 * Remove competitor
 */
router.delete('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Verify ownership
  const existing = await db.query(
    `SELECT c.id FROM competitors c
     JOIN products p ON c.product_id = p.id
     JOIN shops s ON p.shop_id = s.id
     WHERE c.id = $1 AND s.user_id = $2`,
    [req.params.id, req.userId]
  );
  
  if (!existing.rows[0]) {
    return res.status(404).json({ error: 'Concurrent non trouvé' });
  }
  
  await db.remove('competitors', req.params.id);
  
  res.json({ message: 'Concurrent supprimé' });
}));

module.exports = router;
