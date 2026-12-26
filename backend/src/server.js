import http from 'node:http';
import { createApp } from './app.js';
import { env, validateEnv } from './config/env.js';
import { closePool } from './config/db.js';
import { runMigrations } from './migrations/runMigrations.js';
import { seedDatabase } from './migrations/seed.js';
import { attachWebSocketServer, closeWebSocketServer } from './websocket/wsHub.js';
import { matchSimulator } from './simulator/matchSimulator.js';
import { logger } from './utils/logger.js';

async function bootstrap() {
  validateEnv();

  // Run idempotent migrations & seed always-live 'demo' match before accepting traffic
  await runMigrations();
  await seedDatabase();

  const app = createApp();
  const server = http.createServer(app);

  // Attach native WebSocket server at /ws
  attachWebSocketServer(server);

  server.listen(env.port, () => {
    logger.info(`Krikbuzz Live backend listening on http://localhost:${env.port}`);
    logger.info(`WebSocket endpoint ready at ws://localhost:${env.port}/ws?matchId=demo&since=0`);

    if (env.simulatorEnabled) {
      matchSimulator.start(env.simulatorDemoMatchId, env.simulatorIntervalMs);
    }
  });

  // Graceful shutdown for Render/Docker restarts
  const shutdown = async (signal) => {
    logger.info(`Received ${signal} — shutting down gracefully...`);
    matchSimulator.stop();
    closeWebSocketServer();
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Fatal startup error', { message: err.message });
  process.exit(1);
});
