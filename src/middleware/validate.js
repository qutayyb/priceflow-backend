/**
 * Validation Middleware
 */
const Joi = require('joi');

function validate(schema, property = 'body') {
  return (req, res, next) => {
    const { error, value } = schema.validate(req[property], { abortEarly: false, stripUnknown: true });
    if (error) {
      const messages = error.details.map(d => d.message).join(', ');
      return res.status(400).json({ error: messages, code: 'VALIDATION_ERROR' });
    }
    req[property] = value;
    next();
  };
}

function validateUUID(paramName) {
  return (req, res, next) => {
    const uuid = req.params[paramName];
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(uuid)) {
      return res.status(400).json({ error: 'ID invalide', code: 'INVALID_UUID' });
    }
    next();
  };
}

function validatePagination() {
  return (req, res, next) => {
    req.query.page = Math.max(1, parseInt(req.query.page) || 1);
    req.query.limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    next();
  };
}

const schemas = {
  register: Joi.object({
    email: Joi.string().email().required(),
    password: Joi.string().min(8).max(128).required(),
    name: Joi.string().min(2).max(100).required(),
    company: Joi.string().max(100).optional()
  }),
  login: Joi.object({
    email: Joi.string().email().required(),
    password: Joi.string().required()
  }),
  forgotPassword: Joi.object({
    email: Joi.string().email().required()
  }),
  resetPassword: Joi.object({
    token: Joi.string().required(),
    password: Joi.string().min(8).max(128).required()
  }),
  createShop: Joi.object({
    name: Joi.string().min(2).max(100).required(),
    marketplace: Joi.string().valid('amazon', 'cdiscount', 'fnac', 'rakuten').required(),
    marketplace_shop_id: Joi.string().max(100).optional(),
    commission_rate: Joi.number().min(0).max(100).default(15)
  }),
  updateShop: Joi.object({
    name: Joi.string().min(2).max(100).optional(),
    commission_rate: Joi.number().min(0).max(100).optional(),
    is_active: Joi.boolean().optional()
  }),
  createProduct: Joi.object({
    shop_id: Joi.string().uuid().required(),
    ean: Joi.string().pattern(/^\d{8}$|^\d{13}$/).required(),
    sku: Joi.string().max(50).required(),
    asin: Joi.string().pattern(/^[A-Z0-9]{10}$/).optional(),
    title: Joi.string().max(500).required(),
    cost_price: Joi.number().positive().required(),
    min_price: Joi.number().positive().required(),
    max_price: Joi.number().positive().required(),
    current_price: Joi.number().positive().optional(),
    strategy: Joi.string().valid('max_profit', 'win_buybox', 'competitive', 'penetration', 'premium').default('competitive'),
    autopilot_mode: Joi.string().valid('safe', 'balanced', 'aggressive').default('balanced'),
    category: Joi.string().max(100).optional(),
    brand: Joi.string().max(100).optional()
  }),
  updateProduct: Joi.object({
    title: Joi.string().max(500).optional(),
    cost_price: Joi.number().positive().optional(),
    min_price: Joi.number().positive().optional(),
    max_price: Joi.number().positive().optional(),
    current_price: Joi.number().positive().optional(),
    strategy: Joi.string().valid('max_profit', 'win_buybox', 'competitive', 'penetration', 'premium').optional(),
    autopilot_mode: Joi.string().valid('safe', 'balanced', 'aggressive').optional(),
    is_active: Joi.boolean().optional(),
    is_paused: Joi.boolean().optional()
  }),
  createCompetitor: Joi.object({
    product_id: Joi.string().uuid().required(),
    seller_name: Joi.string().max(200).required(),
    price: Joi.number().positive().required(),
    shipping: Joi.number().min(0).default(0),
    url: Joi.string().uri().optional(),
    match_type: Joi.string().valid('exact', 'likely', 'rejected').default('exact')
  }),
  repricingConfig: Joi.object({
    product_id: Joi.string().uuid().required()
  }),
  manualReprice: Joi.object({
    product_id: Joi.string().uuid().required(),
    override_price: Joi.number().positive().optional(),
    reason: Joi.string().max(500).optional()
  }),
  bulkReprice: Joi.object({
    shop_id: Joi.string().uuid().optional(),
    product_ids: Joi.array().items(Joi.string().uuid()).optional(),
    dry_run: Joi.boolean().default(false)
  }),
  checkout: Joi.object({
    plan: Joi.string().valid('starter', 'pro').required(),
    interval: Joi.string().valid('monthly', 'yearly').default('monthly')
  })
};

module.exports = { validate, validateUUID, validatePagination, schemas };
