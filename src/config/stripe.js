/**
 * Stripe Payment Configuration
 */
const { config } = require('./env');

let stripe = null;

function getStripe() {
  if (!stripe && config.stripe.secretKey) {
    const Stripe = require('stripe');
    stripe = new Stripe(config.stripe.secretKey, { apiVersion: '2024-06-20' });
  }
  return stripe;
}

const PRICE_IDS = {
  starter_monthly: process.env.STRIPE_PRICE_STARTER_MONTHLY || null,
  pro_monthly: process.env.STRIPE_PRICE_PRO_MONTHLY || null
};

async function createCustomer({ email, name, metadata = {} }) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  return s.customers.create({ email, name, metadata });
}

async function createCheckoutSession({ customerId, priceId, successUrl, cancelUrl, trialDays = 14, metadata = {} }) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  
  const params = {
    customer: customerId,
    mode: 'subscription',
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata,
    allow_promotion_codes: true
  };
  
  if (priceId) {
    params.line_items = [{ price: priceId, quantity: 1 }];
    if (trialDays > 0) params.subscription_data = { trial_period_days: trialDays };
  } else {
    const plan = metadata.plan || 'starter';
    const amount = plan === 'pro' ? 14900 : 4900;
    params.line_items = [{
      price_data: {
        currency: 'eur',
        product_data: { name: `PriceFlow ${plan.charAt(0).toUpperCase() + plan.slice(1)}` },
        unit_amount: amount,
        recurring: { interval: 'month' }
      },
      quantity: 1
    }];
    if (trialDays > 0) params.subscription_data = { trial_period_days: trialDays };
  }
  
  return s.checkout.sessions.create(params);
}

async function createPortalSession(customerId, returnUrl) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  return s.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
}

async function getSubscription(subscriptionId) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  return s.subscriptions.retrieve(subscriptionId);
}

async function cancelSubscription(subscriptionId) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  return s.subscriptions.update(subscriptionId, { cancel_at_period_end: true });
}

async function reactivateSubscription(subscriptionId) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  return s.subscriptions.update(subscriptionId, { cancel_at_period_end: false });
}

async function getInvoices(customerId, limit = 10) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  return s.invoices.list({ customer: customerId, limit });
}

function verifyWebhook(payload, signature) {
  const s = getStripe();
  if (!s) throw new Error('Stripe not configured');
  return s.webhooks.constructEvent(payload, signature, config.stripe.webhookSecret);
}

async function testConnection() {
  const s = getStripe();
  if (!s) { console.warn('⚠️ Stripe not configured'); return false; }
  try { await s.customers.list({ limit: 1 }); console.log('✅ Stripe connected'); return true; }
  catch (e) { console.error('❌ Stripe connection failed:', e.message); return false; }
}

module.exports = {
  getStripe, PRICE_IDS, createCustomer, createCheckoutSession, createPortalSession,
  getSubscription, cancelSubscription, reactivateSubscription, getInvoices, verifyWebhook, testConnection
};
