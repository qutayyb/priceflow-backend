/**
 * RBAC Middleware
 * Role-Based Access Control
 * 
 * Roles hierarchy:
 * - admin: Full access to everything
 * - manager: Can manage products, repricing, but not billing
 * - viewer: Read-only access
 */

const { query } = require('../config/database');

// Permission matrix
const PERMISSIONS = {
  // Products
  'products:read': ['admin', 'manager', 'viewer'],
  'products:create': ['admin', 'manager'],
  'products:update': ['admin', 'manager'],
  'products:delete': ['admin'],
  
  // Competitors
  'competitors:read': ['admin', 'manager', 'viewer'],
  'competitors:manage': ['admin', 'manager'],
  
  // Repricing
  'repricing:read': ['admin', 'manager', 'viewer'],
  'repricing:configure': ['admin', 'manager'],
  'repricing:execute': ['admin', 'manager'],
  
  // Insights & Analytics
  'insights:read': ['admin', 'manager', 'viewer'],
  
  // Alerts
  'alerts:read': ['admin', 'manager', 'viewer'],
  'alerts:manage': ['admin', 'manager'],
  
  // Settings
  'settings:read': ['admin', 'manager', 'viewer'],
  'settings:update': ['admin'],
  
  // Shop Management
  'shop:read': ['admin', 'manager', 'viewer'],
  'shop:manage': ['admin'],
  
  // Team/Users
  'team:read': ['admin', 'manager'],
  'team:manage': ['admin'],
  
  // Billing
  'billing:read': ['admin'],
  'billing:manage': ['admin'],
  
  // API Keys & Webhooks
  'api:read': ['admin'],
  'api:manage': ['admin'],
  
  // Import/Export
  'import:execute': ['admin', 'manager'],
  'export:execute': ['admin', 'manager', 'viewer']
};

/**
 * Check if user has permission
 * @param {string} role - User role
 * @param {string} permission - Permission to check
 * @returns {boolean}
 */
function hasPermission(role, permission) {
  const allowedRoles = PERMISSIONS[permission];
  if (!allowedRoles) {
    console.warn(`Unknown permission: ${permission}`);
    return false;
  }
  return allowedRoles.includes(role);
}

/**
 * Require specific permission(s)
 * @param {string|string[]} permissions - Required permission(s)
 * @returns {Function} Express middleware
 */
function requirePermission(permissions) {
  const requiredPerms = Array.isArray(permissions) ? permissions : [permissions];
  
  return (req, res, next) => {
    // Must be authenticated
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }
    
    const userRole = req.user.role || 'viewer';
    
    // Check if user has ALL required permissions
    const hasAll = requiredPerms.every(perm => hasPermission(userRole, perm));
    
    if (!hasAll) {
      return res.status(403).json({
        success: false,
        error: 'Insufficient permissions',
        code: 'FORBIDDEN',
        required: requiredPerms,
        userRole
      });
    }
    
    next();
  };
}

/**
 * Require specific role(s)
 * @param {string|string[]} roles - Required role(s)
 * @returns {Function} Express middleware
 */
function requireRole(roles) {
  const requiredRoles = Array.isArray(roles) ? roles : [roles];
  
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }
    
    const userRole = req.user.role || 'viewer';
    
    if (!requiredRoles.includes(userRole)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied',
        code: 'FORBIDDEN',
        required: requiredRoles,
        userRole
      });
    }
    
    next();
  };
}

/**
 * Check if user can access a specific shop
 * @returns {Function} Express middleware
 */
function requireShopAccess() {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }
    
    // Get shop ID from params or body
    const shopId = req.params.shopId || req.body.shopId || req.query.shopId;
    
    if (!shopId) {
      return res.status(400).json({
        success: false,
        error: 'Shop ID required',
        code: 'SHOP_ID_REQUIRED'
      });
    }
    
    try {
      // Check if user has access to this shop
      const result = await query(
        `SELECT us.role as shop_role 
         FROM user_shops us 
         WHERE us.user_id = $1 AND us.shop_id = $2`,
        [req.user.id, shopId]
      );
      
      if (!result.rows[0]) {
        // Also check if user owns the shop
        const ownerCheck = await query(
          `SELECT id FROM shops WHERE id = $1 AND user_id = $2`,
          [shopId, req.user.id]
        );
        
        if (!ownerCheck.rows[0]) {
          return res.status(403).json({
            success: false,
            error: 'Access to this shop denied',
            code: 'SHOP_ACCESS_DENIED'
          });
        }
        
        // Owner has admin access
        req.shopRole = 'admin';
      } else {
        req.shopRole = result.rows[0].shop_role;
      }
      
      req.shopId = shopId;
      next();
    } catch (error) {
      console.error('Shop access check error:', error);
      return res.status(500).json({
        success: false,
        error: 'Access check failed',
        code: 'ACCESS_CHECK_ERROR'
      });
    }
  };
}

/**
 * Get all permissions for a role
 * @param {string} role - User role
 * @returns {string[]} Array of permissions
 */
function getPermissionsForRole(role) {
  return Object.entries(PERMISSIONS)
    .filter(([_, roles]) => roles.includes(role))
    .map(([permission]) => permission);
}

module.exports = {
  PERMISSIONS,
  hasPermission,
  requirePermission,
  requireRole,
  requireShopAccess,
  getPermissionsForRole
};
