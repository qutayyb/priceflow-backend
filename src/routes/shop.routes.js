/**
 * Shop Management Routes
 * Multi-shop / multi-marketplace support
 */

const express = require('express');
const router = express.Router();

const { query, insert, update, remove } = require('../config/database');
const { del, PREFIX } = require('../config/redis');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { validate, validateUUID } = require('../middleware/validate');
const { 
  asyncHandler, 
  successResponse,
  paginatedResponse,
  NotFoundError,
  ForbiddenError
} = require('../middleware/errorHandler');
const { generateId } = require('../utils/helpers');
const { config } = require('../config/env');

// All shop routes require authentication
router.use(authenticate);

/**
 * GET /shops
 * List all shops for current user
 */
router.get('/',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT s.*, 
              COUNT(DISTINCT p.id) as product_count,
              COUNT(DISTINCT p.id) FILTER (WHERE p.is_active = true) as active_products
       FROM shops s
       LEFT JOIN products p ON s.id = p.shop_id
       WHERE s.user_id = $1
       GROUP BY s.id
       ORDER BY s.created_at DESC`,
      [req.userId]
    );
    
    successResponse(res, result.rows.map(shop => ({
      id: shop.id,
      name: shop.name,
      marketplace: shop.marketplace,
      marketplaceShopId: shop.marketplace_shop_id,
      commissionRate: parseFloat(shop.commission_rate),
      isActive: shop.is_active,
      productCount: parseInt(shop.product_count) || 0,
      activeProducts: parseInt(shop.active_products) || 0,
      createdAt: shop.created_at
    })));
  })
);

/**
 * GET /shops/:id
 * Get shop details
 */
router.get('/:id',
  validateUUID('id'),
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT s.*, 
              COUNT(DISTINCT p.id) as product_count,
              COUNT(DISTINCT p.id) FILTER (WHERE p.is_active = true) as active_products,
              COUNT(DISTINCT c.id) as competitor_count
       FROM shops s
       LEFT JOIN products p ON s.id = p.shop_id
       LEFT JOIN competitors c ON p.id = c.product_id
       WHERE s.id = $1 AND s.user_id = $2
       GROUP BY s.id`,
      [req.params.id, req.userId]
    );
    
    if (!result.rows[0]) {
      throw new NotFoundError('Shop');
    }
    
    const shop = result.rows[0];
    
    successResponse(res, {
      id: shop.id,
      name: shop.name,
      marketplace: shop.marketplace,
      marketplaceShopId: shop.marketplace_shop_id,
      commissionRate: parseFloat(shop.commission_rate),
      isActive: shop.is_active,
      settings: shop.settings,
      productCount: parseInt(shop.product_count) || 0,
      activeProducts: parseInt(shop.active_products) || 0,
      competitorCount: parseInt(shop.competitor_count) || 0,
      createdAt: shop.created_at,
      updatedAt: shop.updated_at
    });
  })
);

/**
 * POST /shops
 * Create a new shop
 */
router.post('/',
  requirePermission('shop:manage'),
  validate('createShop'),
  asyncHandler(async (req, res) => {
    const { name, marketplace, marketplace_shop_id, commission_rate, api_credentials } = req.body;
    
    // Check plan limits
    const planLimits = config.plans[req.user.plan] || config.plans.starter;
    
    const countResult = await query(
      'SELECT COUNT(*) FROM shops WHERE user_id = $1',
      [req.userId]
    );
    
    const shopCount = parseInt(countResult.rows[0].count);
    
    if (shopCount >= planLimits.maxShops) {
      throw new ForbiddenError(`Your plan allows maximum ${planLimits.maxShops} shop(s). Please upgrade.`);
    }
    
    // Create shop
    const shopId = generateId();
    const shop = await insert('shops', {
      id: shopId,
      user_id: req.userId,
      name,
      marketplace,
      marketplace_shop_id,
      commission_rate: commission_rate || 15,
      api_credentials: api_credentials ? JSON.stringify(api_credentials) : null,
      is_active: true,
      settings: JSON.stringify({
        notifications: { email: true },
        repricing: { enabled: true }
      })
    });
    
    successResponse(res, {
      id: shop.id,
      name: shop.name,
      marketplace: shop.marketplace,
      commissionRate: parseFloat(shop.commission_rate),
      isActive: shop.is_active
    }, 201);
  })
);

/**
 * PUT /shops/:id
 * Update shop
 */
router.put('/:id',
  validateUUID('id'),
  requirePermission('shop:manage'),
  validate('updateShop'),
  asyncHandler(async (req, res) => {
    const { name, commission_rate, api_credentials, is_active } = req.body;
    
    // Check ownership
    const existing = await query(
      'SELECT id FROM shops WHERE id = $1 AND user_id = $2',
      [req.params.id, req.userId]
    );
    
    if (!existing.rows[0]) {
      throw new NotFoundError('Shop');
    }
    
    // Build updates
    const updates = {};
    if (name) updates.name = name;
    if (commission_rate !== undefined) updates.commission_rate = commission_rate;
    if (api_credentials) updates.api_credentials = JSON.stringify(api_credentials);
    if (is_active !== undefined) updates.is_active = is_active;
    
    if (Object.keys(updates).length === 0) {
      return successResponse(res, { message: 'No updates provided' });
    }
    
    const shop = await update('shops', req.params.id, updates);
    
    // Invalidate cache
    await del(`${PREFIX.SHOP}${req.params.id}`);
    
    successResponse(res, {
      id: shop.id,
      name: shop.name,
      marketplace: shop.marketplace,
      commissionRate: parseFloat(shop.commission_rate),
      isActive: shop.is_active,
      updatedAt: shop.updated_at
    });
  })
);

/**
 * DELETE /shops/:id
 * Delete shop (and all related data)
 */
router.delete('/:id',
  validateUUID('id'),
  requirePermission('shop:manage'),
  asyncHandler(async (req, res) => {
    // Check ownership
    const existing = await query(
      'SELECT id FROM shops WHERE id = $1 AND user_id = $2',
      [req.params.id, req.userId]
    );
    
    if (!existing.rows[0]) {
      throw new NotFoundError('Shop');
    }
    
    // Delete shop (cascades to products, competitors, etc.)
    await remove('shops', req.params.id);
    
    // Invalidate cache
    await del(`${PREFIX.SHOP}${req.params.id}`);
    
    successResponse(res, { 
      message: 'Shop deleted successfully',
      id: req.params.id
    });
  })
);

/**
 * GET /shops/:id/stats
 * Get shop statistics
 */
router.get('/:id/stats',
  validateUUID('id'),
  asyncHandler(async (req, res) => {
    // Check access
    const shopCheck = await query(
      'SELECT id FROM shops WHERE id = $1 AND user_id = $2',
      [req.params.id, req.userId]
    );
    
    if (!shopCheck.rows[0]) {
      throw new NotFoundError('Shop');
    }
    
    // Get stats
    const statsResult = await query(
      `SELECT 
        COUNT(*) as total_products,
        COUNT(*) FILTER (WHERE is_active = true) as active_products,
        COUNT(*) FILTER (WHERE is_toxic = true) as toxic_products,
        COUNT(*) FILTER (WHERE is_paused = true) as paused_products,
        AVG(current_price) as avg_price,
        SUM(current_price - cost_price) FILTER (WHERE current_price > cost_price) as total_potential_profit
       FROM products
       WHERE shop_id = $1`,
      [req.params.id]
    );
    
    const repricingStats = await query(
      `SELECT 
        COUNT(*) as total_reprices,
        COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours') as reprices_24h,
        COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') as reprices_7d
       FROM reprice_events re
       JOIN products p ON re.product_id = p.id
       WHERE p.shop_id = $1`,
      [req.params.id]
    );
    
    const alertStats = await query(
      `SELECT 
        COUNT(*) FILTER (WHERE severity = 'critical' AND read = false) as critical_alerts,
        COUNT(*) FILTER (WHERE severity = 'warning' AND read = false) as warning_alerts,
        COUNT(*) FILTER (WHERE read = false) as unread_alerts
       FROM alerts
       WHERE shop_id = $1`,
      [req.params.id]
    );
    
    const stats = statsResult.rows[0];
    const repricing = repricingStats.rows[0];
    const alerts = alertStats.rows[0];
    
    successResponse(res, {
      products: {
        total: parseInt(stats.total_products) || 0,
        active: parseInt(stats.active_products) || 0,
        toxic: parseInt(stats.toxic_products) || 0,
        paused: parseInt(stats.paused_products) || 0,
        avgPrice: parseFloat(stats.avg_price) || 0
      },
      repricing: {
        total: parseInt(repricing.total_reprices) || 0,
        last24h: parseInt(repricing.reprices_24h) || 0,
        last7d: parseInt(repricing.reprices_7d) || 0
      },
      alerts: {
        critical: parseInt(alerts.critical_alerts) || 0,
        warning: parseInt(alerts.warning_alerts) || 0,
        unread: parseInt(alerts.unread_alerts) || 0
      }
    });
  })
);

module.exports = router;
