/**
 * Shop Routes
 * ===========
 * /api/v1/shops
 */

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { generateId, asyncHandler, isValidUUID, getPlanLimits } = require('../utils/helpers');

// All routes require authentication
router.use(authenticate);

/**
 * GET /shops
 * List all shops
 */
router.get('/', asyncHandler(async (req, res) => {
  const result = await db.query(
    `SELECT s.*, 
      COUNT(DISTINCT p.id) as product_count,
      COUNT(DISTINCT p.id) FILTER (WHERE p.is_active = true) as active_count
     FROM shops s
     LEFT JOIN products p ON s.id = p.shop_id
     WHERE s.user_id = $1
     GROUP BY s.id
     ORDER BY s.created_at DESC`,
    [req.userId]
  );
  
  res.json(result.rows.map(s => ({
    id: s.id,
    name: s.name,
    marketplace: s.marketplace,
    marketplaceShopId: s.marketplace_shop_id,
    commissionRate: parseFloat(s.commission_rate),
    isActive: s.is_active,
    productCount: parseInt(s.product_count) || 0,
    activeCount: parseInt(s.active_count) || 0,
    createdAt: s.created_at
  })));
}));

/**
 * GET /shops/:id
 * Get shop details
 */
router.get('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  const result = await db.query(
    `SELECT s.*, 
      COUNT(DISTINCT p.id) as product_count,
      COUNT(DISTINCT c.id) as competitor_count
     FROM shops s
     LEFT JOIN products p ON s.id = p.shop_id
     LEFT JOIN competitors c ON p.id = c.product_id
     WHERE s.id = $1 AND s.user_id = $2
     GROUP BY s.id`,
    [req.params.id, req.userId]
  );
  
  const shop = result.rows[0];
  
  if (!shop) {
    return res.status(404).json({ error: 'Boutique non trouvée' });
  }
  
  res.json({
    id: shop.id,
    name: shop.name,
    marketplace: shop.marketplace,
    marketplaceShopId: shop.marketplace_shop_id,
    commissionRate: parseFloat(shop.commission_rate),
    isActive: shop.is_active,
    settings: shop.settings,
    productCount: parseInt(shop.product_count) || 0,
    competitorCount: parseInt(shop.competitor_count) || 0,
    createdAt: shop.created_at,
    updatedAt: shop.updated_at
  });
}));

/**
 * POST /shops
 * Create shop
 */
router.post('/', asyncHandler(async (req, res) => {
  const { name, marketplace, marketplace_shop_id, commission_rate } = req.body;
  
  // Validation
  if (!name || !marketplace) {
    return res.status(400).json({ error: 'Nom et marketplace requis' });
  }
  
  const validMarketplaces = ['amazon', 'cdiscount', 'fnac', 'rakuten'];
  if (!validMarketplaces.includes(marketplace.toLowerCase())) {
    return res.status(400).json({ error: 'Marketplace invalide' });
  }
  
  // Check plan limits
  const limits = getPlanLimits(req.plan);
  const shopCount = await db.query(
    'SELECT COUNT(*) FROM shops WHERE user_id = $1',
    [req.userId]
  );
  
  if (parseInt(shopCount.rows[0].count) >= limits.maxShops) {
    return res.status(403).json({ 
      error: `Votre plan ${req.plan} est limité à ${limits.maxShops} boutique(s)` 
    });
  }
  
  // Create shop
  const shop = await db.insert('shops', {
    id: generateId(),
    user_id: req.userId,
    name,
    marketplace: marketplace.toLowerCase(),
    marketplace_shop_id: marketplace_shop_id || null,
    commission_rate: commission_rate || 15
  });
  
  res.status(201).json({
    id: shop.id,
    name: shop.name,
    marketplace: shop.marketplace,
    commissionRate: parseFloat(shop.commission_rate),
    isActive: shop.is_active,
    createdAt: shop.created_at
  });
}));

/**
 * PUT /shops/:id
 * Update shop
 */
router.put('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Check ownership
  const existing = await db.query(
    'SELECT id FROM shops WHERE id = $1 AND user_id = $2',
    [req.params.id, req.userId]
  );
  
  if (!existing.rows[0]) {
    return res.status(404).json({ error: 'Boutique non trouvée' });
  }
  
  const { name, commission_rate, is_active } = req.body;
  
  const updates = {};
  if (name) updates.name = name;
  if (commission_rate !== undefined) updates.commission_rate = commission_rate;
  if (is_active !== undefined) updates.is_active = is_active;
  
  const shop = await db.update('shops', req.params.id, updates);
  
  res.json({
    id: shop.id,
    name: shop.name,
    marketplace: shop.marketplace,
    commissionRate: parseFloat(shop.commission_rate),
    isActive: shop.is_active,
    updatedAt: shop.updated_at
  });
}));

/**
 * DELETE /shops/:id
 * Delete shop
 */
router.delete('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Check ownership
  const existing = await db.query(
    'SELECT id FROM shops WHERE id = $1 AND user_id = $2',
    [req.params.id, req.userId]
  );
  
  if (!existing.rows[0]) {
    return res.status(404).json({ error: 'Boutique non trouvée' });
  }
  
  await db.remove('shops', req.params.id);
  
  res.json({ message: 'Boutique supprimée' });
}));

/**
 * GET /shops/:id/stats
 * Get shop statistics
 */
router.get('/:id/stats', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Check ownership
  const shop = await db.query(
    'SELECT id FROM shops WHERE id = $1 AND user_id = $2',
    [req.params.id, req.userId]
  );
  
  if (!shop.rows[0]) {
    return res.status(404).json({ error: 'Boutique non trouvée' });
  }
  
  // Product stats
  const products = await db.query(
    `SELECT 
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE is_active = true) as active,
      COUNT(*) FILTER (WHERE is_toxic = true) as toxic,
      AVG(current_price) as avg_price,
      SUM(current_price - cost_price) as total_margin
     FROM products WHERE shop_id = $1`,
    [req.params.id]
  );
  
  // Repricing stats (7 days)
  const repricing = await db.query(
    `SELECT 
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE blocked_by_firewall = true) as blocked
     FROM reprice_events re
     JOIN products p ON re.product_id = p.id
     WHERE p.shop_id = $1 AND re.created_at > NOW() - INTERVAL '7 days'`,
    [req.params.id]
  );
  
  // Alert stats
  const alerts = await db.query(
    `SELECT 
      COUNT(*) FILTER (WHERE severity = 'critical' AND read = false) as critical,
      COUNT(*) FILTER (WHERE read = false) as unread
     FROM alerts WHERE shop_id = $1`,
    [req.params.id]
  );
  
  const p = products.rows[0];
  const r = repricing.rows[0];
  const a = alerts.rows[0];
  
  res.json({
    products: {
      total: parseInt(p.total) || 0,
      active: parseInt(p.active) || 0,
      toxic: parseInt(p.toxic) || 0,
      avgPrice: parseFloat(p.avg_price) || 0,
      totalMargin: parseFloat(p.total_margin) || 0
    },
    repricing: {
      total7d: parseInt(r.total) || 0,
      blocked: parseInt(r.blocked) || 0
    },
    alerts: {
      critical: parseInt(a.critical) || 0,
      unread: parseInt(a.unread) || 0
    }
  });
}));

module.exports = router;
