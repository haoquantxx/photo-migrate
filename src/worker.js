'use strict';

/**
 * Background worker for Photo Migrate (src/worker.js).
 * Claims queued photo verification jobs and executes src/jobs/handlers/verify-transfer.js.
 */

const checksum = require('./storage/checksum');
const { QUEUE_FILE } = require('./services/jobs');
const { handleVerifyTransfer } = require('./jobs/handlers/verify-transfer');

async function runOnce() {
  const list = checksum.readLocalJson(QUEUE_FILE, []);
  const queued = list.find((j) => j.status === 'queued');
  if (!queued) return { processed: false };

  queued.status = 'running';
  queued.updated_at = new Date().toISOString();
  checksum.writeLocalJson(QUEUE_FILE, list);
  try {
    queued.result = await handleVerifyTransfer(queued);
    queued.status = 'completed';
    queued.updated_at = new Date().toISOString();
  } catch (error) {
    queued.error = error.message;
    queued.status = 'failed';
    queued.updated_at = new Date().toISOString();
  }
  checksum.writeLocalJson(QUEUE_FILE, list);
  return { processed: true, jobId: queued.id, result: queued.result };
}

async function startWorker({ intervalMs = 3000 } = {}) {
  console.log('[photo-migrate worker] started; polling for verification jobs...');
  const tick = async () => {
    try {
      const outcome = await runOnce();
      if (outcome.processed) console.log(`[photo-migrate worker] completed job ${outcome.jobId}`);
    } catch (error) {
      console.error('[photo-migrate worker] error:', error.message);
    }
  };
  await tick();
  return setInterval(tick, intervalMs);
}

if (require.main === module) {
  void startWorker();
}

module.exports = { runOnce, startWorker };
