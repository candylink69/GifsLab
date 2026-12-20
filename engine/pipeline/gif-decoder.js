(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  /**
   * GIF89a Decoder:
   * - Primary: Browser ImageDecoder API (when available)
   * - Fallback: Pure JS GIF89a parser + LZW decoder + disposal compositor
   */
  const GifDecoder = {
    async decode(blob) {
      if (typeof ImageDecoder !== 'undefined') {
        try {
          return await this._decodeWithImageDecoder(blob);
        } catch (e) {
          // Fall through to pure JS parser
        }
      }
      const buf = await blob.arrayBuffer();
      return this._decodePureJS(new Uint8Array(buf));
    },

    async _decodeWithImageDecoder(blob) {
      const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' });
      await decoder.tracks.ready;
      const track = decoder.tracks.selectedTrack;
      const frameCount = track ? track.frameCount : 1;
      const frames = [];
      let width = 0, height = 0;

      for (let i = 0; i < frameCount; i++) {
        const result = await decoder.decode({ frameIndex: i });
        const vf = result.image;
        width = vf.displayWidth || vf.codedWidth;
        height = vf.displayHeight || vf.codedHeight;
        const durationMs = vf.duration ? vf.duration / 1000 : 100;
        const offscreen = new OffscreenCanvas(width, height);
        const ctx = offscreen.getContext('2d');
        ctx.drawImage(vf, 0, 0);
        const imageData = ctx.getImageData(0, 0, width, height);
        frames.push({
          rgba: imageData.data,
          delayCS: Math.max(C.GIF_MIN_DELAY_CS, Math.round(durationMs / 10)),
          durationMs
        });
        vf.close();
      }
      decoder.close();
      return { width, height, frames, frameCount: frames.length };
    },

    _decodePureJS(bytes) {
      let pos = 0;
      const readU8 = () => bytes[pos++];
      const readU16 = () => { const v = bytes[pos] | (bytes[pos + 1] << 8); pos += 2; return v; };

      const sig = String.fromCharCode(...bytes.slice(0, 6));
      pos = 6;
      if (!sig.startsWith('GIF8')) throw new Error('Invalid GIF signature');

      const width = readU16();
      const height = readU16();
      const packed = readU8();
      const bgIndex = readU8();
      pos++; // aspect

      const hasGCT = !!(packed & 0x80);
      const gctSize = 1 << ((packed & 0x07) + 1);
      let gct = null;
      if (hasGCT) {
        gct = bytes.slice(pos, pos + gctSize * 3);
        pos += gctSize * 3;
      }

      // Composite canvas buffer
      const canvas = new Uint8ClampedArray(width * height * 4);
      // Initialize with background
      for (let i = 0; i < width * height; i++) {
        canvas[i * 4 + 3] = 255;
      }

      const frames = [];
      let gce = { disposal: 0, delayCS: 10, transparentIndex: -1 };
      let savedCanvas = null;

      while (pos < bytes.length) {
        const block = readU8();
        if (block === 0x3B) break; // trailer
        if (block === 0x21) {
          const label = readU8();
          if (label === 0xF9) {
            const size = readU8();
            const gcePacked = readU8();
            const delayCS = readU16();
            const transIdx = readU8();
            pos++; // terminator
            gce = {
              disposal: (gcePacked >> 2) & 0x07,
              transparentIndex: (gcePacked & 0x01) ? transIdx : -1,
              delayCS: Math.max(2, delayCS || 10)
            };
          } else {
            // Skip sub-blocks
            while (true) {
              const sub = readU8();
              if (!sub) break;
              pos += sub;
            }
          }
          continue;
        }

        if (block === 0x2C) {
          // Image Descriptor
          const left = readU16();
          const top = readU16();
          const w = readU16();
          const h = readU16();
          const imgPacked = readU8();
          const hasLCT = !!(imgPacked & 0x80);
          const interlaced = !!(imgPacked & 0x40);
          const lctSize = 1 << ((imgPacked & 0x07) + 1);
          let palette = gct;
          if (hasLCT) {
            palette = bytes.slice(pos, pos + lctSize * 3);
            pos += lctSize * 3;
          }

          const minCodeSize = readU8();
          const lzwData = this._readSubBlocks(bytes, () => readU8(), () => pos, p => { pos = p; });
          const indices = this._lzwDecode(lzwData, minCodeSize, w * h);

          // Save previous state if disposal=3
          if (gce.disposal === 3) {
            savedCanvas = new Uint8ClampedArray(canvas);
          }

          // Draw pixels
          for (let y = 0; y < h; y++) {
            const srcRow = y * w;
            const dstY = top + y;
            if (dstY < 0 || dstY >= height) continue;
            for (let x = 0; x < w; x++) {
              const idx = indices[srcRow + x];
              if (idx === gce.transparentIndex) continue;
              const dstX = left + x;
              if (dstX < 0 || dstX >= width) continue;
              const dstPos = (dstY * width + dstX) * 4;
              const palPos = idx * 3;
              if (palette && palPos + 2 < palette.length) {
                canvas[dstPos] = palette[palPos];
                canvas[dstPos + 1] = palette[palPos + 1];
                canvas[dstPos + 2] = palette[palPos + 2];
                canvas[dstPos + 3] = 255;
              }
            }
          }

          frames.push({
            rgba: new Uint8ClampedArray(canvas),
            delayCS: gce.delayCS,
            durationMs: gce.delayCS * 10
          });

          // Apply disposal for next frame
          if (gce.disposal === 2) {
            // Restore to background
            for (let y = 0; y < h; y++) {
              const dstY = top + y;
              if (dstY < 0 || dstY >= height) continue;
              for (let x = 0; x < w; x++) {
                const dstX = left + x;
                if (dstX < 0 || dstX >= width) continue;
                const dstPos = (dstY * width + dstX) * 4;
                if (gct && bgIndex * 3 + 2 < gct.length) {
                  canvas[dstPos] = gct[bgIndex * 3];
                  canvas[dstPos + 1] = gct[bgIndex * 3 + 1];
                  canvas[dstPos + 2] = gct[bgIndex * 3 + 2];
                } else {
                  canvas[dstPos] = 0; canvas[dstPos + 1] = 0; canvas[dstPos + 2] = 0;
                }
                canvas[dstPos + 3] = 255;
              }
            }
          } else if (gce.disposal === 3 && savedCanvas) {
            canvas.set(savedCanvas);
          }
        }
      }

      return { width, height, frames, frameCount: frames.length };
    },

    _readSubBlocks(bytes, readU8, getPos, setPos) {
      const chunks = [];
      while (true) {
        const len = readU8();
        if (!len) break;
        const start = getPos();
        chunks.push(bytes.subarray(start, start + len));
        setPos(start + len);
      }
      const total = chunks.reduce((a, c) => a + c.length, 0);
      const out = new Uint8Array(total);
      let o = 0;
      for (const c of chunks) { out.set(c, o); o += c.length; }
      return out;
    },

    _lzwDecode(data, minCodeSize, pixelCount) {
      const clearCode = 1 << minCodeSize;
      const eoiCode = clearCode + 1;
      let codeSize = minCodeSize + 1;
      let nextCode = eoiCode + 1;
      const dict = [];
      for (let i = 0; i < clearCode; i++) dict[i] = [i];
      dict[clearCode] = [];
      dict[eoiCode] = [];

      const out = new Uint8Array(pixelCount);
      let outPos = 0;
      let bitPos = 0;
      const totalBits = data.length * 8;

      const readCode = () => {
        if (bitPos + codeSize > totalBits) return eoiCode;
        let code = 0;
        for (let i = 0; i < codeSize; i++) {
          const byteIdx = (bitPos + i) >> 3;
          const bitIdx = (bitPos + i) & 7;
          if (data[byteIdx] & (1 << bitIdx)) code |= (1 << i);
        }
        bitPos += codeSize;
        return code;
      };

      let prev = null;
      while (outPos < pixelCount) {
        const code = readCode();
        if (code === clearCode) {
          dict.length = eoiCode + 1;
          nextCode = eoiCode + 1;
          codeSize = minCodeSize + 1;
          prev = null;
          continue;
        }
        if (code === eoiCode) break;

        let entry;
        if (code < dict.length && dict[code]) {
          entry = dict[code];
        } else if (code === nextCode && prev) {
          entry = prev.concat(prev[0]);
        } else {
          break;
        }

        for (let i = 0; i < entry.length && outPos < pixelCount; i++) {
          out[outPos++] = entry[i];
        }

        if (prev && nextCode < 4096) {
          dict[nextCode++] = prev.concat(entry[0]);
          if (nextCode > (1 << codeSize) - 1 && codeSize < 12) codeSize++;
        }
        prev = entry;
      }
      return out;
    }
  };

  scope.GifsLabGifDecoder = GifDecoder;
})(this);
