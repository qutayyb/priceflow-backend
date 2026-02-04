/**
 * Billing & Subscription Routes
 */
const express = require('express');
const router = express.Router();

const { db, config, stripe } = require('../config');
const { authenticate } = require('../middleware/auth');
const { asyncHandler, successResponse, NotFoundError, ForbiddenError } = require('../middleware/errorHandler');
const { generateId } = require('../utils');

router.use(authenticate);

/**
 * GET /billing/status
 */
router.get('/status', asyncHandler(async (req, res) => {
  const result = await db.query(
    'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
    [req.userId]
  );
  
  const sub = result.rows[0];
  
  if (!sub) {
    return successResponse(res, {
      hasSubscription: false,
      plan: 'free',
      status: 'none',
      limits: config.plans.free
    });
  }
  
  const usage = await db.query(
    `SELECT COUNT(DISTINCT p.id) as products, COUNT(DISTINCT s.id) as shops
     FROM shops s LEFT JOIN products p ON s.id = p.shop_id WHERE s.user_id = $1`,
    [req.userId]
  );
  
  const limits = config.plans[sub.plan] || config.plans.free;
  const u = usage.rows[0];
  
  successResponse(res, {
    hasSubscription: true,
    plan: sub.plan,
    status: sub.status,
    currentPeriodEnd: sub.current_period_end,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    usage: { products: parseInt(u.products) || 0, shops: parseInt(u.shops) || 0 },
    limits
  });
}));

/**
 * GET /billing/plans
 */
router.get('/plans', (req, res) => {
  successResponse(res, {
    plans: [
      { id: 'starter', name: 'Starter', price: 49, currency: 'EUR', interval: 'month',
        features: ['500 SKUs', '1 boutique', '5 stratégies', 'Support email'], limits: config.plans.starter },
      { id: 'pro', name: 'Pro', price: 149, currency: 'EUR', interval: 'month', popular: true,
        features: ['5000 SKUs', '5 boutiques', '12 modules IA', 'API & Webhooks', 'Support prioritaire'], limits: config.plans.pro },
      { id: 'enterprise', name: 'Enterprise', price: null, interval: 'custom',
        features: ['SKUs illimités', 'Boutiques illimitées', 'Account manager', 'SLA garanti'], limits: config.plans.enterprise }
    ]
  });
});

/**
 * POST /billing/checkout
 */
router.post('/checkout', asyncHandler(async (req, res) => {
  const { plan } = req.body;
  
  if (!plan || !['starter', 'pro'].includes(plan)) {
    throw new ForbiddenError('Plan invalide');
  }
  
  let stripeCustomerId;
  const existingSub = await db.query('SELECT stripe_customer_id FROM subscriptions WHERE user_id = $1', [req.userId]);
  
  if (existingSub.rows[0]?.stripe_customer_id) {
    stripeCustomerId = existingSub.rows[0].stripe_customer_id;
  } else {
    const customer = await stripe.createCustomer({ email: req.user.email, name: req.user.name, metadata: { userId: req.userId } });
    stripeCustomerId = customer.id;
    
    const subExists = await db.query('SELECT id FROM subscriptions WHERE user_id = $1', [req.userId]);
    if (subExists.rows[0]) {
      await db.update('subscriptions', subExists.rows[0].id, { stripe_customer_id: stripeCustomerId });
    } else {
      await db.insert('subscriptions', { id: generateId(), user_id: req.userId, stripe_customer_id: stripeCustomerId, plan: 'free', status: 'incomplete' });
    }
  }
  
  const session = await stripe.createCheckoutSession({
    customerId: stripeCustomerId,
    priceId: null,
    successUrl: `${config.frontendUrl}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${config.frontendUrl}/billing`,
    trialDays: 14,
    metadata: { userId: req.userId, plan }
  });
  
  successResponse(res, { checkoutUrl: session.url, sessionId: session.id });
}));

/**
 * POST /billing/portal
 */
router.post('/portal', asyncHandler(async (req, res) => {
  const result = await db.query('SELECT stripe_customer_id FROM subscriptions WHERE user_id = $1', [req.userId]);
  
  if (!result.rows[0]?.stripe_customer_id) {
    throw new NotFoundError('Aucun abonnement trouvé');
  }
  
  const session = await stripe.createPortalSession(result.rows[0].stripe_customer_id, `${config.frontendUrl}/billing`);
  successResponse(res, { portalUrl: session.url });
}));

/**
 * POST /billing/cancel
 */
router.post('/cancel', asyncHandler(async (req, res) => {
  const result = await db.query(
    "SELECT stripe_subscription_id FROM subscriptions WHERE user_id = $1 AND status = 'active'",
    [req.userId]
  );
  
  if (!result.rows[0]?.stripe_subscription_id) {
    throw new NotFoundError('Aucun abonnement actif');
  }
  
  await stripe.cancelSubscription(result.rows[0].stripe_subscription_id);
  await db.query('UPDATE subscriptions SET cancel_at_period_end = true WHERE user_id = $1', [req.userId]);
  
  successResponse(res, { message: 'Abonnement annulé à la fin de la période' });
}));

/**
 * POST /billing/reactivate
 */
router.post('/reactivate', asyncHandler(async (req, res) => {
  const result = await db.query(
    'SELECT stripe_subscription_id FROM subscriptions WHERE user_id = $1 AND cancel_at_period_end = true',
    [req.userId]
  );
  
  if (!result.rows[0]?.stripe_subscription_id) {
    throw new NotFoundError('Aucun abonnement à réactiver');
  }
  
  await stripe.reactivateSubscription(result.rows[0].stripe_subscription_id);
  await db.query('UPDATE subscriptions SET cancel_at_period_end = false WHERE user_id = $1', [req.userId]);
  
  successResponse(res, { message: 'Abonnement réactivé' });
}));

/**
 * GET /billing/invoices
 */
router.get('/invoices', asyncHandler(async (req, res) => {
  const result = await db.query('SELECT stripe_customer_id FROM subscriptions WHERE user_id = $1', [req.userId]);
  
  if (!result.rows[0]?.stripe_customer_id) {
    return successResponse(res, { invoices: [] });
  }
  
  const invoices = await stripe.getInvoices(result.rows[0].stripe_customer_id, 20);
  
  successResponse(res, {
    invoices: invoices.data.map(inv => ({
      id: inv.id, number: inv.number, amount: inv.amount_paid / 100, currency: inv.currency.toUpperCase(),
      status: inv.status, date: new Date(inv.created * 1000).toISOString(), pdfUrl: inv.invoice_pdf
    }))
  });
}));

module.exports = router;
