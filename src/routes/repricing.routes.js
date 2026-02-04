/**
 * Repricing Routes
 * ================
 * /api/v1/repricing
 */

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { generateId, asyncHandler, isValidUUID, calculateMargin, round, clamp } = require('../utils/helpers');

router.use(authenticate);

// Strategies
const STRATEGIES = {
  max_profit: { name: 'Maximum Profit', desc: 'Maximise les marges' },
  win_buybox: { name: 'Win Buy Box', desc: 'Gagnez la Buy Box' },
  competitive: { name: 'Competitive', desc: 'Prix du marché' },
  penetration: { name: 'Penetration', desc: 'Gagnez des parts' },
  premium: { name: 'Premium', desc: 'Positionnement haut' }
};

// Autopilot modes
const AUTOPILOT = {
  safe: { max: 0.05, name: 'Safe ±5%' },
  balanced: { max: 0.10, name: 'Balanced ±10%' },
  aggressive: { max: 0.15, name: 'Aggressive ±15%' }
};

const MAX_CHANGE_PERCENT = parseInt(process.env.MAX_PRICE_CHANGE_PERCENT) || 15;

/**
 * GET /repricing/strategies
 * List strategies
 */
router.get('/strategies', (req, res) => {
  res.json({
    strategies: Object.entries(STRATEGIES).map(([id, data]) => ({ id, ...data })),
    autopilotModes: Object.entries(AUTOPILOT).map(([id, data]) => ({ id, ...data }))
  });
});

/**
 * POST /repricing/calculate
 * Calculate optimal price (preview)
 */
router.post('/calculate', asyncHandler(async (req, res) => {
  const { product_id } = req.body;
  
  if (!product_id || !isValidUUID(product_id)) {
    return res.status(400).json({ error: 'product_id invalide' });
  }
  
  // Get product
  const product = await db.query(
    `SELECT p.*, s.commission_rate FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [product_id, req.userId]
  );
  
  if (!product.rows[0]) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  const p = product.rows[0];
  
  // Get competitors
  const competitors = await db.query(
    `SELECT * FROM competitors 
     WHERE product_id = $1 AND match_type = 'exact' AND (stock_status IS NULL OR stock_status != 'out_of_stock')
     ORDER BY (price + shipping) ASC`,
    [product_id]
  );
  
  const calc = calculateOptimalPrice(p, competitors.rows);
  
  res.json({
    productId: product_id,
    currentPrice: parseFloat(p.current_price),
    suggestedPrice: calc.suggestedPrice,
    priceChange: calc.priceChange,
    changePercent: calc.changePercent,
    reason: calc.reason,
    competitorAnalysis: {
      count: competitors.rows.length,
      lowest: calc.lowestCompetitor,
      average: calc.averagePrice,
      median: calc.medianPrice
    },
    margin: calculateMargin(calc.suggestedPrice, parseFloat(p.cost_price), parseFloat(p.commission_rate)),
    wouldBeBlocked: calc.blocked,
    blockReason: calc.blockReason
  });
}));

/**
 * POST /repricing/apply
 * Apply repricing
 */
router.post('/apply', asyncHandler(async (req, res) => {
  const { product_id, override_price, reason } = req.body;
  
  if (!product_id || !isValidUUID(product_id)) {
    return res.status(400).json({ error: 'product_id invalide' });
  }
  
  // Get product
  const product = await db.query(
    `SELECT p.*, s.commission_rate FROM products p
     JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [product_id, req.userId]
  );
  
  if (!product.rows[0]) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  const p = product.rows[0];
  
  if (!p.is_active || p.is_paused) {
    return res.status(400).json({ error: 'Produit inactif ou en pause' });
  }
  
  if (p.is_toxic) {
    return res.status(400).json({ error: 'Produit en quarantaine toxique' });
  }
  
  let newPrice, repriceReason, module = 'manual';
  
  if (override_price) {
    newPrice = override_price;
    repriceReason = reason || 'Prix manuel';
  } else {
    // Auto-calculate
    const competitors = await db.query(
      `SELECT * FROM competitors 
       WHERE product_id = $1 AND match_type = 'exact' AND (stock_status IS NULL OR stock_status != 'out_of_stock')`,
      [product_id]
    );
    
    const calc = calculateOptimalPrice(p, competitors.rows);
    
    if (calc.blocked) {
      await db.insert('reprice_events', {
        id: generateId(),
        product_id,
        old_price: p.current_price,
        new_price: calc.suggestedPrice,
        reason: calc.reason,
        module_triggered: 'repricing_engine',
        blocked_by_firewall: true,
        block_reason: calc.blockReason
      });
      
      return res.json({
        applied: false,
        blocked: true,
        reason: calc.blockReason,
        suggestedPrice: calc.suggestedPrice
      });
    }
    
    newPrice = calc.suggestedPrice;
    repriceReason = calc.reason;
    module = 'repricing_engine';
  }
  
  // Clamp
  newPrice = clamp(newPrice, parseFloat(p.min_price), parseFloat(p.max_price));
  newPrice = round(newPrice, 2);
  
  const oldPrice = parseFloat(p.current_price);
  
  // Apply
  await db.query('UPDATE products SET current_price = $1, updated_at = NOW() WHERE id = $2', [newPrice, product_id]);
  
  // Record history
  await db.insert('price_history', {
    id: generateId(),
    product_id,
    price: newPrice,
    source: module
  });
  
  // Record event
  await db.insert('reprice_events', {
    id: generateId(),
    product_id,
    old_price: oldPrice,
    new_price: newPrice,
    reason: repriceReason,
    module_triggered: module,
    blocked_by_firewall: false
  });
  
  const margin = calculateMargin(newPrice, parseFloat(p.cost_price), parseFloat(p.commission_rate));
  
  res.json({
    applied: true,
    productId: product_id,
    oldPrice,
    newPrice,
    change: round(newPrice - oldPrice, 2),
    changePercent: round(((newPrice - oldPrice) / oldPrice) * 100, 2),
    reason: repriceReason,
    margin
  });
}));

/**
 * POST /repricing/bulk
 * Bulk repricing
 */
router.post('/bulk', asyncHandler(async (req, res) => {
  const { shop_id, product_ids, dry_run = false } = req.body;
  
  let query = `
    SELECT p.*, s.commission_rate FROM products p
    JOIN shops s ON p.shop_id = s.id
    WHERE s.user_id = $1 AND p.is_active = true AND p.is_paused = false AND p.is_toxic = false
  `;
  const params = [req.userId];
  
  if (shop_id && isValidUUID(shop_id)) {
    query += ' AND p.shop_id = $2';
    params.push(shop_id);
  } else if (product_ids?.length) {
    query += ' AND p.id = ANY($2)';
    params.push(product_ids);
  }
  
  const products = await db.query(query, params);
  
  const results = { total: products.rows.length, processed: 0, applied: 0, blocked: 0, unchanged: 0 };
  
  for (const p of products.rows) {
    const competitors = await db.query(
      `SELECT * FROM competitors WHERE product_id = $1 AND match_type = 'exact'`,
      [p.id]
    );
    
    const calc = calculateOptimalPrice(p, competitors.rows);
    const oldPrice = parseFloat(p.current_price);
    
    results.processed++;
    
    if (calc.blocked) {
      results.blocked++;
      continue;
    }
    
    if (Math.abs(calc.suggestedPrice - oldPrice) < 0.01) {
      results.unchanged++;
      continue;
    }
    
    if (!dry_run) {
      await db.query('UPDATE products SET current_price = $1, updated_at = NOW() WHERE id = $2', [calc.suggestedPrice, p.id]);
      await db.insert('price_history', { id: generateId(), product_id: p.id, price: calc.suggestedPrice, source: 'bulk' });
      await db.insert('reprice_events', {
        id: generateId(),
        product_id: p.id,
        old_price: oldPrice,
        new_price: calc.suggestedPrice,
        reason: calc.reason,
        module_triggered: 'bulk',
        blocked_by_firewall: false
      });
    }
    
    results.applied++;
  }
  
  res.json({ dryRun: dry_run, ...results });
}));

/**
 * GET /repricing/history/:productId
 * Get reprice history
 */
router.get('/history/:productId', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.productId)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Verify access
  const product = await db.query(
    `SELECT p.id FROM products p JOIN shops s ON p.shop_id = s.id
     WHERE p.id = $1 AND s.user_id = $2`,
    [req.params.productId, req.userId]
  );
  
  if (!product.rows[0]) {
    return res.status(404).json({ error: 'Produit non trouvé' });
  }
  
  const history = await db.query(
    `SELECT * FROM reprice_events WHERE product_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [req.params.productId]
  );
  
  res.json(history.rows.map(e => ({
    id: e.id,
    oldPrice: parseFloat(e.old_price),
    newPrice: parseFloat(e.new_price),
    change: round(parseFloat(e.new_price) - parseFloat(e.old_price), 2),
    reason: e.reason,
    module: e.module_triggered,
    blocked: e.blocked_by_firewall,
    blockReason: e.block_reason,
    date: e.created_at
  })));
}));

// ============================================
// HELPER
// ============================================

function calculateOptimalPrice(product, competitors) {
  const currentPrice = parseFloat(product.current_price);
  const minPrice = parseFloat(product.min_price);
  const maxPrice = parseFloat(product.max_price);
  const costPrice = parseFloat(product.cost_price);
  const commissionRate = parseFloat(product.commission_rate);
  const autopilot = AUTOPILOT[product.autopilot_mode] || AUTOPILOT.balanced;
  
  let suggestedPrice = currentPrice;
  let reason = 'Pas de changement';
  let blocked = false;
  let blockReason = null;
  
  if (!competitors.length) {
    return {
      suggestedPrice: currentPrice,
      priceChange: 0,
      changePercent: 0,
      reason: 'Aucun concurrent',
      lowestCompetitor: null,
      averagePrice: currentPrice,
      medianPrice: currentPrice,
      blocked: false
    };
  }
  
  const prices = competitors.map(c => parseFloat(c.price) + parseFloat(c.shipping));
  const lowest = Math.min(...prices);
  const average = prices.reduce((a, b) => a + b, 0) / prices.length;
  const sorted = [...prices].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  
  switch (product.strategy) {
    case 'win_buybox':
      suggestedPrice = lowest - 0.01;
      reason = `Beat lowest (€${lowest.toFixed(2)})`;
      break;
    case 'max_profit':
      suggestedPrice = average * 1.02;
      reason = `2% above average`;
      break;
    case 'competitive':
      suggestedPrice = median;
      reason = `Match median`;
      break;
    case 'penetration':
      suggestedPrice = lowest * 0.95;
      reason = `5% below lowest`;
      break;
    case 'premium':
      suggestedPrice = average * 1.10;
      reason = `Premium: 10% above average`;
      break;
    default:
      suggestedPrice = median;
  }
  
  // Autopilot limit
  const maxChange = currentPrice * autopilot.max;
  if (Math.abs(suggestedPrice - currentPrice) > maxChange) {
    const direction = suggestedPrice > currentPrice ? 1 : -1;
    suggestedPrice = currentPrice + (direction * maxChange);
    reason += ` (limité par ${autopilot.name})`;
  }
  
  // Clamp
  suggestedPrice = clamp(suggestedPrice, minPrice, maxPrice);
  suggestedPrice = round(suggestedPrice, 2);
  
  const priceChange = suggestedPrice - currentPrice;
  const changePercent = (priceChange / currentPrice) * 100;
  
  // Firewall
  if (Math.abs(changePercent) > MAX_CHANGE_PERCENT) {
    blocked = true;
    blockReason = `Changement ${changePercent.toFixed(1)}% > limite ${MAX_CHANGE_PERCENT}%`;
  }
  
  const margin = calculateMargin(suggestedPrice, costPrice, commissionRate);
  if (margin.profit < 0) {
    blocked = true;
    blockReason = `Marge négative (€${margin.profit.toFixed(2)})`;
  }
  
  return {
    suggestedPrice,
    priceChange: round(priceChange, 2),
    changePercent: round(changePercent, 2),
    reason,
    lowestCompetitor: lowest,
    averagePrice: round(average, 2),
    medianPrice: round(median, 2),
    blocked,
    blockReason
  };
}

module.exports = router;
