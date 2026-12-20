GifStudio/
├── index.html              # Clean UI (Home, Workspace/Trim+Editor, Library)
├── style.css               # Dark neon/modern theme
├── favicon.png
├── app.js                  # Nav, History, Modals, Toast, WakeLock, Share/Gallery
├── db.js                   # EngineDB bridge (Folders + Previews)
├── download.js             # Gallery/Download bridge (PHP + WebView + fallback)
├── ui/
│   ├── home.js             # 4 main cards + tools
│   ├── trim-timeline.js    # Zoomable filmstrip, frame-accurate handles, loop preview
│   ├── editor.js           # Post-selection edit tools (cut/crop/zoom/color/speed)
│   ├── library.js          # Folder/preview management
│   ├── camera.js           # Camera → GIF
│   └── gif-to-video.js     # GIF → MP4/WebM
│
├── engine/
│   ├── engine.js           # Facade + 6-worker orchestrator
│   ├── core/
│   │   ├── constants.js
│   │   ├── codec.js        # WebCodecs + GIF89a caps
│   │   ├── palette.js      # OKLab/CIELAB, K-Means++, Zeng reorder, temporal lock
│   │   ├── dither.js       # Anchored Sierra Lite / Blue-noise hybrid
│   │   └── scheduler.js    # Ordered parallel runner (5-6 workers)
│   ├── workers/
│   │   ├── decode-worker.js
│   │   ├── tile-diff-worker.js   # (x2 parallel)
│   │   ├── quant-dither-worker.js # (x2 parallel)
│   │   └── gif-lzw-worker.js     # Continuous LZW + GIF89a writer
│   ├── pipeline/
│   │   ├── timeline.js     # Frame timestamps + centisecond error diffusion
│   │   ├── delta-analyzer.js # Sub-rect + transparent skip + disposal
│   │   ├── lzw-continuous.js # Deferred clear code + lossy neighbor
│   │   ├── gif-writer.js   # GIF89a muxer (loop=0)
│   │   ├── gif-decoder.js  # GIF → frames (editor/compress/GIF→Video)
│   │   ├── mp4-muxer.js / webm-muxer.js # (GIF → Video ke liye reuse)
│   │   └── frame-store.js  # OPFS/IDB temp storage
│   ├── storage/
│   │   ├── idb-engine.js
│   │   ├── opfs-engine.js
│   │   └── php-bridge.js
│   └── utils/
│       ├── time.js
│       ├── bitrate.js
│       ├── color.js        # sRGB <-> OKLab/CIELAB
│       └── event-bus.js
│
└── server/                 # PHP save-to-gallery (HopWeb compatible)
    ├── save.php
    ├── check.php
    └── manifest.json


    GifsLab/
├── index.html                  # Clean UI shell (Home, Workspace, Library)
├── style.css                   # Dark neon theme + responsive
├── app.js                      # Nav, history, modals, toast, wake lock, share, PWA hooks
├── download.js                 # Gallery/Download bridge (PHP + WebView + fallback)
├── db.js                       # EngineDB bridge
│
├── ui/
│   ├── home.js                 # 4 main cards + tools row (no duplicate clutter)
│   ├── workspace.js            # Media select ke baad editor shell + tool tabs
│   ├── trim-timeline.js        # Zoomable filmstrip, frame-accurate handles, loop preview
│   ├── editor.js               # Post-selection edit tools (cut/crop/zoom/color/speed)
│   ├── editor-tools.js         # Frame ops, transforms, filters, overlays, redaction
│   ├── library.js              # Custom folders, search, batch export, backup
│   ├── camera.js               # Camera → GIF (FPS control, countdown)
│   ├── gif-to-video.js         # GIF → MP4/WebM + optional audio
│   ├── compress.js             # Target-size / palette optimizer UI
│   └── images-to-gif.js        # Image sequence → GIF / GIF → Images
│
├── engine/
│   ├── engine.js               # Facade + worker orchestrator + cancellation + progress
│   ├── core/
│   │   ├── constants.js        # GIF89a caps, limits, presets
│   │   ├── codec.js            # WebCodecs + GIF89a capability detection
│   │   ├── palette.js          # OKLab/CIELAB, K-Means++, AQ weighting, Zeng reorder
│   │   ├── dither.js           # Anchored Sierra Lite / Blue-noise hybrid
│   │   ├── disposal.js         # Disposal state machine + sub-rect optimizer
│   │   ├── scheduler.js        # Ordered parallel runner (5–6 workers, backpressure)
│   │   └── memory-guard.js     # Pixel budget, scratch canvas pool, cleanup
│   ├── workers/
│   │   ├── decode-worker.js    # WebCodecs VideoDecoder + demux (mediabunny)
│   │   ├── tile-diff-worker.js # (x2 parallel) CIELAB delta + dirty tiles
│   │   ├── quant-dither-worker.js # (x2 parallel) palette map + dither
│   │   └── gif-lzw-worker.js   # Continuous LZW + lossy neighbor + GIF89a writer
│   ├── pipeline/
│   │   ├── timeline.js         # Frame timestamps + centisecond error diffusion
│   │   ├── delta-analyzer.js   # Sub-rect + transparent skip + exact-duplicate → 1×1
│   │   ├── lzw-continuous.js   # Deferred clear code + Zeng + fuzzy neighbor
│   │   ├── gif-writer.js       # GIF89a muxer (loop=0, GCT/LCT optimization)
│   │   ├── gif-decoder.js      # GIF → frames (ImageDecoder + fallback parser)
│   │   ├── video-muxer.js      # MP4/WebM muxing (video + optional audio)
│   │   ├── audio-encoder.js    # WebCodecs AudioEncoder (AAC/Opus)
│   │   ├── frame-store.js      # OPFS/IDB temp storage
│   │   └── wasm-bridge.js      # Optional WASM core loader (high-end mode)
│   ├── storage/
│   │   ├── idb-engine.js       # Folders + preview metadata
│   │   ├── opfs-engine.js      # Large temp files
│   │   └── php-bridge.js       # Save to Gallery (Movies/GifsLab/)
│   └── utils/
│       ├── time.js             # mm:ss / frame math
│       ├── color.js            # sRGB ↔ OKLab/CIELAB
│       ├── bitrate.js
│       ├── logger.js
│       ├── event-bus.js
│       └── presets.js          # Platform size presets (Discord/Telegram/X/etc.)
│
├── server/                     # PHP gallery bridge (optional)
│   ├── save.php
│   ├── check.php
│   └── manifest.json
│
└── sw.js                       # PWA offline cache (optional, progressive enhancement)
