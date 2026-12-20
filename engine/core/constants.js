(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  scope.GifsLab = scope.GifsLab || {};

  const Constants = Object.freeze({
    APP_NAME: 'GifsLab',
    ENGINE_VERSION: '2.0.0',

    // GIF89a caps
    GIF_MAX_COLORS: 256,
    GIF_TRANSPARENT_INDEX: 255,
    GIF_MAX_LZW_CODE: 4095,
    GIF_LOOP_INFINITE: 0,
    GIF_MIN_DELAY_CS: 2, // 20ms minimum in browsers

    // Spatiotemporal tile delta
    TILE_SIZE: 16,
    MACROBLOCK_SIZE: 32,
    DELTA_CIELAB_THRESHOLD_DEFAULT: 5.5,
    EXACT_DUPLICATE_THRESHOLD: 0.0,

    // Disposal methods
    DISPOSAL_UNSPECIFIED: 0,
    DISPOSAL_KEEP: 1,
    DISPOSAL_BACKGROUND: 2,
    DISPOSAL_PREVIOUS: 3,

    // Palette & dithering
    PALETTE_SAMPLE_FRAMES: 20,
    PALETTE_KMEANS_ITERATIONS: 12,
    PALETTE_AQ_WEIGHT: 2.5,
    DITHER_STRENGTH_DEFAULT: 0.85,
    BLUE_NOISE_SIZE: 64,

    // Workers & scheduling
    WORKER_COUNT_DEFAULT: 6,
    TILE_DIFF_WORKERS: 2,
    QUANT_DITHER_WORKERS: 2,
    LZW_WORKERS: 1,
    DECODE_WORKERS: 1,

    // Memory guard
    MAX_PIXEL_BUDGET: 300 * 1000 * 1000, // ~300MP total processed pixels guard
    MAX_FRAME_CACHE_BYTES: 240 * 1024 * 1024,
    SCRATCH_CANVAS_POOL_SIZE: 3,

    // Audio/Video
    DEFAULT_VIDEO_FPS: 24,
    AUDIO_SAMPLE_RATE: 48000,
    AUDIO_BITRATE: 128000,

    // Storage / PHP bridge
    PHP_BASE_URL: 'http://127.0.0.1:57249',
    GALLERY_FOLDER: 'Movies/GifsLab',
    IDB_NAME: 'GifsLabDB',
    IDB_VERSION: 2,
    OPFS_ROOT: 'gifslab_temp',

    // Limits
    MAX_CLIP_DURATION_SEC: 120,
    MAX_IMAGES_GIF: 300,
    MAX_CAMERA_FPS: 30
  });

  scope.GifsLabEngineConstants = Constants;
  if (typeof module !== 'undefined' && module.exports) module.exports = Constants;
})(this);
