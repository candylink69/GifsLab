(function () {
  const base = self.location.href;
  importScripts(
    new URL('../core/constants.js', base).href,
    new URL('../utils/color.js', base).href,
    new URL('../core/disposal.js', base).href,
    new URL('../pipeline/delta-analyzer.js', base).href
  );

  const DeltaAnalyzer = self.GifsLabDeltaAnalyzer;

  self.onmessage = (e) => {
    const { type, jobId, action, payload } = e.data || {};
    if (type !== 'run') return;
    try {
      const { prevRgba, curRgba, width, height, threshold } = payload;
      const res = DeltaAnalyzer.analyzeRawFrameDelta(prevRgba, curRgba, width, height, { threshold });
      self.postMessage({ type: 'result', jobId, payload: res });
    } catch (err) {
      self.postMessage({ type: 'error', jobId, error: err.message || String(err) });
    }
  };
})();
