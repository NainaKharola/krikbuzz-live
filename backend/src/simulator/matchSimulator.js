import { env } from '../config/env.js';
import { simulateNextBall } from '../services/matchService.js';
import { logger } from '../utils/logger.js';

/**
 * Single-instance live match simulator.
 * Generates one realistic delivery every SIMULATOR_INTERVAL_MS (default: 2800ms)
 * and loops forever on the demo match. Uses an explicit `running` guard and
 * `tickInFlight` flag so overlapping timers or duplicate simulators cannot start.
 */
class MatchSimulator {
  constructor() {
    this.timer = null;
    this.running = false;
    this.tickInFlight = false;
  }

  start(matchId = env.simulatorDemoMatchId, intervalMs = env.simulatorIntervalMs) {
    if (this.running) {
      logger.warn('Simulator already running — refusing to start a duplicate instance.');
      return;
    }

    this.running = true;
    logger.info('Starting live cricket match simulator', { matchId, intervalMs });

    const scheduleNext = (delayMs) => {
      if (!this.running) return;
      this.timer = setTimeout(async () => {
        if (!this.running || this.tickInFlight) {
          scheduleNext(intervalMs);
          return;
        }

        const tickStartedAt = Date.now();
        this.tickInFlight = true;
        let nextDelay = intervalMs;
        let cycleCompleted = false;
        try {
          const result = await simulateNextBall(matchId);
          logger.debug(`Simulated ball #${result.ball.seq}`, {
            matchId,
            over: `${result.ball.over_number}.${result.ball.ball_number}`,
            type: result.ball.delivery_type,
            runs: result.ball.total_runs,
          });
          if (result.cycleCompleted) {
            cycleCompleted = true;
            nextDelay = Math.max(intervalMs, env.simulatorLoopPauseMs);
          }
        } catch (err) {
          logger.error('Simulator tick failed', { matchId, message: err.message });
        } finally {
          this.tickInFlight = false;
          const elapsed = Date.now() - tickStartedAt;
          const adjustedDelay = cycleCompleted ? nextDelay : Math.max(0, nextDelay - elapsed);
          scheduleNext(adjustedDelay);
        }
      }, delayMs);
    };

    // Start first tick quickly so live demos show action promptly
    scheduleNext(Math.min(intervalMs, 1500));
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    logger.info('Live cricket match simulator stopped.');
  }

  isRunning() {
    return this.running;
  }
}

// Singleton instance — guarantees at most one simulator per backend process
export const matchSimulator = new MatchSimulator();
