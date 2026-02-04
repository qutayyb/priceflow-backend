/**
 * Routes Index
 * Central router configuration
 */

const express = require('express');
const router = express.Router();

// Import all route modules
const healthRoutes = require('./health.routes');
const authRoutes = require('./auth.routes');
const shopRoutes = require('./shops.routes');
const productRoutes = require('./products.routes');
const competitorRoutes = require('./competitors.routes');
const repricingRoutes = require('./repricing.routes');
const billingRoutes = require('./billing.routes');
const alertRoutes = require('./alerts.routes');
const leadRoutes = require('./leads.routes');
const webhookRoutes = require('./webhooks.routes');

// Mount routes
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/shops', shopRoutes);
router.use('/products', productRoutes);
router.use('/competitors', competitorRoutes);
router.use('/repricing', repricingRoutes);
router.use('/billing', billingRoutes);
router.use('/alerts', alertRoutes);
router.use('/leads', leadRoutes);
router.use('/webhooks', webhookRoutes);

module.exports = router;
