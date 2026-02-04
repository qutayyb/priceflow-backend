/**
 * Alert Routes
 * ============
 * /api/v1/alerts
 */

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { asyncHandler, isValidUUID } = require('../utils/helpers');

router.use(authenticate);

/**
 * GET /alerts
 * List alerts
 */
router.get('/', asyncHandler(async (req, res) => {
  const { shop_id, type, severity, read, page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  
  let where = 'WHERE s.user_id = $1';
  const params = [req.userId];
  let i = 2;
  
  if (shop_id) { where += ` AND a.shop_id = $${i++}`; params.push(shop_id); }
  if (type) { where += ` AND a.type = $${i++}`; params.push(type); }
  if (severity) { where += ` AND a.severity = $${i++}`; params.push(severity); }
  if (read !== undefined) { where += ` AND a.read = $${i++}`; params.push(read === 'true'); }
  
  const count = await db.query(
    `SELECT COUNT(*) FROM alerts a JOIN shops s ON a.shop_id = s.id ${where}`,
    params
  );
  
  params.push(parseInt(limit), offset);
  const result = await db.query(
    `SELECT a.*, s.name as shop_name FROM alerts a
     JOIN shops s ON a.shop_id = s.id ${where}
     ORDER BY a.created_at DESC LIMIT $${i++} OFFSET $${i}`,
    params
  );
  
  const icons = {
    price_war: '⚔️', competitor_exit: '👋', margin_alert: '📉',
    toxic_sku: '☠️', opportunity: '💰', bot_detected: '🤖', system: '⚙️'
  };
  
  res.json({
    data: result.rows.map(a => ({
      id: a.id,
      shopId: a.shop_id,
      shopName: a.shop_name,
      type: a.type,
      severity: a.severity,
      icon: icons[a.type] || '📢',
      message: a.message,
      data: a.data,
      read: a.read,
      createdAt: a.created_at
    })),
    pagination: {
      page: parseInt(page),
      limit: parseInt(limit),
      total: parseInt(count.rows[0].count)
    }
  });
}));

/**
 * GET /alerts/unread-count
 */
router.get('/unread-count', asyncHandler(async (req, res) => {
  const result = await db.query(
    `SELECT 
      COUNT(*) FILTER (WHERE severity = 'critical') as critical,
      COUNT(*) FILTER (WHERE severity = 'warning') as warning,
      COUNT(*) as total
     FROM alerts a JOIN shops s ON a.shop_id = s.id
     WHERE s.user_id = $1 AND a.read = false`,
    [req.userId]
  );
  
  const r = result.rows[0];
  res.json({
    total: parseInt(r.total) || 0,
    critical: parseInt(r.critical) || 0,
    warning: parseInt(r.warning) || 0
  });
}));

/**
 * PUT /alerts/:id/read
 */
router.put('/:id/read', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  const result = await db.query(
    `UPDATE alerts a SET read = true FROM shops s
     WHERE a.shop_id = s.id AND a.id = $1 AND s.user_id = $2 RETURNING a.id`,
    [req.params.id, req.userId]
  );
  
  if (!result.rows[0]) {
    return res.status(404).json({ error: 'Alerte non trouvée' });
  }
  
  res.json({ message: 'Alerte marquée comme lue' });
}));

/**
 * PUT /alerts/read-all
 */
router.put('/read-all', asyncHandler(async (req, res) => {
  const result = await db.query(
    `UPDATE alerts a SET read = true FROM shops s
     WHERE a.shop_id = s.id AND s.user_id = $1 AND a.read = false`,
    [req.userId]
  );
  
  res.json({ message: 'Toutes les alertes marquées comme lues', count: result.rowCount });
}));

/**
 * DELETE /alerts/:id
 */
router.delete('/:id', asyncHandler(async (req, res) => {
  if (!isValidUUID(req.params.id)) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  const result = await db.query(
    `DELETE FROM alerts a USING shops s
     WHERE a.shop_id = s.id AND a.id = $1 AND s.user_id = $2 RETURNING a.id`,
    [req.params.id, req.userId]
  );
  
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Alerte non trouvée' });
  }
  
  res.json({ message: 'Alerte supprimée' });
}));

module.exports = router;
