import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry, prefix: 'murmur_' });

/**
 * @param {string} name
 * @param {string} help
 * @param {string[]} [labelNames]
 */
const counter = (name, help, labelNames = []) =>
  new client.Counter({ name: `murmur_${name}`, help, labelNames, registers: [registry] });
/**
 * @param {string} name
 * @param {string} help
 * @param {string[]} [labelNames]
 */
const gauge = (name, help, labelNames = []) =>
  new client.Gauge({ name: `murmur_${name}`, help, labelNames, registers: [registry] });
/**
 * @param {string} name
 * @param {string} help
 * @param {number[]} buckets
 * @param {string[]} [labelNames]
 */
const histogram = (name, help, buckets, labelNames = []) =>
  new client.Histogram({ name: `murmur_${name}`, help, buckets, labelNames, registers: [registry] });

export const metrics = {
  httpRequests: counter('http_requests_total', 'HTTP requests by method, route and status.', [
    'method',
    'route',
    'status',
  ]),
  wsConnectionsTotal: counter('ws_connections_total', 'Accepted WebSocket connections.'),
  wsConnectionsActive: gauge('ws_connections_active', 'Currently open WebSocket connections.'),
  wsReconnects: counter('ws_reconnects_total', 'Connections that look like reconnects for a recently seen user.'),
  messages: counter('messages_total', 'Persisted message operations by kind.', ['kind']),
  deliveries: counter('deliveries_total', 'Event broadcasts attempted by outcome.', ['outcome']),
  errors: counter('errors_total', 'Errors by subsystem.', ['subsystem']),
  rateLimited: counter('rate_limited_total', 'Requests rejected by a rate limiter.', ['surface']),
  resyncs: counter('resyncs_total', 'Client revision catch-up requests.'),
  publishFailures: counter('publish_failures_total', 'Redis publish failures.'),
  deliveryLatency: histogram(
    'delivery_latency_seconds',
    'Time from database write to local socket broadcast.',
    [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  ),
  dbQueryDuration: histogram(
    'db_query_duration_seconds',
    'Database query and transaction duration.',
    [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  ),
  httpDuration: histogram(
    'http_request_duration_seconds',
    'HTTP request duration by route and status.',
    [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
    ['route', 'status'],
  ),
  redisUp: gauge('redis_up', 'Whether the Redis command connection is ready.'),
  postgresUp: gauge('postgres_up', 'Whether PostgreSQL accepted the last readiness probe.'),
};

export { client };
