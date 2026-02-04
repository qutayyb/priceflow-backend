/**
 * AI Insights Routes
 * Analytics, Price Stories, Benchmarks
 */

const express = require('express');
const router = express.Router();

const { query } = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { validateUUID } = require('../middleware/validate');
const { asyncHandler, successResponse, NotFoundError } = require('../middleware/errorHandler');
const { round, getWeekStart, getWeekNumber } = require('../utils/helpers');

router.use(authenticate);

/**
 * GET /insights/dashboard
 * Main dashboard metrics
 */
router.get('/dashboard',
  asyncHandler(async (req, res) => {
    const { shop_id } = req.query;
    
    let shopFilter = '';
    const params = [req.userId];
    
    if (shop_id) {
      shopFilter = 'AND s.id = $2';
      params.push(shop_id);
    }
    
    // Overall stats
    const statsResult = await query(
      `SELECT 
        COUNT(DISTINCT p.id) as total_products,
        COUNT(DISTINCT p.id) FILTER (WHERE p.is_active = true) as active_products,
        COUNT(DISTINCT p.id) FILTER (WHERE p.is_toxic = true) as toxic_products,
        COUNT(DISTINCT c.id) as total_competitors,
        AVG(p.current_price) as avg_price,
        AVG((p.current_price - p.cost_price) / NULLIF(p.cost_price, 0) * 100) as avg_margin
       FROM shops s
       LEFT JOIN products p ON s.id = p.shop_id
       LEFT JOIN competitors c ON p.id = c.product_id
       WHERE s.user_id = $1 ${shopFilter}`,
      params
    );
    
    // Repricing stats (last 24h, 7d, 30d)
    const repricingStats = await query(
      `SELECT 
        COUNT(*) FILTER (WHERE re.created_at > NOW() - INTERVAL '24 hours') as reprices_24h,
        COUNT(*) FILTER (WHERE re.created_at > NOW() - INTERVAL '7 days') as reprices_7d,
        COUNT(*) FILTER (WHERE re.created_at > NOW() - INTERVAL '30 days') as reprices_30d,
        COUNT(*) FILTER (WHERE re.blocked_by_firewall = true AND re.created_at > NOW() - INTERVAL '7 days') as blocked_7d,
        AVG(ABS(re.new_price - re.old_price)) FILTER (WHERE re.created_at > NOW() - INTERVAL '7 days') as avg_change_7d
       FROM shops s
       JOIN products p ON s.id = p.shop_id
       JOIN reprice_events re ON p.id = re.product_id
       WHERE s.user_id = $1 ${shopFilter}`,
      params
    );
    
    // Alert summary
    const alertStats = await query(
      `SELECT 
        COUNT(*) FILTER (WHERE a.read = false) as unread_alerts,
        COUNT(*) FILTER (WHERE a.severity = 'critical' AND a.read = false) as critical_alerts
       FROM shops s
       JOIN alerts a ON s.id = a.shop_id
       WHERE s.user_id = $1 ${shopFilter}`,
      params
    );
    
    const stats = statsResult.rows[0];
    const repricing = repricingStats.rows[0];
    const alerts = alertStats.rows[0];
    
    successResponse(res, {
      products: {
        total: parseInt(stats.total_products) || 0,
        active: parseInt(stats.active_products) || 0,
        toxic: parseInt(stats.toxic_products) || 0,
        avgPrice: round(parseFloat(stats.avg_price) || 0, 2),
        avgMargin: round(parseFloat(stats.avg_margin) || 0, 1)
      },
      competitors: {
        total: parseInt(stats.total_competitors) || 0
      },
      repricing: {
        last24h: parseInt(repricing.reprices_24h) || 0,
        last7d: parseInt(repricing.reprices_7d) || 0,
        last30d: parseInt(repricing.reprices_30d) || 0,
        blocked7d: parseInt(repricing.blocked_7d) || 0,
        avgChange7d: round(parseFloat(repricing.avg_change_7d) || 0, 2)
      },
      alerts: {
        unread: parseInt(alerts.unread_alerts) || 0,
        critical: parseInt(alerts.critical_alerts) || 0
      }
    });
  })
);

/**
 * GET /insights/price-trends
 * Price trend analysis
 */
router.get('/price-trends',
  asyncHandler(async (req, res) => {
    const { shop_id, days = 30 } = req.query;
    
    let shopFilter = '';
    const params = [req.userId, parseInt(days)];
    
    if (shop_id) {
      shopFilter = 'AND s.id = $3';
      params.push(shop_id);
    }
    
    // Daily average prices
    const trendsResult = await query(
      `SELECT 
        DATE(ph.created_at) as date,
        AVG(ph.price) as avg_price,
        MIN(ph.price) as min_price,
        MAX(ph.price) as max_price,
        COUNT(DISTINCT ph.product_id) as products_changed
       FROM shops s
       JOIN products p ON s.id = p.shop_id
       JOIN price_history ph ON p.id = ph.product_id
       WHERE s.user_id = $1 
         AND ph.created_at > NOW() - ($2 || ' days')::interval
         ${shopFilter}
       GROUP BY DATE(ph.created_at)
       ORDER BY date ASC`,
      params
    );
    
    successResponse(res, {
      period: `${days} days`,
      dataPoints: trendsResult.rows.map(row => ({
        date: row.date,
        avgPrice: round(parseFloat(row.avg_price), 2),
        minPrice: round(parseFloat(row.min_price), 2),
        maxPrice: round(parseFloat(row.max_price), 2),
        productsChanged: parseInt(row.products_changed)
      }))
    });
  })
);

/**
 * GET /insights/competitor-analysis
 * Competitor position analysis
 */
router.get('/competitor-analysis',
  asyncHandler(async (req, res) => {
    const { shop_id } = req.query;
    
    let shopFilter = '';
    const params = [req.userId];
    
    if (shop_id) {
      shopFilter = 'AND s.id = $2';
      params.push(shop_id);
    }
    
    // Position distribution
    const positionResult = await query(
      `WITH ranked_competitors AS (
        SELECT 
          p.id as product_id,
          p.current_price,
          RANK() OVER (PARTITION BY p.id ORDER BY (c.price + c.shipping) ASC) as position
        FROM shops s
        JOIN products p ON s.id = p.shop_id
        JOIN competitors c ON p.id = c.product_id AND c.match_type = 'exact'
        WHERE s.user_id = $1 ${shopFilter}
      )
      SELECT 
        CASE 
          WHEN position = 1 THEN 'Position 1 (Buy Box)'
          WHEN position <= 3 THEN 'Position 2-3'
          WHEN position <= 5 THEN 'Position 4-5'
          ELSE 'Position 6+'
        END as position_group,
        COUNT(*) as product_count
      FROM ranked_competitors
      GROUP BY position_group
      ORDER BY 
        CASE position_group
          WHEN 'Position 1 (Buy Box)' THEN 1
          WHEN 'Position 2-3' THEN 2
          WHEN 'Position 4-5' THEN 3
          ELSE 4
        END`,
      params
    );
    
    // Most aggressive competitors
    const aggressiveResult = await query(
      `SELECT 
        c.seller_name,
        COUNT(*) as products_competing,
        AVG((p.current_price - (c.price + c.shipping)) / NULLIF(p.current_price, 0) * 100) as avg_price_diff
       FROM shops s
       JOIN products p ON s.id = p.shop_id
       JOIN competitors c ON p.id = c.product_id AND c.match_type = 'exact'
       WHERE s.user_id = $1 ${shopFilter}
       GROUP BY c.seller_name
       HAVING COUNT(*) >= 3
       ORDER BY avg_price_diff ASC
       LIMIT 10`,
      params
    );
    
    successResponse(res, {
      positionDistribution: positionResult.rows.map(row => ({
        position: row.position_group,
        count: parseInt(row.product_count)
      })),
      topCompetitors: aggressiveResult.rows.map(row => ({
        sellerName: row.seller_name,
        productsCompeting: parseInt(row.products_competing),
        avgPriceDiff: round(parseFloat(row.avg_price_diff), 1)
      }))
    });
  })
);

/**
 * GET /insights/stories
 * Get weekly Price Stories
 */
router.get('/stories',
  asyncHandler(async (req, res) => {
    const { shop_id, limit = 10 } = req.query;
    
    let shopFilter = '';
    const params = [req.userId, parseInt(limit)];
    
    if (shop_id) {
      shopFilter = 'AND s.id = $3';
      params.push(shop_id);
    }
    
    const storiesResult = await query(
      `SELECT ps.*, s.name as shop_name
       FROM price_stories ps
       JOIN shops s ON ps.shop_id = s.id
       WHERE s.user_id = $1 ${shopFilter}
       ORDER BY ps.created_at DESC
       LIMIT $2`,
      params
    );
    
    successResponse(res, storiesResult.rows.map(story => ({
      id: story.id,
      shopId: story.shop_id,
      shopName: story.shop_name,
      type: story.type,
      title: story.title,
      content: story.content,
      data: story.data,
      weekStart: story.week_start,
      createdAt: story.created_at
    })));
  })
);

/**
 * GET /insights/benchmarks
 * Category benchmarks (anonymized)
 */
router.get('/benchmarks',
  asyncHandler(async (req, res) => {
    const { category } = req.query;
    
    // Get anonymized category stats
    // NEVER expose specific competitor prices (anti-collusion)
    let categoryFilter = '';
    const params = [];
    
    if (category) {
      categoryFilter = 'WHERE p.category = $1';
      params.push(category);
    }
    
    const benchmarkResult = await query(
      `SELECT 
        p.category,
        COUNT(DISTINCT p.id) as product_count,
        STDDEV(p.current_price) / NULLIF(AVG(p.current_price), 0) * 100 as price_dispersion,
        AVG(
          (SELECT STDDEV(ph.price) / NULLIF(AVG(ph.price), 0) * 100
           FROM price_history ph 
           WHERE ph.product_id = p.id AND ph.created_at > NOW() - INTERVAL '30 days')
        ) as avg_volatility
       FROM products p
       ${categoryFilter}
       GROUP BY p.category
       HAVING COUNT(*) >= 10
       ORDER BY product_count DESC
       LIMIT 20`,
      params
    );
    
    successResponse(res, {
      note: 'Benchmarks are anonymized aggregates. Specific prices are never shared.',
      categories: benchmarkResult.rows.map(row => ({
        category: row.category || 'Uncategorized',
        productCount: parseInt(row.product_count),
        priceDispersion: round(parseFloat(row.price_dispersion) || 0, 1),
        avgVolatility: round(parseFloat(row.avg_volatility) || 0, 1)
      }))
    });
  })
);

/**
 * GET /insights/profit-opportunities
 * Find products with profit optimization potential
 */
router.get('/profit-opportunities',
  asyncHandler(async (req, res) => {
    const { shop_id } = req.query;
    
    let shopFilter = '';
    const params = [req.userId];
    
    if (shop_id) {
      shopFilter = 'AND s.id = $2';
      params.push(shop_id);
    }
    
    // Find products priced significantly below competitors
    const opportunitiesResult = await query(
      `SELECT 
        p.id,
        p.title,
        p.ean,
        p.current_price,
        p.cost_price,
        p.min_price,
        p.max_price,
        MIN(c.price + c.shipping) as lowest_competitor,
        AVG(c.price + c.shipping) as avg_competitor,
        ((AVG(c.price + c.shipping) - p.current_price) / NULLIF(p.current_price, 0) * 100) as price_gap_percent
       FROM shops s
       JOIN products p ON s.id = p.shop_id
       JOIN competitors c ON p.id = c.product_id AND c.match_type = 'exact'
       WHERE s.user_id = $1 ${shopFilter}
         AND p.is_active = true
         AND p.is_toxic = false
       GROUP BY p.id
       HAVING p.current_price < AVG(c.price + c.shipping) * 0.9
       ORDER BY price_gap_percent DESC
       LIMIT 20`,
      params
    );
    
    successResponse(res, opportunitiesResult.rows.map(row => ({
      productId: row.id,
      title: row.title,
      ean: row.ean,
      currentPrice: round(parseFloat(row.current_price), 2),
      lowestCompetitor: round(parseFloat(row.lowest_competitor), 2),
      avgCompetitor: round(parseFloat(row.avg_competitor), 2),
      potentialIncrease: round(parseFloat(row.avg_competitor) - parseFloat(row.current_price), 2),
      gapPercent: round(parseFloat(row.price_gap_percent), 1)
    })));
  })
);

module.exports = router;
