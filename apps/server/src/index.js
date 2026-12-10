import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await buildApp({ config });

app.addHook('onClose', async () => {
  app.log.info('shutdown complete');
});

try {
  await app.listen({ host: config.HOST, port: config.PORT });
  app.log.info(
    { instance: config.INSTANCE_ID, port: config.PORT, env: config.NODE_ENV },
    'murmur server listening',
  );
  try {
    await app.gateway.start();
    app.log.info('realtime fan-out subscribed');
  } catch (error) {
    app.log.error({ err: error }, 'realtime fan-out could not start; HTTP stays available');
  }
} catch (error) {
  app.log.error({ err: error }, 'failed to start');
  await app.close().catch(() => {});
  process.exit(1);
}

let shuttingDown = false;
/**
 * @param {string} signal
 */
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'graceful shutdown started');
  const timer = setTimeout(() => {
    app.log.error('graceful shutdown deadline exceeded');
    process.exit(1);
  }, config.SHUTDOWN_GRACE_MS);
  timer.unref();
  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, 'graceful shutdown failed');
    process.exit(1);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('uncaughtException', (error) => {
  app.log.fatal({ err: error }, 'uncaught exception');
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  app.log.fatal({ err: reason }, 'unhandled rejection');
  process.exit(1);
});
