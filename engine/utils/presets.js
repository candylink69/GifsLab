(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;

  const Presets = Object.freeze({
    PLATFORMS: [
      { id: 'original', name: 'Original Quality (Default)', maxSide: 0, maxMB: 0, fps: 0, lossy: 0.9, dither: 0.85 },
      { id: 'discord', name: 'Discord Emoji (128px / 256KB)', maxSide: 128, maxMB: 0.256, fps: 15, lossy: 1.2, dither: 0.6 },
      { id: 'telegram', name: 'Telegram Sticker (512px / 1MB)', maxSide: 512, maxMB: 1.0, fps: 24, lossy: 1.0, dither: 0.75 },
      { id: 'whatsapp', name: 'WhatsApp (480px / 700KB)', maxSide: 480, maxMB: 0.7, fps: 15, lossy: 1.15, dither: 0.7 },
      { id: 'x', name: 'X / Twitter (720px / 5MB)', maxSide: 720, maxMB: 5.0, fps: 24, lossy: 0.95, dither: 0.85 },
      { id: 'hd', name: 'Full HD 1080p (1920px)', maxSide: 1920, maxMB: 0, fps: 24, lossy: 0.9, dither: 0.85 },
      { id: '4k_cap', name: '4K Smart Compress (2160px)', maxSide: 2160, maxMB: 15, fps: 24, lossy: 1.0, dither: 0.8 }
    ],
    DITHER_MODES: {
      anchored_hybrid: 'Anchored Sierra Lite + Blue Noise Hybrid',
      sierra_lite: 'Sierra Lite (High Quality)',
      blue_noise: 'Blue Noise Ordered (Temporal Stable)',
      none: 'No Dithering (Smallest)'
    },
    LOOP_OPTIONS: [
      { value: 0, label: 'Infinite Loop' },
      { value: 1, label: 'Play Once' },
      { value: 3, label: '3 Loops' },
      { value: 5, label: '5 Loops' }
    ]
  });

  scope.GifsLabPresets = Presets;
})(this);
