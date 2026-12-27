import { sweepExpiredHolds } from './checkout.js';
import { deleteEndedDemos } from './demo.js';
import { processOutbox } from './outbox.js';

const OUTBOX_EVERY_MS = 5000;
const SWEEP_EVERY_MS = 60 * 1000;
const DEMO_CLEANUP_EVERY_MS = 5 * 60 * 1000;

// Runs a job again and again, but never two copies of it at once.
const repeat = (name, job, everyMs) => {
  let running = null;

  const tick = () => {
    if (running) return running;
    running = job()
      .catch((error) => console.error(`${name} failed:`, error.message))
      .finally(() => { running = null; });
    return running;
  };

  const timer = setInterval(tick, everyMs);
  return async () => {
    clearInterval(timer);
    await running;
  };
};

export const startWorker = () => {
  const stops = [
    repeat('Outbox', processOutbox, OUTBOX_EVERY_MS),
    repeat('Hold sweep', sweepExpiredHolds, SWEEP_EVERY_MS),
    repeat('Demo cleanup', deleteEndedDemos, DEMO_CLEANUP_EVERY_MS),
  ];
  return () => Promise.all(stops.map((stop) => stop()));
};
