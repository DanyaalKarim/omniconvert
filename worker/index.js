/**
 * worker/index.js
 * OmniConvert worker tier (SRS CR-03, CR-12, NFR-SCA-02/04).
 *   - `light` queue: quick qpdf / pdf-lib / sharp tools, plus the retention jobs on a schedule
 *   - `heavy` queue: page rendering (PDF → JPG) and image recompression (Compress PDF)
 *   - `office` queue: Word, Excel and PowerPoint → PDF through Gotenberg
 * Scale by running more copies of this process; each takes jobs independently.
 */

const { closeOcr } = require('./src/engines/ocr');
const { loadWorkerConfig, ConfigurationError } = require('./src/config');

let config;
try {
  config = loadWorkerConfig();
} catch (err) {
  if (err instanceof ConfigurationError) {
    console.error(`[worker config] ${err.message}`);
    process.exit(1);
  }
  throw err;
}

const {
  initErrorTracking,
  flushErrorTracking,
} = require('@omniconvert/server/src/utils/errorTracking');

initErrorTracking({
  dsn: config.sentryDsn,
  environment: process.env.NODE_ENV || 'development',
  service: 'worker',
});

const IORedis = require('ioredis');
const { Worker, Queue } = require('bullmq');
const logger = require('@omniconvert/server/src/utils/logger');
const { createPool } = require('@omniconvert/server/src/config/db');
const { createStorage } = require('@omniconvert/server/src/services/storageService');
const { markTaskFailed } = require('@omniconvert/server/src/services/taskService');
const {
  QUEUE_NAMES,
  WORKER_TUNING,
  MAINTENANCE_JOBS,
  redisOptions,
} = require('@omniconvert/server/src/config/queues');
const { open: openSealed } = require('@omniconvert/server/src/utils/secretBox');
const { processTask } = require('./src/engine');
const { createProcessors } = require('./src/processors');
const { MAINTENANCE_RUNNERS } = require('./src/maintenance');

const db = createPool(config.databaseUrl);
const storage = createStorage(config.storage);
const processors = createProcessors({
  gotenbergUrl: config.gotenbergUrl,
  officeEngineKey: config.officeEngineKey,
  production: config.nodeEnv === 'production',
  ai: config.ai,
  translate: config.translate,
  signing: config.signing,
});
// Optional services: say which are set up (names only, never keys).
logger.info(
  {
    ai: config.ai.provider && config.ai.apiKey ? config.ai.provider : 'not set up',
    translate:
      config.translate.provider && config.translate.apiKey
        ? config.translate.provider
        : 'not set up',
    signingCertificate: config.signing.p12Base64 ? 'configured' : 'self-signed',
  },
  'Optional services'
);
const connection = new IORedis(config.redisUrl, redisOptions());
connection.on('error', (err) => logger.error({ err: err.message }, '[worker] redis error'));

async function handleJob(job) {
  const runMaintenance = MAINTENANCE_RUNNERS[job.name];
  if (runMaintenance) {
    const result = await runMaintenance({ db, storage, logger });
    logger.info({ job: job.name, ...result }, 'retention job finished');
    return result;
  }
  // Protect / Unlock PDF: the password arrives sealed and is opened only here, in memory.
  let secrets = {};
  if (job.data.sealedSecrets) {
    try {
      secrets = openSealed(job.data.sealedSecrets, config.taskSecretKey ?? '');
    } catch {
      logger.error({ taskId: job.data.taskId }, '[worker] could not open task secrets');
      await markTaskFailed(
        db,
        job.data.taskId,
        'SECRETS_UNAVAILABLE',
        'This task could not be processed. Please try again.'
      );
      return { status: 'failed', code: 'SECRETS_UNAVAILABLE' };
    }
  }
  return processTask({ db, storage, processors, taskId: job.data.taskId, logger, secrets });
}

const workers = Object.entries(QUEUE_NAMES).map(([key, name]) => {
  const worker = new Worker(name, handleJob, {
    connection,
    concurrency: config.concurrency[key],
    ...WORKER_TUNING,
  });
  // A job BullMQ gave up on (e.g. its worker crashed twice) still leaves a clear record.
  worker.on('failed', (job, err) => {
    if (!job?.data?.taskId) return;
    markTaskFailed(
      db,
      job.data.taskId,
      'WORKER_INTERRUPTED',
      'Processing was interrupted. Please try again.'
    ).catch(() => {});
    logger.error({ taskId: job.data.taskId, err: err?.message }, '[worker] job failed');
  });
  worker.on('error', (err) => logger.error({ queue: key, err: err.message }, '[worker] error'));
  return worker;
});

/** FR-STO-03: every 5 minutes and every hour, whichever worker is free runs them. */
async function scheduleMaintenance() {
  const queue = new Queue(QUEUE_NAMES.light, { connection });
  for (const job of Object.values(MAINTENANCE_JOBS)) {
    await queue.upsertJobScheduler(
      job.name,
      { every: job.everyMs },
      { name: job.name, opts: { removeOnComplete: true, removeOnFail: 100 } }
    );
  }
  await queue.close();
}

/** Word → PDF needs Gotenberg; say clearly at startup whether it can be reached. */
async function checkOfficeEngine() {
  if (!config.gotenbergUrl) {
    logger.warn('GOTENBERG_URL is not set: Word → PDF tasks will fail until it is');
    return;
  }
  try {
    const response = await fetch(`${config.gotenbergUrl.replace(/\/+$/, '')}/health`, {
      signal: AbortSignal.timeout(5000),
    });
    const body = await response.json();
    logger.info({ status: body.status }, 'Gotenberg reachable');
  } catch (err) {
    logger.warn({ err: err.message }, 'Gotenberg not reachable: Word → PDF tasks will fail');
  }
}

Promise.all([scheduleMaintenance(), checkOfficeEngine()])
  .then(() => logger.info({ queues: Object.values(QUEUE_NAMES) }, 'OmniConvert worker started'))
  .catch((err) => logger.error({ err: err.message }, '[worker] could not schedule retention jobs'));

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — finishing current jobs`);
  setTimeout(() => process.exit(0), 30000).unref();
  await Promise.all(workers.map((worker) => worker.close()));
  connection.disconnect();
  await db.end().catch(() => {});
  await flushErrorTracking().catch(() => {});
  await closeOcr().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
