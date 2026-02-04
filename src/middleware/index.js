/**
 * Middleware Index
 */
module.exports = {
  ...require('./auth'),
  ...require('./errorHandler'),
  ...require('./rateLimit'),
  ...require('./validate')
};
