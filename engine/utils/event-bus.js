(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;

  class EventBus {
    constructor() {
      this.listeners = new Map();
    }
    on(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event).add(fn);
      return () => this.off(event, fn);
    }
    off(event, fn) {
      const set = this.listeners.get(event);
      if (set) set.delete(fn);
    }
    once(event, fn) {
      const off = this.on(event, (...args) => {
        off();
        fn(...args);
      });
      return off;
    }
    emit(event, payload) {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const fn of Array.from(set)) {
        try { fn(payload); } catch (e) { console.error('[EventBus]', e); }
      }
    }
    clear(event) {
      if (event) this.listeners.delete(event);
      else this.listeners.clear();
    }
  }

  scope.GifsLabEventBus = new EventBus();
  scope.GifsLabEventBusClass = EventBus;
})(this);
