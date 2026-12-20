(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  const Codec = {
    capabilities: null,

    async detectCapabilities() {
      if (this.capabilities) return this.capabilities;
      const caps = {
        webCodecsVideoEncoder: typeof VideoEncoder !== 'undefined',
        webCodecsVideoDecoder: typeof VideoDecoder !== 'undefined',
        webCodecsAudioEncoder: typeof AudioEncoder !== 'undefined',
        videoFrame: typeof VideoFrame !== 'undefined',
        imageDecoder: typeof ImageDecoder !== 'undefined',
        offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
        opfs: !!(navigator.storage && navigator.storage.getDirectory),
        webShare: !!(navigator.share && navigator.canShare),
        gif89a: true,
        h264Encode: false,
        vp8Encode: false,
        vp9Encode: false,
        mp4Decode: false,
        webmDecode: false
      };

      if (caps.webCodecsVideoEncoder) {
        try {
          const h264 = await VideoEncoder.isConfigSupported({
            codec: 'avc1.42001F', width: 640, height: 360, bitrate: 800000, framerate: 24
          });
          caps.h264Encode = !!(h264 && h264.supported);
        } catch (e) {}
        try {
          const vp8 = await VideoEncoder.isConfigSupported({
            codec: 'vp8', width: 640, height: 360, bitrate: 800000, framerate: 24
          });
          caps.vp8Encode = !!(vp8 && vp8.supported);
        } catch (e) {}
        try {
          const vp9 = await VideoEncoder.isConfigSupported({
            codec: 'vp09.00.10.08', width: 640, height: 360, bitrate: 800000, framerate: 24
          });
          caps.vp9Encode = !!(vp9 && vp9.supported);
        } catch (e) {}
      }

      this.capabilities = caps;
      return caps;
    },

    async pickVideoCodec(format, width, height, bitrate, fps) {
      const fmt = String(format || 'mp4').toLowerCase();
      if (typeof VideoEncoder === 'undefined') return null;

      if (fmt === 'mp4') {
        const codecs = ['avc1.42001F', 'avc1.42E01F', 'avc1.4D401F', 'avc1.64001F'];
        for (const codec of codecs) {
          for (const latencyMode of ['quality', 'realtime']) {
            const config = { codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' }, latencyMode };
            try {
              const s = await VideoEncoder.isConfigSupported(config);
              if (s && s.supported) {
                return { codec, muxCodec: 'avc1', container: 'mp4', mime: 'video/mp4', config };
              }
            } catch (e) {}
          }
        }
        return null;
      }

      const list = [
        { codec: 'vp8', muxCodec: 'V_VP8', container: 'webm', mime: 'video/webm' },
        { codec: 'vp09.00.10.08', muxCodec: 'V_VP9', container: 'webm', mime: 'video/webm' }
      ];
      for (const c of list) {
        for (const latencyMode of ['quality', 'realtime']) {
          const config = { codec: c.codec, width, height, bitrate, framerate: fps, latencyMode };
          try {
            const s = await VideoEncoder.isConfigSupported(config);
            if (s && s.supported) {
              return { codec: c.codec, muxCodec: c.muxCodec, container: c.container, mime: c.mime, config };
            }
          } catch (e) {}
        }
      }
      return null;
    }
  };

  scope.GifsLabCodec = Codec;
})(this);
