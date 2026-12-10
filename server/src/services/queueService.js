/**
 * server/src/services/queueService.js
 * The API's side of the task queue: puts tasks on the right BullMQ queue (SRS CR-03, CR-12).
 * Job data is the task ID; everything else is read from PostgreSQL by the worker, so no file
 * names or options are stored in Redis. A password for Protect / Unlock PDF is the exception: it
 * is never stored in PostgreSQL, so it rides in the job sealed with AES-256-GCM
 * (utils/secretBox.js), and the job is deleted as soon as it finishes.
 */

const IORedis = require('ioredis');
const { Queue } = require('bullmq');
const { QUEUE_NAMES, JOB_DEFAULTS, SECRET_JOB_OPTIONS, redisOptions } = require('../config/queues');

function createTaskQueue(redisUrl) {
  // Fail fast while Redis is unreachable instead of queueing commands in memory.
  const connection = new IORedis(redisUrl, redisOptions({ enableOfflineQueue: false }));
  connection.on('error', () => {}); // reported through the health check and enqueue errors

  const queues = Object.fromEntries(
    Object.entries(QUEUE_NAMES).map(([key, name]) => [
      key,
      new Queue(name, { connection, defaultJobOptions: JOB_DEFAULTS }),
    ])
  );

  return {
    /**
     * jobId = task ID, so the same task can never be queued twice.
     * @param {string} [options.sealedSecrets] from secretBox.seal; the job is then short-lived
     */
    async enqueueTask(queueKey, taskId, { priority, sealedSecrets } = {}) {
      const data = sealedSecrets ? { taskId, sealedSecrets } : { taskId };
      await queues[queueKey].add('process-task', data, {
        jobId: taskId,
        priority,
        ...(sealedSecrets ? SECRET_JOB_OPTIONS : {}),
      });
    },

    /** Removes a task that has not started yet; returns false if it is already running. */
    async removeTask(queueKey, taskId) {
      const job = await queues[queueKey].getJob(taskId);
      if (!job) return true;
      const state = await job.getState();
      if (state === 'active') return false;
      await job.remove();
      return true;
    },
    async check() {
      const pong = await connection.ping();
      if (pong !== 'PONG') throw new Error('Unexpected reply from Redis');
    },
    async close() {
      await Promise.all(Object.values(queues).map((queue) => queue.close()));
      connection.disconnect();
    },
  };
}

module.exports = { createTaskQueue };
