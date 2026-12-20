(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  /**
   * MP4 / WebM Muxer for GIF -> Video conversion:
   * - MP4 (ISO BMFF) with H.264 (avc1/avcC) + optional AAC audio
   * - WebM (EBML) with VP8/VP9 + optional Opus audio
   */
  class VideoMuxer {
    constructor(options = {}) {
      this.container = (options.container || 'mp4').toLowerCase();
      this.width = Math.max(2, Math.round(options.width || 320));
      this.height = Math.max(2, Math.round(options.height || 180));
      this.fps = Number(options.fps) || C.DEFAULT_VIDEO_FPS;
      this.avcC = options.avcC || null;
      this.videoSamples = [];
      this.audioSamples = [];
    }

    addVideoChunk(chunk, meta = {}) {
      const data = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk.buffer || chunk);
      this.videoSamples.push({
        data,
        timestampUs: Math.round((meta.timestampUs != null ? meta.timestampUs : (meta.relativeMs || 0) * 1000)),
        durationUs: Math.round((meta.durationUs || (1e6 / this.fps))),
        isKey: !!meta.isKey
      });
      if (meta.decoderConfig && meta.decoderConfig.description) {
        this.avcC = meta.decoderConfig.description;
      }
    }

    addAudioChunk(chunk, meta = {}) {
      const data = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk.buffer || chunk);
      this.audioSamples.push({
        data,
        timestampUs: Math.round(meta.timestampUs || 0),
        durationUs: Math.round(meta.durationUs || 21333),
        isKey: meta.isKey !== false
      });
    }

    finalize(durationMs) {
      if (this.container === 'webm') return this._finalizeWebM(durationMs);
      return this._finalizeMP4(durationMs);
    }

    // ---------- MP4 (ISO BMFF) Muxer ----------
    _finalizeMP4(durationMs) {
      const te = new TextEncoder();
      const u16 = v => new Uint8Array([(v >> 8) & 255, v & 255]);
      const u32 = v => { v = Math.max(0, v) >>> 0; return new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]); };
      const str = s => te.encode(s);
      const concat = arrs => {
        const total = arrs.reduce((a, c) => a + c.length, 0);
        const out = new Uint8Array(total);
        let o = 0;
        for (const c of arrs) { out.set(c, o); o += c.length; }
        return out;
      };
      const box = (type, ...children) => {
        const payload = concat(children.filter(Boolean));
        const t = typeof type === 'string' ? str(type).slice(0, 4) : type;
        return concat([u32(8 + payload.length), t, payload]);
      };
      const fullbox = (type, version, flags, ...children) => {
        return box(type, u32(((version & 255) << 24) | (flags & 0xFFFFFF)), ...children);
      };

      const MATRIX = concat([
        u32(0x00010000), u32(0), u32(0),
        u32(0), u32(0x00010000), u32(0),
        u32(0), u32(0), u32(0x40000000)
      ]);

      if (!this.videoSamples.length) throw new Error('No video samples to mux');
      const samples = this.videoSamples.slice().sort((a, b) => a.timestampUs - b.timestampUs);
      const baseTs = samples[0].timestampUs;
      for (const s of samples) s.ts = Math.max(0, s.timestampUs - baseTs);

      const n = samples.length;
      const frameDurUs = Math.max(1000, Math.round(1e6 / this.fps));
      const declaredUs = Math.round((Number(durationMs) || (n * 1000 / this.fps)) * 1000);
      const deltas = new Uint32Array(n);

      for (let i = 0; i < n; i++) {
        if (i < n - 1) {
          let d = samples[i + 1].ts - samples[i].ts;
          if (d <= 0) d = frameDurUs;
          deltas[i] = Math.max(1, d);
        } else {
          let d = declaredUs > samples[i].ts ? (declaredUs - samples[i].ts) : frameDurUs;
          if (d <= 0) d = frameDurUs;
          deltas[i] = Math.max(1, d);
        }
      }

      let totalVideoUs = 0;
      for (let i = 0; i < n; i++) totalVideoUs += deltas[i];
      const totalUs = Math.max(declaredUs, totalVideoUs);

      // stts runs
      const sttsEntries = [];
      let runCount = 1, runDelta = deltas[0];
      for (let i = 1; i < n; i++) {
        if (deltas[i] === runDelta) runCount++;
        else { sttsEntries.push([runCount, runDelta]); runCount = 1; runDelta = deltas[i]; }
      }
      sttsEntries.push([runCount, runDelta]);

      const syncSamples = [];
      for (let i = 0; i < n; i++) if (samples[i].isKey) syncSamples.push(i + 1);
      if (!syncSamples.length || syncSamples[0] !== 1) syncSamples.unshift(1);

      const avcC = this.avcC || new Uint8Array([1, 0x42, 0x00, 0x1F, 0xFF, 0xE1, 0x00, 0x04, 0x67, 0x42, 0x00, 0x1F, 0x01, 0x00, 0x04, 0x68, 0xCE, 0x3C, 0x80]);

      const makeVideoTrak = (chunkOffset) => {
        const avc1 = box('avc1',
          new Uint8Array(6), u16(1), u16(0), u16(0), u32(0), u32(0), u32(0),
          u16(this.width), u16(this.height),
          u32(0x00480000), u32(0x00480000), u32(0), u16(1),
          new Uint8Array(32), u16(0x0018), new Uint8Array([0xFF, 0xFF]),
          box('avcC', avcC)
        );
        const stsd = fullbox('stsd', 0, 0, u32(1), avc1);
        const stts = fullbox('stts', 0, 0, concat([
          u32(sttsEntries.length),
          ...sttsEntries.map(([c, d]) => concat([u32(c), u32(d)]))
        ]));
        const stss = fullbox('stss', 0, 0, concat([u32(syncSamples.length), ...syncSamples.map(s => u32(s))]));
        const stsc = fullbox('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1));
        const stsz = fullbox('stsz', 0, 0, concat([u32(0), u32(n), ...samples.map(s => u32(s.data.length))]));
        const stco = fullbox('stco', 0, 0, u32(1), u32(chunkOffset));
        const stbl = box('stbl', stsd, stts, stss, stsc, stsz, stco);
        const vmhd = fullbox('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0));
        const url = fullbox('url ', 0, 1);
        const dref = fullbox('dref', 0, 0, u32(1), url);
        const dinf = box('dinf', dref);
        const minf = box('minf', vmhd, dinf, stbl);
        const mdhd = fullbox('mdhd', 0, 0, u32(0), u32(0), u32(1000000), u32(totalUs), u16(0x55C4), u16(0));
        const hdlr = fullbox('hdlr', 0, 0, u32(0), str('vide'), u32(0), u32(0), u32(0), str('VideoHandler\0'));
        const mdia = box('mdia', mdhd, hdlr, minf);
        const movieDuration = Math.max(1, Math.round(totalUs / 1000));
        const tkhd = fullbox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(movieDuration), u32(0), u32(0),
          u16(0), u16(0), u16(0), u16(0), MATRIX, u32(this.width << 16), u32(this.height << 16));
        return box('trak', tkhd, mdia);
      };

      const movieDuration = Math.max(1, Math.round(totalUs / 1000));
      const makeMoov = (chunkOffset) => {
        const traks = [makeVideoTrak(chunkOffset)];
        const mvhd = fullbox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDuration),
          u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIX,
          u32(0), u32(0), u32(0), u32(0), u32(0), u32(0), u32(1 + traks.length));
        return box('moov', mvhd, ...traks);
      };

      const ftyp = box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'));
      const moovPlaceholder = makeMoov(0);
      const mdatOffset = ftyp.length + moovPlaceholder.length + 8;
      const moov = makeMoov(mdatOffset);
      const mdat = box('mdat', concat(samples.map(s => s.data)));

      return new Blob([ftyp, moov, mdat], { type: 'video/mp4' });
    }

    // ---------- Minimal WebM (EBML) Muxer ----------
    _finalizeWebM(durationMs) {
      if (!this.videoSamples.length) throw new Error('No video samples to mux');
      // Simple EBML writer with Cluster SimpleBlocks
      const vintSize = (len) => {
        if (len < 127) return new Uint8Array([0x80 | len]);
        return new Uint8Array([0x40 | ((len >> 8) & 0x3F), len & 0xFF]);
      };
      const el = (idBytes, payload) => {
        const size = vintSize(payload.length);
        const out = new Uint8Array(idBytes.length + size.length + payload.length);
        out.set(idBytes, 0);
        out.set(size, idBytes.length);
        out.set(payload, idBytes.length + size.length);
        return out;
      };
      const concat = arrs => {
        const total = arrs.reduce((a, c) => a + c.length, 0);
        const out = new Uint8Array(total);
        let o = 0;
        for (const c of arrs) { out.set(c, o); o += c.length; }
        return out;
      };
      const uintBytes = (v) => {
        const bytes = [];
        let n = v;
        do { bytes.unshift(n & 0xFF); n = Math.floor(n / 256); } while (n > 0);
        return new Uint8Array(bytes);
      };
      const floatBytes = (v) => {
        const b = new Uint8Array(8);
        new DataView(b.buffer).setFloat64(0, v);
        return b;
      };
      const strBytes = s => new TextEncoder().encode(s);

      // EBML Header
      const ebmlHeader = el([0x1A, 0x45, 0xDF, 0xA3], concat([
        el([0x42, 0x86], uintBytes(1)), // EBMLVersion
        el([0x42, 0xF7], uintBytes(1)), // EBMLReadVersion
        el([0x42, 0xF2], uintBytes(4)), // EBMLMaxIDLength
        el([0x42, 0xF3], uintBytes(8)), // EBMLMaxSizeLength
        el([0x42, 0x82], strBytes('webm')),
        el([0x42, 0x87], uintBytes(4)),
        el([0x42, 0x85], uintBytes(2))
      ]));

      // Segment Info
      const durationSec = (durationMs || 0) / 1000;
      const info = el([0x15, 0x49, 0xA9, 0x66], concat([
        el([0x2A, 0xD7, 0xB1], uintBytes(1000000)),
        el([0x44, 0x89], floatBytes(durationSec)),
        el([0x4D, 0x80], strBytes('GifsLab')),
        el([0x57, 0x41], strBytes('GifsLab'))
      ]));

      // Tracks
      const videoTrack = el([0xAE], concat([
        el([0xD7], uintBytes(1)), // TrackNumber
        el([0x73, 0xC5], uintBytes(1)), // TrackUID
        el([0x83], uintBytes(1)), // TrackType video
        el([0x86], strBytes('V_VP8')),
        el([0xE0], concat([
          el([0xB0], uintBytes(this.width)),
          el([0xBA], uintBytes(this.height))
        ]))
      ]));
      const tracks = el([0x16, 0x54, 0xAE, 0x6B], videoTrack);

      // Cluster
      const blockPayloads = [];
      let prevMs = 0;
      for (let i = 0; i < this.videoSamples.length; i++) {
        const s = this.videoSamples[i];
        const relMs = Math.max(0, Math.round((s.timestampUs / 1000) - prevMs));
        if (i === 0) prevMs = Math.round(s.timestampUs / 1000);
        const trackNum = new Uint8Array([0x81]);
        const timecode = new Uint8Array([(relMs >> 8) & 0xFF, relMs & 0xFF]);
        const flags = new Uint8Array([s.isKey ? 0x80 : 0x00]);
        const payload = concat([trackNum, timecode, flags, s.data]);
        blockPayloads.push(el([0xA3], payload)); // SimpleBlock
      }
      const cluster = el([0x1F, 0x43, 0xB6, 0x75], concat([
        el([0xE7], uintBytes(0)),
        ...blockPayloads
      ]));

      const segmentPayload = concat([info, tracks, cluster]);
      const segment = el([0x18, 0x53, 0x80, 0x67], segmentPayload);
      return new Blob([ebmlHeader, segment], { type: 'video/webm' });
    }
  }

  scope.GifsLabVideoMuxer = VideoMuxer;
})(this);
