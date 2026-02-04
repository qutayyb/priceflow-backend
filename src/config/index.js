/**
 * Config Index
 */
module.exports = {
  ...require('./env'),
  db: require('./database'),
  redis: require('./redis'),
  stripe: require('./stripe'),
  email: require('./email')
};
