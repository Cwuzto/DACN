/**
 * In-Memory Concurrency Queue with In-Flight Deduplication for Local AI (Ollama).
 * Prevents concurrent bursts (e.g., 10 users calling Ollama simultaneously)
 * from exhausting local RAM/VRAM or causing cascading timeouts.
 */

class AIQueue {
  /**
   * @param {object} [options]
   * @param {number} [options.concurrency]
   * @param {number} [options.maxQueueSize]
   */
  constructor(options = {}) {
    const envConcurrency = parseInt(process.env.AI_QUEUE_CONCURRENCY, 10);
    const envMaxQueueSize = parseInt(process.env.AI_QUEUE_MAX_SIZE, 10);

    this.concurrency = Math.max(1, options.concurrency || envConcurrency || 1);
    this.maxQueueSize = Math.max(1, options.maxQueueSize || envMaxQueueSize || 25);
    this.running = 0;
    this.queue = [];
    this.inFlight = new Map();
    this.completedCount = 0;
    this.dedupHitCount = 0;
  }

  /**
   * Enqueue an async AI task with optional in-flight deduplication key.
   * @template T
   * @param {() => Promise<T>} taskFn
   * @param {object} [options]
   * @param {string | null} [options.dedupKey]
   * @returns {Promise<T>}
   */
  enqueue(taskFn, options = {}) {
    const dedupKey = options.dedupKey ? String(options.dedupKey) : null;

    if (dedupKey && this.inFlight.has(dedupKey)) {
      this.dedupHitCount += 1;
      return this.inFlight.get(dedupKey);
    }

    if (this.running >= this.concurrency && this.queue.length >= this.maxQueueSize) {
      const err = new Error('Hệ thống AI đang xử lý nhiều yêu cầu cùng lúc. Vui lòng thử lại sau vài giây.');
      err.statusCode = 429;
      err.error = 'AI_QUEUE_FULL';
      return Promise.reject(err);
    }

    const promise = new Promise((resolve, reject) => {
      const entry = { taskFn, resolve, reject };
      if (this.running < this.concurrency) {
        this._runEntry(entry);
      } else {
        this.queue.push(entry);
      }
    });

    if (dedupKey) {
      this.inFlight.set(dedupKey, promise);
      const cleanup = () => {
        if (this.inFlight.get(dedupKey) === promise) {
          this.inFlight.delete(dedupKey);
        }
      };
      promise.then(cleanup, cleanup);
    }

    return promise;
  }

  _runEntry(entry) {
    this.running += 1;

    Promise.resolve()
      .then(() => entry.taskFn())
      .then(
        (result) => {
          this.completedCount += 1;
          entry.resolve(result);
        },
        (err) => {
          entry.reject(err);
        }
      )
      .finally(() => {
        this.running = Math.max(0, this.running - 1);
        this._drainNext();
      });
  }

  _drainNext() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const nextEntry = this.queue.shift();
      if (nextEntry) {
        this._runEntry(nextEntry);
      }
    }
  }

  getStats() {
    return {
      concurrency: this.concurrency,
      maxQueueSize: this.maxQueueSize,
      running: this.running,
      queued: this.queue.length,
      inFlightDedupCount: this.inFlight.size,
      completedCount: this.completedCount,
      dedupHitCount: this.dedupHitCount,
    };
  }

  clear() {
    while (this.queue.length > 0) {
      const entry = this.queue.shift();
      if (entry) {
        const err = new Error('AI queue was cleared.');
        err.statusCode = 503;
        entry.reject(err);
      }
    }
    this.inFlight.clear();
  }
}

const aiQueue = new AIQueue();
aiQueue.AIQueue = AIQueue;

module.exports = aiQueue;

