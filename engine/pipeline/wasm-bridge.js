(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;

  /**
   * Optional WASM high-end compression bridge.
   * Default pure-JS engine always works; if a WASM module is provided externally,
   * it can be plugged here for extra speed/quantization quality.
   */
  const WasmBridge = {
    wasmModule: null,
    ready: false,

    async load(wasmUrl, imports = {}) {
      if (typeof WebAssembly === 'undefined') return false;
      try {
        const res = await fetch(wasmUrl);
        if (!res.ok) return false;
        const bytes = await res.arrayBuffer();
        const mod = await WebAssembly.instantiate(bytes, imports);
        this.wasmModule = mod.instance.exports || mod.exports;
        this.ready = true;
        return true;
      } catch (e) {
        this.ready = false;
        return false;
      }
    },

    isReady() {
      return this.ready && !!this.wasmModule;
    },

    quantizePaletteWasm(rgba, width, height, maxColors) {
      if (this.isReady() && typeof this.wasmModule.quantize === 'function') {
        return this.wasmModule.quantize(rgba, width, height, maxColors);
      }
      return null;
    }
  };

  scope.GifsLabWasmBridge = WasmBridge;
})(this);
