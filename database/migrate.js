/**
 * Database Migration Script
 * Creates all tables for PriceFlow
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const schema = `
-- ============================================
-- PRICEFLOW DATABASE SCHEMA v2.0
-- ============================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- USERS & AUTH
-- ============================================

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  name VARCHAR(100) NOT NULL,
  company VARCHAR(100),
  role VARCHAR(20) DEFAULT 'admin' CHECK (role IN ('admin', 'manager', 'viewer')),
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  last_login TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_resets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- SUBSCRIPTIONS
-- ============================================

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stripe_customer_id VARCHAR(100),
  stripe_subscription_id VARCHAR(100),
  plan VARCHAR(20) DEFAULT 'free' CHECK (plan IN ('free', 'starter', 'pro', 'enterprise')),
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'incomplete')),
  current_period_end TIMESTAMP WITH TIME ZONE,
  cancel_at_period_end BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- SHOPS
-- ============================================

CREATE TABLE IF NOT EXISTS shops (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  marketplace VARCHAR(20) NOT NULL CHECK (marketplace IN ('amazon', 'cdiscount', 'fnac', 'rakuten')),
  marketplace_shop_id VARCHAR(100),
  commission_rate DECIMAL(5,2) DEFAULT 15.00,
  is_active BOOLEAN DEFAULT TRUE,
  api_credentials JSONB,
  settings JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- PRODUCTS
-- ============================================

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ean VARCHAR(13) NOT NULL,
  sku VARCHAR(50) NOT NULL,
  asin VARCHAR(10),
  title VARCHAR(500) NOT NULL,
  category VARCHAR(100),
  brand VARCHAR(100),
  image_url VARCHAR(500),
  
  -- Pricing
  cost_price DECIMAL(10,2) NOT NULL,
  min_price DECIMAL(10,2) NOT NULL,
  max_price DECIMAL(10,2) NOT NULL,
  current_price DECIMAL(10,2) NOT NULL,
  
  -- Strategy
  strategy VARCHAR(20) DEFAULT 'competitive' CHECK (strategy IN ('max_profit', 'win_buybox', 'competitive', 'penetration', 'premium')),
  autopilot_mode VARCHAR(20) DEFAULT 'balanced' CHECK (autopilot_mode IN ('safe', 'balanced', 'aggressive')),
  
  -- Status
  is_active BOOLEAN DEFAULT TRUE,
  is_paused BOOLEAN DEFAULT FALSE,
  is_toxic BOOLEAN DEFAULT FALSE,
  toxic_reason VARCHAR(200),
  toxic_score INTEGER DEFAULT 0,
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  UNIQUE(shop_id, sku)
);

-- ============================================
-- COMPETITORS
-- ============================================

CREATE TABLE IF NOT EXISTS competitors (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  seller_name VARCHAR(200) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  shipping DECIMAL(10,2) DEFAULT 0,
  rating DECIMAL(3,2),
  review_count INTEGER,
  stock_status VARCHAR(20) DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock', 'low_stock', 'out_of_stock')),
  delivery_days INTEGER,
  url VARCHAR(500),
  match_type VARCHAR(20) DEFAULT 'exact' CHECK (match_type IN ('exact', 'likely', 'rejected')),
  last_seen TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- PRICE HISTORY
-- ============================================

CREATE TABLE IF NOT EXISTS price_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price DECIMAL(10,2) NOT NULL,
  source VARCHAR(50) DEFAULT 'system',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- REPRICE EVENTS
-- ============================================

CREATE TABLE IF NOT EXISTS reprice_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  old_price DECIMAL(10,2) NOT NULL,
  new_price DECIMAL(10,2) NOT NULL,
  reason VARCHAR(500),
  module_triggered VARCHAR(50),
  blocked_by_firewall BOOLEAN DEFAULT FALSE,
  block_reason VARCHAR(200),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- ALERTS
-- ============================================

CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  type VARCHAR(50) NOT NULL,
  severity VARCHAR(20) DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  message TEXT NOT NULL,
  data JSONB,
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- LEADS (for landing page)
-- ============================================

CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) UNIQUE NOT NULL,
  source VARCHAR(50) DEFAULT 'landing',
  ip_address VARCHAR(50),
  user_agent TEXT,
  converted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- PRICE STORIES (AI summaries)
-- ============================================

CREATE TABLE IF NOT EXISTS price_stories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  week_end DATE NOT NULL,
  summary TEXT NOT NULL,
  metrics JSONB,
  highlights JSONB,
  recommendations JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- INDEXES
-- ============================================

-- Users
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- Subscriptions
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe ON subscriptions(stripe_customer_id);

-- Shops
CREATE INDEX IF NOT EXISTS idx_shops_user ON shops(user_id);
CREATE INDEX IF NOT EXISTS idx_shops_marketplace ON shops(marketplace);

-- Products
CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);
CREATE INDEX IF NOT EXISTS idx_products_ean ON products(ean);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(shop_id, sku);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(shop_id, is_active);
CREATE INDEX IF NOT EXISTS idx_products_strategy ON products(strategy);

-- Competitors
CREATE INDEX IF NOT EXISTS idx_competitors_product ON competitors(product_id);
CREATE INDEX IF NOT EXISTS idx_competitors_match ON competitors(product_id, match_type);

-- Price history
CREATE INDEX IF NOT EXISTS idx_price_history_product ON price_history(product_id);
CREATE INDEX IF NOT EXISTS idx_price_history_date ON price_history(product_id, created_at DESC);

-- Reprice events
CREATE INDEX IF NOT EXISTS idx_reprice_events_product ON reprice_events(product_id);
CREATE INDEX IF NOT EXISTS idx_reprice_events_date ON reprice_events(created_at DESC);

-- Alerts
CREATE INDEX IF NOT EXISTS idx_alerts_shop ON alerts(shop_id);
CREATE INDEX IF NOT EXISTS idx_alerts_unread ON alerts(shop_id, read) WHERE read = FALSE;

-- Leads
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(email);
CREATE INDEX IF NOT EXISTS idx_leads_created ON leads(created_at DESC);

-- ============================================
-- USEFUL VIEWS
-- ============================================

CREATE OR REPLACE VIEW v_products_with_margin AS
SELECT 
  p.*,
  s.name as shop_name,
  s.commission_rate,
  s.marketplace,
  ROUND((p.current_price - (p.current_price * s.commission_rate / 100) - p.cost_price)::numeric, 2) as profit,
  ROUND(((p.current_price - (p.current_price * s.commission_rate / 100) - p.cost_price) / p.cost_price * 100)::numeric, 2) as margin_percent
FROM products p
JOIN shops s ON p.shop_id = s.id;

CREATE OR REPLACE VIEW v_products_competition AS
SELECT 
  p.id,
  p.title,
  p.current_price,
  COUNT(c.id) as competitor_count,
  MIN(c.price + c.shipping) as lowest_competitor,
  AVG(c.price + c.shipping) as avg_competitor,
  CASE 
    WHEN p.current_price <= MIN(c.price + c.shipping) THEN 'winning'
    WHEN p.current_price <= AVG(c.price + c.shipping) THEN 'competitive'
    ELSE 'losing'
  END as position_status
FROM products p
LEFT JOIN competitors c ON p.id = c.product_id AND c.match_type = 'exact'
GROUP BY p.id, p.title, p.current_price;

-- ============================================
-- DONE
-- ============================================
`;

async function migrate() {
  console.log('🔄 Starting database migration...');
  
  try {
    await pool.query(schema);
    console.log('✅ Database migration completed successfully!');
    console.log('');
    console.log('Tables created:');
    console.log('  - users');
    console.log('  - password_resets');
    console.log('  - subscriptions');
    console.log('  - shops');
    console.log('  - products');
    console.log('  - competitors');
    console.log('  - price_history');
    console.log('  - reprice_events');
    console.log('  - alerts');
    console.log('  - leads');
    console.log('  - price_stories');
    console.log('');
    console.log('Views created:');
    console.log('  - v_products_with_margin');
    console.log('  - v_products_competition');
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

migrate();
