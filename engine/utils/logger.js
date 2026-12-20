(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;

  let enabled = true;
  const prefix = '[GifsLab]';

  const Logger = {
    setEnabled(flag) { enabled = !!flag; },
    isEnabled() { return enabled; },
    info(...args) { if (enabled) console.log(prefix, ...args); },
    warn(...args) { if (enabled) console.warn(prefix, ...args); },
    error(...args) { console.error(prefix, ...args); },
    debug(...args) { if (enabled) console.debug(prefix, ...args); },
    time(label) { if (enabled) console.time(prefix + ' ' + label); },
    timeEnd(label) { if (enabled) console.timeEnd(prefix + ' ' + label); }
  };

  scope.GifsLabLogger = Logger;
})(this);
