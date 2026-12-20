(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  /**
   * Optional audio track encoder for GIF -> Video:
   * - Uses WebCodecs AudioEncoder (AAC/Opus) when available
   * - Decodes audio file/blob via AudioContext.decodeAudioData
   */
  const AudioEncoderBridge = {
    async encodeFromBlob(audioBlob, options = {}) {
      if (!audioBlob) return null;
      const format = options.format || 'aac';
      const targetCodec = format === 'opus' ? 'opus' : 'mp4a.40.2';
      const sampleRate = options.sampleRate || C.AUDIO_SAMPLE_RATE;

      const audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate });
      const arrayBuf = await audioBlob.arrayBuffer();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuf);
      const durationSec = audioBuffer.duration;
      const numChannels = Math.min(2, audioBuffer.numberOfChannels);
      const channelData = [];
      for (let ch = 0; ch < numChannels; ch++) {
        channelData.push(audioBuffer.getChannelData(ch));
      }
      await audioCtx.close();

      if (typeof AudioEncoder === 'undefined') {
        return { pcm: channelData, sampleRate, numChannels, durationSec, encoded: false };
      }

      const config = {
        codec: targetCodec,
        sampleRate,
        numberOfChannels: numChannels,
        bitrate: options.bitrate || C.AUDIO_BITRATE
      };

      let supported = false;
      try {
        const res = await AudioEncoder.isConfigSupported(config);
        supported = !!(res && res.supported);
      } catch (e) {}
      if (!supported) {
        return { pcm: channelData, sampleRate, numChannels, durationSec, encoded: false };
      }

      const chunks = [];
      const encoder = new AudioEncoder({
        output: (chunk, meta) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          chunks.push({ data, timestampUs: chunk.timestamp, durationUs: chunk.duration, isKey: true });
        },
        error: (e) => console.warn('[AudioEncoder]', e)
      });
      encoder.configure(config);

      // Feed interleaved or planar AudioData in chunks
      const frameSize = 1024;
      const totalFrames = Math.floor(audioBuffer.length);
      for (let offset = 0; offset < totalFrames; offset += frameSize) {
        const count = Math.min(frameSize, totalFrames - offset);
        const interleaved = new Float32Array(count * numChannels);
        for (let i = 0; i < count; i++) {
          for (let ch = 0; ch < numChannels; ch++) {
            interleaved[i * numChannels + ch] = channelData[ch][offset + i] || 0;
          }
        }
        const audioData = new AudioData({
          format: 'f32',
          sampleRate,
          numberOfFrames: count,
          numberOfChannels: numChannels,
          timestamp: Math.round((offset / sampleRate) * 1e6),
          data: interleaved
        });
        encoder.encode(audioData);
        audioData.close();
      }
      await encoder.flush();
      encoder.close();
      return { chunks, sampleRate, numChannels, durationSec, encoded: true };
    }
  };

  scope.GifsLabAudioEncoder = AudioEncoderBridge;
})(this);
