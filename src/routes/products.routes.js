/**
 * Product Routes
 * ==============
 * /api/v1/products
 */

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { 
  generateId, 
  asyncHandler, 
  isValidUUID, 
  isValidEAN,
  getPlanLimits,
  calculateMargin,
  round
} = require('../utils/helpers');

router.use(authenticate);

/**
 * GET /products
 * List products with filters
 */
router.get('/', asyncHandler(async (req, res) => {
  const { shop_id, strategy, is_active, is_toxic, search, page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  
  let where = 'WHERE s.user_id = $1';
  const params = [req.userId];
  let i = 2;
  
  if (shop_id) { where += ` AND p.shop_id = $${i++}`; params.push(shop_id); }
  if (strategy) { where += ` AND p.strategy = $${i++}`; params.push(strategy); }
  if (is_active !== undefined) { where += ` AND p.is_active = $${i++}`; params.push(is_active === 'true'); }
  if (is_toxic !== undefined) { where += ` AND p.is_toxic = $${i++}`; params.push(is_toxic === 'true'); }
  if (search) { where += ` AND (p.title ILIKE $${i} OR p.ean ILIKE $${i} OR p.sku ILIKE $${i++})`; params.push(`%${search}%`); }
  
  // Count
  const count = await db.query(
    `SELECT COUNT(*) FROM products p JOIN shops s ON p.shop_id = s.id ${where}`,
    params
  );
  
  // Get products
  params.push(parseInt(limit), offset);
  const result = await db.query(
    `SELECT p.*, s.name as shop_name, s.commission_rate,
      (SELECT COUNT(*) FROM competitors c WHERE c.product_id = p.id AND c.match_type = 'exact') as competitor_count,
      (SELECT MIN(c.price + c.shipping) FROM competitors c WHERE c.product_id = p.id AND c.match_type = 'exact') as lowest_competitor
     FROM products p
     JOIN shops s ON p.shop_id = s.id
     ${where}
     ORDER BY p.updated_at DESC
     LIMIT $${i++} OFFSET $${i}`,
    params
  );
  
  const products = result.rows.map(p => {
    const margin = calculateMargin(
      parseFloat(p.current_price),
      parseFloat(p.cost_price),
      parseFloat(p.commission_rate)
    );
    
    return {
      id: p.id,
      shopId: p.shop_id,
      shopName: p.shop_name,
      ean: p.ean,
      sku: p.sku,
      asin: p.asin,
      title: p.title,
      costPrice: parseFloat(p.cost_price),
      minPrice: parseFloat(p.min_price),
      maxPrice: parseFloat(p.max_price),
      currentPrice: parseFloat(p.current_price),
      strategy: p.strategy,
      autopilotMode: p.autopilot_mode,
      isActive: p.is_active,
      isPaused: p.is_paused,
      isToxic: p.is_toxic,
      competitorCount: parseInt(p.competitor_count) || 0,
      lowestCompetitor: p.lowest_competitor ? parseFloat(p.lowest_competitor) : null,
      margin: margin.marginPercent,
      profit: margin.profit,
      updatedAt: p.updated_at
    };
  });
  
  res.json({
    data: products,
    pagination: {
      page: parseInt(page),
      limit: parseInt(limit),
      total: parseInt(count.rows[0].count),
      totalPages: Math.ceil(parseInt(count.rows[0].count) / parseInt(limit))
    }
  });
}));

/**
 * GET /products/:id
 * Get product details
 */
router.get('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  const result = await db.query(
    `SELECT p.*, s.name as shop_name, s.commission_rate, s.marketplace
     FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [req.params.id, req.userId]
  );
  
  const product = result.rows[0];
  if (!product) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  // Get competitors
  const competitors = await db.query(
    `SELECT * FROM competitors WHERE product_id = $1 ORDER BY (price + shipping) ASC`,
    [req.params.id]
  );
  
  // Get price history
  const history = await db.query(
    `SELECT price, source, created_at FROM price_history 
     WHERE product_id = $1 AND created_at > NOW() - INTERVAL '30 days'
     ORDER BY created_at DESC LIMIT 100`,
    [req.params.id]
  );
  
  // Get reprice events
  const events = await db.query(
    `SELECT * FROM reprice_events WHERE product_id = $1 ORDER BY created_at DESC LIMIT 10`,
    [req.params.id]
  );
  
  const margin = calculateMargin(
    parseFloat(product.current_price),
    parseFloat(product.cost_price),
    parseFloat(product.commission_rate)
  );
  
  res.json({
    id: product.id,
    shopId: product.shop_id,
    shopName: product.shop_name,
    marketplace: product.marketplace,
    ean: product.ean,
    sku: product.sku,
    asin: product.asin,
    title: product.title,
    costPrice: parseFloat(product.cost_price),
    minPrice: parseFloat(product.min_price),
    maxPrice: parseFloat(product.max_price),
    currentPrice: parseFloat(product.current_price),
    strategy: product.strategy,
    autopilotMode: product.autopilot_mode,
    category: product.category,
    brand: product.brand,
    isActive: product.is_active,
    isPaused: product.is_paused,
    isToxic: product.is_toxic,
    toxicReason: product.toxic_reason,
    margin,
    competitors: competitors.rows.map(c => ({
      id: c.id,
      sellerName: c.seller_name,
      price: parseFloat(c.price),
      shipping: parseFloat(c.shipping),
      totalPrice: parseFloat(c.price) + parseFloat(c.shipping),
      matchType: c.match_type,
      lastSeen: c.last_seen
    })),
    priceHistory: history.rows.map(h => ({
      price: parseFloat(h.price),
      source: h.source,
      date: h.created_at
    })),
    recentEvents: events.rows.map(e => ({
      id: e.id,
      oldPrice: parseFloat(e.old_price),
      newPrice: parseFloat(e.new_price),
      reason: e.reason,
      module: e.module_triggered,
      blocked: e.blocked_by_firewall,
      date: e.created_at
    })),
    createdAt: product.created_at,
    updatedAt: product.updated_at
  });
}));

/**
 * POST /products
 * Create product
 */
router.post('/', asyncHandler(async (req, res) => {
  const { 
    shop_id, ean, sku, asin, title, 
    cost_price, min_price, max_price, current_price,
    strategy, autopilot_mode, category, brand 
  } = req.body;
  
  // Validation
  if (!shop_id || !ean || !sku || !title || !cost_price || !min_price || !max_price) {
    return res.status(400).json({ error: 'Champs requis: shop_id, ean, sku, title, cost_price, min_price, max_price' });
  }
  
  if (!isValidUUID(shop_id)) {
    return res.status(400).json({ error: 'shop_id invalide' });
  }
  
  if (!isValidEAN(ean)) {
    return res.status(400).json({ error: 'EAN invalide (8 ou 13 chiffres)' });
  }
  
  if (min_price >= max_price) {
    return res.status(400).json({ error: 'Prix min doit être < prix max' });
  }
  
  if (cost_price >= min_price) {
    return res.status(400).json({ error: 'Prix de revient doit être < prix min' });
  }
  
  // Verify shop ownership
  const shop = await db.query(
    'SELECT id, commission_rate FROM shops WHERE id = $1 AND user_id = $2',
    [shop_id, req.userId]
  );
  
  if (!shop.rows[0]) {
    return res.status(404).json({ error: 'Boutique non trouvée' });
  }
  
  // Check SKU limit
  const limits = getPlanLimits(req.plan);
  const productCount = await db.query(
    `SELECT COUNT(*) FROM products p JOIN shops s ON p.shop_id = s.id WHERE s.user_id = $1`,
    [req.userId]
  );
  
  if (parseInt(productCount.rows[0].count) >= limits.maxSkus) {
    return res.status(403).json({ 
      error: `Votre plan ${req.plan} est limité à ${limits.maxSkus} SKUs` 
    });
  }
  
  const productId = generateId();
  const finalPrice = current_price || max_price;
  
  // Create product
  const product = await db.insert('products', {
    id: productId,
    shop_id,
    ean,
    sku,
    asin: asin || null,
    title,
    cost_price,
    min_price,
    max_price,
    current_price: finalPrice,
    strategy: strategy || 'competitive',
    autopilot_mode: autopilot_mode || 'balanced',
    category: category || null,
    brand: brand || null
  });
  
  // Record initial price
  await db.insert('price_history', {
    id: generateId(),
    product_id: productId,
    price: finalPrice,
    source: 'creation'
  });
  
  const margin = calculateMargin(finalPrice, cost_price, parseFloat(shop.rows[0].commission_rate));
  
  res.status(201).json({
    id: product.id,
    shopId: product.shop_id,
    ean: product.ean,
    sku: product.sku,
    title: product.title,
    currentPrice: parseFloat(product.current_price),
    strategy: product.strategy,
    margin: margin.marginPercent,
    createdAt: product.created_at
  });
}));

/**
 * PUT /products/:id
 * Update product
 */
router.put('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Verify ownership
  const existing = await db.query(
    `SELECT p.*, s.commission_rate FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [req.params.id, req.userId]
  );
  
  if (!existing.rows[0]) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  const oldProduct = existing.rows[0];
  const updates = {};
  
  const allowedFields = ['title', 'cost_price', 'min_price', 'max_price', 'current_price', 
                         'strategy', 'autopilot_mode', 'is_active', 'is_paused', 'category', 'brand'];
  
  allowedFields.forEach(field => {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  });
  
  if (Object.keys(updates).length === 0) {
    return res.json({ message: 'Rien à mettre à jour' });
  }
  
  // Track price change
  const priceChanged = updates.current_price && 
    parseFloat(updates.current_price) !== parseFloat(oldProduct.current_price);
  
  const product = await db.update('products', req.params.id, updates);
  
  // Record price history if changed
  if (priceChanged) {
    await db.insert('price_history', {
      id: generateId(),
      product_id: req.params.id,
      price: updates.current_price,
      source: 'manual'
    });
  }
  
  const margin = calculateMargin(
    parseFloat(product.current_price),
    parseFloat(product.cost_price),
    parseFloat(oldProduct.commission_rate)
  );
  
  res.json({
    id: product.id,
    title: product.title,
    currentPrice: parseFloat(product.current_price),
    strategy: product.strategy,
    isActive: product.is_active,
    isPaused: product.is_paused,
    margin: margin.marginPercent,
    updatedAt: product.updated_at
  });
}));

/**
 * DELETE /products/:id
 * Delete product
 */
router.delete('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Verify ownership
  const existing = await db.query(
    `SELECT p.id FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [req.params.id, req.userId]
  );
  
  if (!existing.rows[0]) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  await db.remove('products', req.params.id);
  
  res.json({ message: 'Produit supprimé' });
}));

/**
 * POST /products/bulk-update
 * Update multiple products
 */
router.post('/bulk-update', asyncHandler(async (req, res) => {
  const { product_ids, updates } = req.body;
  
  if (!product_ids || !Array.isArray(product_ids) || product_ids.length === 0) {
    return res.status(400).json({ error: 'product_ids requis' });
  }
  
  // Verify ownership
  const owned = await db.query(
    `SELECT p.id FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = ANY($1) AND s.user_id = $2`,
    [product_ids, req.userId]
  );
  
  const ownedIds = owned.rows.map(r => r.id);
  
  const validUpdates = {};
  ['strategy', 'autopilot_mode', 'is_active', 'is_paused'].forEach(f => {
    if (updates[f] !== undefined) validUpdates[f] = updates[f];
  });
  
  if (Object.keys(validUpdates).length === 0) {
    return res.json({ updated: 0 });
  }
  
  const setClause = Object.keys(validUpdates).map((k, i) => `${k} = $${i + 1}`).join(', ');
  
  const result = await db.query(
    `UPDATE products SET ${setClause}, updated_at = NOW()
     WHERE id = ANY($${Object.keys(validUpdates).length + 1}) RETURNING id`,
    [...Object.values(validUpdates), ownedIds]
  );
  
  res.json({ updated: result.rowCount });
}));

module.exports = router;
