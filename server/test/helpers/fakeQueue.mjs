/** Stand-in for the BullMQ task queue: records what the API enqueues. */
export function createFakeQueue() {
  const jobs = [];
  return {
    jobs,
    failNextEnqueue: false,
    activeTaskIds: new Set(),
    async enqueueTask(queueKey, taskId, opts = {}) {
      if (this.failNextEnqueue) {
        this.failNextEnqueue = false;
        throw new Error('redis down');
      }
      jobs.push({ queueKey, taskId, ...opts });
    },
    async removeTask(_queueKey, taskId) {
      if (this.activeTaskIds.has(taskId)) return false;
      const index = jobs.findIndex((job) => job.taskId === taskId);
      if (index >= 0) jobs.splice(index, 1);
      return true;
    },
    async check() {},
    async close() {},
  };
}
