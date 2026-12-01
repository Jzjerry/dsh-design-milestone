/**
 * Zero-dependency pure-JS GIF89a + 12-bit LZW encoder with theme-seeded
 * palette quantization and dirty-rect frame cropping.
 */

function parseSeedRgb(color) {
  if (!color || typeof color !== 'string') return null;
  const c = color.trim();
  if (c[0] === '#') {
    const hex = c.length === 4 ? c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c.slice(1, 7);
    if (hex.length !== 6) return null;
    const n = parseInt(hex, 16);
    if (!Number.isFinite(n)) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = c.match(/rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)/);
  return m ? [Math.round(Number(m[1])), Math.round(Number(m[2])), Math.round(Number(m[3]))] : null;
}

/**
 * Build a 256-entry RGB palette (Uint8Array of 768 bytes) seeded with exact
 * theme/chart colors and completed with top RGB555 popularity buckets.
 */
export function buildPalette(rgbaFrames, seedColors = []) {
  const palette = new Uint8Array(256 * 3);
  const seen = new Set();
  let count = 0;

  const pushColor = (r, g, b) => {
    if (count >= 256) return;
    const key = (r << 16) | (g << 8) | b;
    if (seen.has(key)) return;
    seen.add(key);
    palette[count * 3] = r;
    palette[count * 3 + 1] = g;
    palette[count * 3 + 2] = b;
    count++;
  };

  for (const c of seedColors) {
    const rgb = parseSeedRgb(c);
    if (rgb) pushColor(rgb[0], rgb[1], rgb[2]);
  }

  // Sample up to 6 spread keyframes into RGB555 buckets with true RGB averages.
  const buckets = new Uint32Array(32768);
  const sumR = new Uint32Array(32768);
  const sumG = new Uint32Array(32768);
  const sumB = new Uint32Array(32768);
  const stride = Math.max(1, Math.floor(rgbaFrames.length / 6));
  for (let f = 0; f < rgbaFrames.length; f += stride) {
    const data = rgbaFrames[f];
    for (let i = 0; i < data.length; i += 8) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      buckets[key]++;
      sumR[key] += r;
      sumG[key] += g;
      sumB[key] += b;
    }
  }
  // Also always include the final frame so finale summary hues are crisp.
  if (rgbaFrames.length > 1) {
    const last = rgbaFrames[rgbaFrames.length - 1];
    for (let i = 0; i < last.length; i += 8) {
      const r = last[i], g = last[i + 1], b = last[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      buckets[key]++;
      sumR[key] += r;
      sumG[key] += g;
      sumB[key] += b;
    }
  }

  const ranked = [];
  for (let k = 0; k < 32768; k++) {
    if (buckets[k] > 0) ranked.push(k);
  }
  ranked.sort((a, b) => buckets[b] - buckets[a]);
  for (let i = 0; i < ranked.length && count < 256; i++) {
    const k = ranked[i];
    const n = buckets[k];
    pushColor(Math.round(sumR[k] / n), Math.round(sumG[k] / n), Math.round(sumB[k] / n));
  }
  return { palette, used: Math.max(2, count) };
}

function mapFrameToIndices(rgba, palette, used, lut) {
  const n = rgba.length >>> 2;
  const out = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let idx = lut[key];
    if (idx === 0) {
      let best = 0, bestD = 1e9;
      for (let c = 0; c < used; c++) {
        const dr = r - palette[c * 3];
        const dg = g - palette[c * 3 + 1];
        const db = b - palette[c * 3 + 2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; best = c; if (d === 0) break; }
      }
      idx = best + 1;
      lut[key] = idx;
    }
    out[i] = idx - 1;
  }
  return out;
}

/** 12-bit variable-width LZW encoder (minCodeSize = 8) returning GIF sub-blocks. */
function lzwEncode(indices) {
  const out = [];
  const block = new Uint8Array(256);
  let blockLen = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const flushBlock = () => {
    if (blockLen === 0) return;
    out.push(blockLen);
    for (let i = 0; i < blockLen; i++) out.push(block[i]);
    blockLen = 0;
  };

  const emitCode = (code, size) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      block[blockLen++] = bitBuf & 0xFF;
      if (blockLen === 255) flushBlock();
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  const TABLE_SIZE = 8192;
  const HASH_MASK = TABLE_SIZE - 1;
  const keys = new Int32Array(TABLE_SIZE).fill(-1);
  const vals = new Int16Array(TABLE_SIZE);

  const CLEAR = 256;
  const EOI = 257;
  let nextCode = 258;
  let codeSize = 9;

  const reset = () => {
    keys.fill(-1);
    nextCode = 258;
    codeSize = 9;
  };

  emitCode(CLEAR, codeSize);
  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const suffix = indices[i];
      const combined = (prefix << 8) | suffix;
      let slot = ((combined * 2654435761) >>> 19) & HASH_MASK;
      let found = -1;
      while (keys[slot] !== -1) {
        if (keys[slot] === combined) { found = vals[slot]; break; }
        slot = (slot + 1) & HASH_MASK;
      }
      if (found !== -1) {
        prefix = found;
      } else {
        emitCode(prefix, codeSize);
        if (nextCode < 4096) {
          keys[slot] = combined;
          vals[slot] = nextCode++;
          if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
        } else {
          emitCode(CLEAR, codeSize);
          reset();
        }
        prefix = suffix;
      }
    }
    emitCode(prefix, codeSize);
  }
  emitCode(EOI, codeSize);
  if (bitCount > 0) {
    block[blockLen++] = bitBuf & 0xFF;
  }
  flushBlock();
  out.push(0); // block terminator
  return out;
}

function pushU16(arr, val) {
  arr.push(val & 0xFF, (val >> 8) & 0xFF);
}

/**
 * Encode RGBA frames (`{ rgba: Uint8ClampedArray, delayCs: number }[]`) into
 * a complete looping GIF89a `Uint8Array`.
 */
export function encodeGifBytes({ width, height, frames, seedColors = [] }) {
  if (!frames.length) throw new Error('encodeGifBytes requires at least one frame');
  const { palette, used } = buildPalette(frames.map((f) => f.rgba), seedColors);
  const lut = new Uint16Array(32768);
  const indexed = frames.map((f) => ({
    pixels: mapFrameToIndices(f.rgba, palette, used, lut),
    delayCs: Math.max(2, Math.round(f.delayCs || 5)),
  }));

  // Collapse identical consecutive frames by merging their delays.
  const merged = [];
  for (const frame of indexed) {
    const prev = merged[merged.length - 1];
    if (prev) {
      let same = true;
      for (let i = 0; i < frame.pixels.length; i++) {
        if (frame.pixels[i] !== prev.pixels[i]) { same = false; break; }
      }
      if (same) { prev.delayCs = Math.min(65535, prev.delayCs + frame.delayCs); continue; }
    }
    merged.push({ pixels: frame.pixels, delayCs: frame.delayCs });
  }

  const out = [];
  // Header: GIF89a
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
  // Logical Screen Descriptor (256-color Global Color Table)
  pushU16(out, width);
  pushU16(out, height);
  out.push(0xF7, 0x00, 0x00);
  // Global Color Table (768 bytes)
  for (let i = 0; i < 768; i++) out.push(palette[i]);
  // NETSCAPE2.0 infinite loop extension
  out.push(0x21, 0xFF, 0x0B,
    0x4E, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2E, 0x30,
    0x03, 0x01, 0x00, 0x00, 0x00);

  let prevPixels = null;
  for (let f = 0; f < merged.length; f++) {
    const { pixels, delayCs } = merged[f];
    let left = 0, top = 0, w = width, h = height;
    let subPixels = pixels;
    if (prevPixels) {
      let minX = width, minY = height, maxX = -1, maxY = -1;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (pixels[row + x] !== prevPixels[row + x]) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= minX && maxY >= minY) {
        left = minX; top = minY; w = maxX - minX + 1; h = maxY - minY + 1;
        if (w !== width || h !== height) {
          subPixels = new Uint8Array(w * h);
          for (let y = 0; y < h; y++) {
            subPixels.set(pixels.subarray((top + y) * width + left, (top + y) * width + left + w), y * w);
          }
        }
      }
    }
    prevPixels = pixels;

    // Graphic Control Extension (disposal = 1: keep previous pixels under dirty rect)
    out.push(0x21, 0xF9, 0x04, 0x04);
    pushU16(out, delayCs);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2C);
    pushU16(out, left);
    pushU16(out, top);
    pushU16(out, w);
    pushU16(out, h);
    out.push(0x00);

    // LZW data (minCodeSize = 8)
    out.push(8);
    const lzw = lzwEncode(subPixels);
    for (let i = 0; i < lzw.length; i++) out.push(lzw[i]);
  }

  out.push(0x3B); // GIF Trailer
  return new Uint8Array(out);
}

/**
 * Sample variable-delay timestamps from a timeline so smooth travel runs at
 * ~16–18 fps while holds/finale stay compact via longer per-frame GIF delays.
 */
export function sampleGifSchedule(timeline) {
  const segs = timeline.segments || [];
  const schedule = [];
  for (const seg of segs) {
    const span = Math.max(1, seg.end - seg.start);
    if (seg.type === 'intro') {
      schedule.push({ timeMs: seg.start, delayCs: Math.max(6, Math.round(span / 10)) });
    } else if (seg.type === 'travel') {
      const steps = Math.max(2, Math.min(5, Math.round(span / 55)));
      const stepMs = span / steps;
      const delayCs = Math.max(3, Math.round(stepMs / 10));
      for (let k = 1; k <= steps; k++) {
        schedule.push({ timeMs: seg.start + stepMs * k, delayCs });
      }
    } else if (seg.type === 'hold') {
      // 4 animated pulse frames + 1 longer resting frame
      const animMs = Math.min(280, span * 0.5);
      const restMs = Math.max(80, span - animMs);
      for (let k = 1; k <= 4; k++) {
        schedule.push({ timeMs: seg.start + (animMs * k) / 4, delayCs: Math.max(4, Math.round(animMs / 40)) });
      }
      schedule.push({ timeMs: seg.end - 1, delayCs: Math.max(8, Math.round(restMs / 10)) });
    } else if (seg.type === 'finale') {
      schedule.push({ timeMs: seg.start + 120, delayCs: 12 });
      schedule.push({ timeMs: seg.end, delayCs: Math.max(120, Math.round((span - 120) / 10)) });
    }
  }
  return schedule.length ? schedule : [{ timeMs: 0, delayCs: 100 }];
}

/**
 * Capture frames from an offscreen canvas in async chunks and return a GIF Blob.
 */
export async function renderGifBlob({ scene, runtime, width = 640, height = 400, captions = true, onProgress, signal }) {
  const timeline = runtime.buildTimeline(scene, { captions });
  const schedule = sampleGifSchedule(timeline);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const frames = [];
  const total = schedule.length;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    runtime.renderAnimFrame(ctx, scene, timeline, schedule[i].timeMs, { width, height, captions });
    const rgba = ctx.getImageData(0, 0, width, height).data;
    frames.push({ rgba: new Uint8ClampedArray(rgba), delayCs: schedule[i].delayCs });
    if (i % 4 === 0 || i === total - 1) {
      onProgress?.(i + 1, total);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const pal = scene.palette || {};
  const seedColors = [
    pal.base, pal.surface, pal.ink, pal.muted, pal.grid, pal.trace, pal.point,
    pal.accent, pal.accent2, pal.cursor, pal.good, pal.bad, pal.highlight,
    '#04160d', '#0a2d1b', '#3dff8f', '#ffc53d', '#47d7ff', '#eafff3', '#ff5468',
    '#f7f1df', '#fffef9', '#1f2d5a', '#1f43b0', '#c7303a', '#ffe14d', '#1f7a46',
    '#0b0e11', '#131722', '#1e222d', '#26a69a', '#ef5350', '#f0b90b', '#d1d4dc', '#787b86',
  ];
  const bytes = encodeGifBytes({ width, height, frames, seedColors });
  return new Blob([bytes], { type: 'image/gif' });
}
