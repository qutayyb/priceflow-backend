-- ============================================
-- PRICEFLOW DATABASE SCHEMA
-- PostgreSQL (Supabase)
-- ============================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- USERS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    name VARCHAR(100) NOT NULL,
    company VARCHAR(100),
    role VARCHAR(20) DEFAULT 'admin' CHECK (role IN ('admin', 'manager', 'viewer')),
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending')),
    last_login TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);

-- ============================================
-- PASSWORD RESETS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS password_resets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(255) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================
-- SUBSCRIPTIONS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stripe_customer_id VARCHAR(255),
    stripe_subscription_id VARCHAR(255),
    plan VARCHAR(50) DEFAULT 'starter' CHECK (plan IN ('starter', 'pro', 'enterprise')),
    status VARCHAR(50) DEFAULT 'active' CHECK (status IN ('active', 'canceled', 'past_due', 'trialing', 'incomplete')),
    current_period_end TIMESTAMP WITH TIME ZONE,
    cancel_at_period_end BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_subscriptions_user ON subscriptions(user_id);
CREATE INDEX idx_subscriptions_stripe_customer ON subscriptions(stripe_customer_id);

-- ============================================
-- SHOPS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS shops (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    marketplace VARCHAR(50) NOT NULL CHECK (marketplace IN ('amazon', 'cdiscount', 'fnac', 'rakuten')),
    marketplace_shop_id VARCHAR(100),
    commission_rate DECIMAL(5, 2) DEFAULT 15.00,
    api_credentials JSONB,
    settings JSONB DEFAULT '{"notifications": {"email": true}, "repricing": {"enabled": true}}',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_shops_user ON shops(user_id);
CREATE INDEX idx_shops_marketplace ON shops(marketplace);

-- ============================================
-- USER_SHOPS TABLE (for team access)
-- ============================================
CREATE TABLE IF NOT EXISTS user_shops (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    role VARCHAR(20) DEFAULT 'viewer' CHECK (role IN ('admin', 'manager', 'viewer')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, shop_id)
);

CREATE INDEX idx_user_shops_user ON user_shops(user_id);
CREATE INDEX idx_user_shops_shop ON user_shops(shop_id);

-- ============================================
-- PRODUCTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    ean VARCHAR(13) NOT NULL,
    sku VARCHAR(50) NOT NULL,
    asin VARCHAR(10),
    title VARCHAR(500) NOT NULL,
    cost_price DECIMAL(10, 2) NOT NULL,
    min_price DECIMAL(10, 2) NOT NULL,
    max_price DECIMAL(10, 2) NOT NULL,
    current_price DECIMAL(10, 2) NOT NULL,
    strategy VARCHAR(50) DEFAULT 'competitive' CHECK (strategy IN ('max_profit', 'win_buybox', 'competitive', 'penetration', 'premium')),
    autopilot_mode VARCHAR(20) DEFAULT 'balanced' CHECK (autopilot_mode IN ('safe', 'balanced', 'aggressive')),
    category VARCHAR(100),
    brand VARCHAR(100),
    image_url TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    is_paused BOOLEAN DEFAULT FALSE,
    is_toxic BOOLEAN DEFAULT FALSE,
    toxic_reason TEXT,
    toxic_score INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(shop_id, ean)
);

CREATE INDEX idx_products_shop ON products(shop_id);
CREATE INDEX idx_products_ean ON products(ean);
CREATE INDEX idx_products_sku ON products(sku);
CREATE INDEX idx_products_strategy ON products(strategy);
CREATE INDEX idx_products_active ON products(is_active) WHERE is_active = TRUE;
CREATE INDEX idx_products_toxic ON products(is_toxic) WHERE is_toxic = TRUE;

-- ============================================
-- COMPETITORS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS competitors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    seller_name VARCHAR(200) NOT NULL,
    price DECIMAL(10, 2) NOT NULL,
    shipping DECIMAL(10, 2) DEFAULT 0.00,
    rating DECIMAL(3, 2),
    review_count INTEGER,
    stock_status VARCHAR(20) DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock', 'low_stock', 'out_of_stock')),
    delivery_days INTEGER,
    match_type VARCHAR(20) DEFAULT 'exact' CHECK (match_type IN ('exact', 'likely', 'rejected')),
    url TEXT,
    last_seen TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_competitors_product ON competitors(product_id);
CREATE INDEX idx_competitors_match_type ON competitors(match_type);
CREATE INDEX idx_competitors_price ON competitors(product_id, price);

-- ============================================
-- PRICE HISTORY TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS price_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    price DECIMAL(10, 2) NOT NULL,
    source VARCHAR(50) DEFAULT 'system',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_price_history_product ON price_history(product_id);
CREATE INDEX idx_price_history_date ON price_history(created_at);
CREATE INDEX idx_price_history_product_date ON price_history(product_id, created_at DESC);

-- ============================================
-- REPRICE EVENTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS reprice_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    old_price DECIMAL(10, 2) NOT NULL,
    new_price DECIMAL(10, 2) NOT NULL,
    reason TEXT,
    module_triggered VARCHAR(50),
    blocked_by_firewall BOOLEAN DEFAULT FALSE,
    block_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_reprice_events_product ON reprice_events(product_id);
CREATE INDEX idx_reprice_events_date ON reprice_events(created_at);
CREATE INDEX idx_reprice_events_module ON reprice_events(module_triggered);

-- ============================================
-- ALERTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    product_id UUID REFERENCES products(id) ON DELETE SET NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('price_war', 'competitor_exit', 'margin_alert', 'toxic_sku', 'opportunity', 'stock_alert', 'bot_detected', 'system')),
    severity VARCHAR(20) DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    message TEXT NOT NULL,
    data JSONB,
    read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_alerts_shop ON alerts(shop_id);
CREATE INDEX idx_alerts_product ON alerts(product_id);
CREATE INDEX idx_alerts_type ON alerts(type);
CREATE INDEX idx_alerts_severity ON alerts(severity);
CREATE INDEX idx_alerts_unread ON alerts(shop_id, read) WHERE read = FALSE;

-- ============================================
-- PRICE STORIES TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS price_stories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    type VARCHAR(50) NOT NULL CHECK (type IN ('best_decision', 'war_avoided', 'opportunity_captured', 'stability', 'weekly_summary')),
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    data JSONB,
    week_start DATE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_price_stories_shop ON price_stories(shop_id);
CREATE INDEX idx_price_stories_week ON price_stories(week_start);

-- ============================================
-- API KEYS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    key_hash VARCHAR(255) NOT NULL,
    key_prefix VARCHAR(20) NOT NULL,
    is_live BOOLEAN DEFAULT FALSE,
    last_used_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_api_keys_user ON api_keys(user_id);
CREATE INDEX idx_api_keys_prefix ON api_keys(key_prefix);

-- ============================================
-- WEBHOOKS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS webhooks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    events TEXT[] NOT NULL,
    secret VARCHAR(255) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    last_triggered_at TIMESTAMP WITH TIME ZONE,
    failure_count INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_webhooks_user ON webhooks(user_id);

-- ============================================
-- UPDATE TIMESTAMP TRIGGER
-- ============================================
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply trigger to tables with updated_at
CREATE TRIGGER update_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_subscriptions_updated_at
    BEFORE UPDATE ON subscriptions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_shops_updated_at
    BEFORE UPDATE ON shops
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_products_updated_at
    BEFORE UPDATE ON products
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_competitors_updated_at
    BEFORE UPDATE ON competitors
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- For Supabase security
-- ============================================

-- Enable RLS
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE competitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;

-- Users can only see their own data
CREATE POLICY users_policy ON users
    FOR ALL USING (id = auth.uid());

-- Shops policy
CREATE POLICY shops_policy ON shops
    FOR ALL USING (user_id = auth.uid());

-- Products policy (through shop)
CREATE POLICY products_policy ON products
    FOR ALL USING (shop_id IN (SELECT id FROM shops WHERE user_id = auth.uid()));

-- Competitors policy (through product->shop)
CREATE POLICY competitors_policy ON competitors
    FOR ALL USING (product_id IN (
        SELECT p.id FROM products p 
        JOIN shops s ON p.shop_id = s.id 
        WHERE s.user_id = auth.uid()
    ));

-- Alerts policy
CREATE POLICY alerts_policy ON alerts
    FOR ALL USING (shop_id IN (SELECT id FROM shops WHERE user_id = auth.uid()));

-- ============================================
-- SEED DATA (Optional - for testing)
-- ============================================

-- Uncomment to add test data
/*
INSERT INTO users (id, email, password_hash, name, company, role) VALUES
    ('00000000-0000-0000-0000-000000000001', 'demo@priceflow.io', '$2a$12$hash', 'Demo User', 'Demo Company', 'admin');

INSERT INTO shops (id, user_id, name, marketplace, commission_rate) VALUES
    ('00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000001', 'Ma Boutique Amazon', 'amazon', 15.00);
*/

-- ============================================
-- USEFUL VIEWS
-- ============================================

-- Products with margin calculation
CREATE OR REPLACE VIEW v_products_with_margin AS
SELECT 
    p.*,
    s.name as shop_name,
    s.marketplace,
    s.commission_rate,
    (p.current_price - (p.current_price * s.commission_rate / 100) - p.cost_price) as profit,
    CASE WHEN p.cost_price > 0 
        THEN ((p.current_price - (p.current_price * s.commission_rate / 100) - p.cost_price) / p.cost_price * 100)
        ELSE 0 
    END as margin_percent
FROM products p
JOIN shops s ON p.shop_id = s.id;

-- Products with lowest competitor
CREATE OR REPLACE VIEW v_products_competition AS
SELECT 
    p.id,
    p.title,
    p.current_price,
    MIN(c.price + c.shipping) as lowest_competitor,
    COUNT(c.id) as competitor_count,
    CASE 
        WHEN p.current_price <= MIN(c.price + c.shipping) THEN 'winning'
        WHEN p.current_price <= MIN(c.price + c.shipping) * 1.05 THEN 'competitive'
        ELSE 'losing'
    END as position_status
FROM products p
LEFT JOIN competitors c ON p.id = c.product_id AND c.match_type = 'exact'
GROUP BY p.id;
