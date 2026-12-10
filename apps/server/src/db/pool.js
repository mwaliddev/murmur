import pg from 'pg';
import { performance } from 'node:perf_hooks';
import { metrics } from '../observability/metrics.js';

const { Pool } = pg;

/**
 * @param {{ connectionString: string, max: number, applicationName?: string }} options
 */
export function createPool(options) {
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.max,
    application_name: options.applicationName ?? 'murmur',
    statement_timeout: 10_000,
    query_timeout: 10_000,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });

  pool.on('error', (error) => {
    // Idle client errors must not crash the process; readiness will surface trouble.
    console.error(JSON.stringify({ level: 'error', msg: 'postgres_pool_error', error: error.message }));
  });

  /**
   * @param {string} text
   * @param {unknown[]} [params]
   */
  async function query(text, params = []) {
    const started = performance.now();
    try {
      return await pool.query(text, params);
    } finally {
      const seconds = (performance.now() - started) / 1000;
      metrics.dbQueryDuration.observe(seconds);
    }
  }

  /**
   * Run a callback inside a transaction with a dedicated client.
   * @template T
   * @param {(client: pg.PoolClient) => Promise<T>} callback
   * @returns {Promise<T>}
   */
  async function transaction(callback) {
    const client = await pool.connect();
    const started = performance.now();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // The connection is already broken; release below.
      }
      throw error;
    } finally {
      metrics.dbQueryDuration.observe((performance.now() - started) / 1000);
      client.release();
    }
  }

  async function healthy() {
    const started = performance.now();
    try {
      await pool.query('SELECT 1');
      return { ok: true, latencyMs: performance.now() - started };
    } catch (error) {
      return { ok: false, latencyMs: performance.now() - started, error: /** @type {Error} */ (error).message };
    }
  }

  return { pool, query, transaction, healthy, close: () => pool.end() };
}

/** @typedef {ReturnType<typeof createPool>} Database */
