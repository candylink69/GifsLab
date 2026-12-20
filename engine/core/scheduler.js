(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;

  class CancellationToken {
    constructor() {
      this.cancelled = false;
      this.reason = null;
      this.listeners = new Set();
    }
    cancel(reason = 'Cancelled') {
      if (this.cancelled) return;
      this.cancelled = true;
      this.reason = reason;
      for (const fn of this.listeners) {
        try { fn(reason); } catch (e) {}
      }
      this.listeners.clear();
    }
    onCancel(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }
    throwIfCancelled() {
      if (this.cancelled) {
        const err = new Error(this.reason || 'Operation cancelled');
        err.name = 'AbortError';
        throw err;
      }
    }
  }

  /**
   * Ordered parallel scheduler with backpressure & worker pool support.
   */
  async function runOrdered(tasks, concurrency, options = {}) {
    const total = tasks.length;
    if (!total) return [];
    const results = new Array(total);
    const doneFlags = new Array(total).fill(false);
    let nextOrdered = 0;
    let nextStart = 0;
    let completed = 0;
    let failed = null;
    const token = options.cancelToken;

    const limit = Math.max(1, Math.min(Number(concurrency) || 2, total));

    function flushOrdered() {
      while (nextOrdered < total && doneFlags[nextOrdered]) {
        if (options.onOrdered) {
          try { options.onOrdered(nextOrdered, results[nextOrdered]); } catch (e) {}
        }
        nextOrdered++;
      }
    }

    async function worker() {
      while (true) {
        if (failed) return;
        if (token && token.cancelled) return;
        if (options.isCancelled && options.isCancelled()) return;
        const idx = nextStart++;
        if (idx >= total) return;
        const task = tasks[idx];
        try {
          const res = await task.run();
          results[task.index != null ? task.index : idx] = res;
          doneFlags[task.index != null ? task.index : idx] = true;
          completed++;
          if (options.onProgress) {
            try { options.onProgress(completed, total, task.index != null ? task.index : idx); } catch (e) {}
          }
          flushOrdered();
        } catch (err) {
          failed = err;
          throw err;
        }
      }
    }

    const workers = [];
    for (let i = 0; i < limit; i++) workers.push(worker());
    await Promise.all(workers);
    if (failed) throw failed;
    if (token && token.cancelled) {
      const e = new Error(token.reason || 'Cancelled');
      e.name = 'AbortError';
      throw e;
    }
    return results;
  }

  /**
   * Worker Pool wrapper for true parallel worker threads.
   */
  class WorkerPool {
    constructor(workerUrls, cancelToken) {
      this.workers = workerUrls.map(url => {
        const w = new Worker(url);
        w._busy = false;
        w._jobId = null;
        w._resolve = null;
        w._reject = null;
        w.onmessage = (e) => {
          const { type, jobId, payload, error } = e.data || {};
          if (type === 'progress') {
            if (w._onProgress) w._onProgress(payload);
            return;
          }
          if (type === 'result') {
            w._busy = false;
            const resolve = w._resolve;
            w._resolve = null; w._reject = null; w._onProgress = null;
            if (resolve) resolve(payload);
          } else if (type === 'error') {
            w._busy = false;
            const reject = w._reject;
            w._resolve = null; w._reject = null; w._onProgress = null;
            if (reject) reject(new Error(error || 'Worker error'));
          }
        };
        w.onerror = (err) => {
          w._busy = false;
          if (w._reject) {
            const rej = w._reject;
            w._resolve = null; w._reject = null; w._onProgress = null;
            rej(new Error(err.message || 'Worker crash'));
          }
        };
        return w;
      });
      this.queue = [];
      this.cancelToken = cancelToken;
      if (cancelToken) {
        cancelToken.onCancel(() => this.terminateAll());
      }
    }

    run(job) {
      return new Promise((resolve, reject) => {
        if (this.cancelToken && this.cancelToken.cancelled) {
          const e = new Error(this.cancelToken.reason || 'Cancelled');
          e.name = 'AbortError';
          return reject(e);
        }
        const entry = { job, resolve, reject };
        const free = this.workers.find(w => !w._busy);
        if (free) this._dispatch(free, entry);
        else this.queue.push(entry);
      });
    }

    _dispatch(worker, entry) {
      const { job, resolve, reject } = entry;
      worker._busy = true;
      worker._resolve = resolve;
      worker._reject = reject;
      worker._onProgress = job.onProgress || null;
      const jobId = job.jobId || ('job_' + Math.random().toString(36).slice(2));
      const transfers = job.transfer || [];
      worker.postMessage({ type: 'run', jobId, action: job.action, payload: job.payload }, transfers);
    }

    _drain() {
      while (this.queue.length) {
        const free = this.workers.find(w => !w._busy);
        if (!free) break;
        const entry = this.queue.shift();
        if (this.cancelToken && this.cancelToken.cancelled) {
          const e = new Error(this.cancelToken.reason || 'Cancelled');
          e.name = 'AbortError';
          entry.reject(e);
          continue;
        }
        this._dispatch(free, entry);
      }
    }

    terminateAll() {
      for (const w of this.workers) {
        try { w.terminate(); } catch (e) {}
        if (w._reject) {
          const e = new Error('Cancelled');
          e.name = 'AbortError';
          w._reject(e);
          w._resolve = null; w._reject = null;
        }
      }
      this.workers = [];
      for (const entry of this.queue) {
        const e = new Error('Cancelled');
        e.name = 'AbortError';
        entry.reject(e);
      }
      this.queue = [];
    }
  }

  // Patch _dispatch resolution to drain queue on completion
  const _origDispatch = WorkerPool.prototype._dispatch;
  WorkerPool.prototype._dispatch = function (worker, entry) {
    const wrapResolve = (val) => {
      entry.resolve(val);
      this._drain();
    };
    const wrapReject = (err) => {
      entry.reject(err);
      this._drain();
    };
    worker._busy = true;
    worker._resolve = wrapResolve;
    worker._reject = wrapReject;
    worker._onProgress = entry.job.onProgress || null;
    const jobId = entry.job.jobId || ('job_' + Math.random().toString(36).slice(2));
    worker.postMessage(
      { type: 'run', jobId, action: entry.job.action, payload: entry.job.payload },
      entry.job.transfer || []
    );
  };

  scope.GifsLabCancellationToken = CancellationToken;
  scope.GifsLabScheduler = { runOrdered, WorkerPool, CancellationToken };
})(this);
