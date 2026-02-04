/**
 * Database Configuration
 */
const { Pool } = require('pg');
const { config } = require('./env');

let pool = null;

function getPool() {
  if (!pool && config.database.url) {
    pool = new Pool({
      connectionString: config.database.url,
      ssl: { rejectUnauthorized: false },
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    });
    pool.on('error', (err) => console.error('Pool error:', err.message));
  }
  return pool;
}

async function query(text, params = []) {
  const p = getPool();
  if (!p) throw new Error('Database not configured');
  return p.query(text, params);
}

async function findById(table, id) {
  const result = await query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

async function insert(table, data) {
  const keys = Object.keys(data);
  const values = Object.values(data);
  const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
  const result = await query(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders}) RETURNING *`,
    values
  );
  return result.rows[0];
}

async function update(table, id, data) {
  const keys = Object.keys(data);
  const values = Object.values(data);
  const setClause = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
  const result = await query(
    `UPDATE ${table} SET ${setClause}, updated_at = NOW() WHERE id = $${keys.length + 1} RETURNING *`,
    [...values, id]
  );
  return result.rows[0];
}

async function remove(table, id) {
  const result = await query(`DELETE FROM ${table} WHERE id = $1 RETURNING id`, [id]);
  return result.rowCount > 0;
}

async function testConnection() {
  try {
    const p = getPool();
    if (!p) { console.warn('⚠️ DATABASE_URL not configured'); return false; }
    const result = await p.query('SELECT NOW() as now');
    console.log('✅ Database connected:', result.rows[0].now);
    return true;
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    return false;
  }
}

async function closePool() {
  if (pool) { await pool.end(); pool = null; }
}

module.exports = { query, findById, insert, update, remove, testConnection, closePool, getPool };
