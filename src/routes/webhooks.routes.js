/**
 * Webhook Routes
 * ==============
 * /api/v1/webhooks
 */

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const stripe = require('../config/stripe');
const { generateId } = require('../utils/helpers');

/**
 * POST /webhooks/stripe
 * Handle Stripe webhooks
 */
router.post('/stripe',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const signature = req.headers['stripe-signature'];
    
    let event;
    try {
      event = stripe.verifyWebhook(req.body, signature);
    } catch (err) {
      console.error('Webhook signature verification failed:', err.message);
      return res.status(400).json({ error: 'Invalid signature' });
    }
    
    console.log('Stripe webhook:', event.type);
    
    try {
      switch (event.type) {
        case 'checkout.session.completed':
          await handleCheckoutComplete(event.data.object);
          break;
          
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
          await handleSubscriptionUpdate(event.data.object);
          break;
          
        case 'customer.subscription.deleted':
          await handleSubscriptionDeleted(event.data.object);
          break;
          
        case 'invoice.paid':
          await handleInvoicePaid(event.data.object);
          break;
          
        case 'invoice.payment_failed':
          await handlePaymentFailed(event.data.object);
          break;
          
        default:
          console.log('Unhandled event:', event.type);
      }
    } catch (error) {
      console.error('Webhook handler error:', error);
    }
    
    res.json({ received: true });
  }
);

// ============================================
// HANDLERS
// ============================================

async function handleCheckoutComplete(session) {
  const userId = session.metadata?.userId;
  const plan = session.metadata?.plan || 'starter';
  
  if (!userId) {
    console.warn('Checkout without userId');
    return;
  }
  
  const existing = await db.query('SELECT id FROM subscriptions WHERE user_id = $1', [userId]);
  
  if (existing.rows[0]) {
    await db.query(
      `UPDATE subscriptions 
       SET stripe_customer_id = $1, stripe_subscription_id = $2, plan = $3, status = 'active', updated_at = NOW()
       WHERE user_id = $4`,
      [session.customer, session.subscription, plan, userId]
    );
  } else {
    await db.insert('subscriptions', {
      id: generateId(),
      user_id: userId,
      stripe_customer_id: session.customer,
      stripe_subscription_id: session.subscription,
      plan,
      status: 'active'
    });
  }
  
  console.log(`Checkout complete: user ${userId}, plan ${plan}`);
}

async function handleSubscriptionUpdate(subscription) {
  // Extract plan from product name or price
  let plan = 'starter';
  const productName = subscription.items?.data?.[0]?.price?.product?.name || '';
  if (productName.toLowerCase().includes('pro')) plan = 'pro';
  if (productName.toLowerCase().includes('enterprise')) plan = 'enterprise';
  
  await db.query(
    `UPDATE subscriptions 
     SET plan = $1, status = $2, current_period_end = $3, cancel_at_period_end = $4, updated_at = NOW()
     WHERE stripe_subscription_id = $5`,
    [
      plan,
      subscription.status,
      new Date(subscription.current_period_end * 1000),
      subscription.cancel_at_period_end,
      subscription.id
    ]
  );
  
  console.log(`Subscription updated: ${subscription.id}, status ${subscription.status}`);
}

async function handleSubscriptionDeleted(subscription) {
  await db.query(
    `UPDATE subscriptions SET status = 'canceled', updated_at = NOW() WHERE stripe_subscription_id = $1`,
    [subscription.id]
  );
  
  console.log(`Subscription deleted: ${subscription.id}`);
}

async function handleInvoicePaid(invoice) {
  if (invoice.subscription) {
    await db.query(
      `UPDATE subscriptions SET status = 'active', updated_at = NOW() 
       WHERE stripe_subscription_id = $1 AND status = 'past_due'`,
      [invoice.subscription]
    );
  }
  console.log(`Invoice paid: ${invoice.id}`);
}

async function handlePaymentFailed(invoice) {
  if (invoice.subscription) {
    await db.query(
      `UPDATE subscriptions SET status = 'past_due', updated_at = NOW() WHERE stripe_subscription_id = $1`,
      [invoice.subscription]
    );
    
    // Create alert
    const sub = await db.query(
      `SELECT s.user_id, sh.id as shop_id FROM subscriptions s
       LEFT JOIN shops sh ON s.user_id = sh.user_id
       WHERE s.stripe_subscription_id = $1 LIMIT 1`,
      [invoice.subscription]
    );
    
    if (sub.rows[0]?.shop_id) {
      await db.insert('alerts', {
        id: generateId(),
        shop_id: sub.rows[0].shop_id,
        type: 'system',
        severity: 'critical',
        message: 'Paiement échoué. Mettez à jour votre moyen de paiement.'
      });
    }
  }
  console.log(`Payment failed: ${invoice.id}`);
}

module.exports = router;
