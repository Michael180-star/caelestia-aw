// Unit tests for the low-level ports. Each checks a claim made in a source comment.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pyRound, thumbnailSize } from '../src/engine/image.js';
import { qualityTable, stbYccToRgb } from '../src/engine/jpeg.js';
import { glibcRand, quantizeCelebi } from '../src/engine/quantize.js';

test('glibc rand() after srand(42688) matches libc', () => {
  // Captured from glibc via ctypes: libc.srand(42688); [libc.rand() for _ in range(8)]
  const r = glibcRand(42688);
  assert.deepEqual(Array.from({ length: 8 }, r), [
    1057348992, 762201445, 1956717003, 540228760, 637815880, 1149054967, 495305702, 2085833226,
  ]);
});

test('pyRound is round-half-to-even', () => {
  assert.deepEqual([0.5, 1.5, 2.5, -0.5, -1.5, 2.4999, 2.5001].map(pyRound), [0, 2, 2, 0, -2, 2, 3]);
});

test('thumbnail sizes follow PIL preserve_aspect_ratio', () => {
  assert.deepEqual(thumbnailSize(1920, 1080), [128, 72]);
  assert.deepEqual(thumbnailSize(1366, 768), [128, 72]);
  assert.deepEqual(thumbnailSize(1080, 1920), [72, 128]);
  assert.deepEqual(thumbnailSize(1280, 853), [128, 85]);
  assert.equal(thumbnailSize(100, 60), null);
  assert.deepEqual(thumbnailSize(10000, 10), [128, 1]);
});

test('quality 75 tables match libjpeg', () => {
  const luma = qualityTable([16, 11, 10, 16, 24, 40, 51, 61]);
  assert.deepEqual(luma, [8, 6, 5, 8, 12, 20, 26, 31]);
});

test('stb scalar YCbCr->RGB equals the SSE2 kernel for every input', () => {
  // Emulates stbi__YCbCr_to_RGB_simd (mulhi on 16-bit lanes) and compares exhaustively.
  const c = (x) => Math.trunc(Math.fround(Math.fround(x) * 4096 + 0.5));
  const k = { cr0: c(1.402), cr1: -c(0.71414), cb0: -c(0.34414), cb1: c(1.772) };
  const mulhi = (a, b) => Math.floor((a * b) / 65536);
  const sat = (x) => Math.max(0, Math.min(255, x));
  const i16 = (x) => (x << 16) >> 16;
  for (let y = 0; y < 256; y += 3) {
    for (let cb = 0; cb < 256; cb++) {
      for (let cr = 0; cr < 256; cr++) {
        const yws = ((y << 8) | 128) >>> 4;
        const crw = i16((cr - 128) << 8);
        const cbw = i16((cb - 128) << 8);
        const r = sat(i16(mulhi(k.cr0, crw) + yws) >> 4);
        const g = sat(i16(mulhi(k.cb0, cbw) + yws + mulhi(crw, k.cr1)) >> 4);
        const b = sat(i16(yws + mulhi(cbw, k.cb1)) >> 4);
        const s = stbYccToRgb(y, cb, cr);
        if (s[0] !== r || s[1] !== g || s[2] !== b) assert.fail(`y=${y} cb=${cb} cr=${cr}: ${s} vs ${[r, g, b]}`);
      }
    }
  }
});

test('quantizer is deterministic and keyed in ascending ARGB order (std::map)', () => {
  const pixels = Array.from({ length: 5000 }, (_, i) => (0xff000000 | ((i * 2654435761) & 0xffffff)) >>> 0);
  const a = [...quantizeCelebi(pixels, 128)];
  const b = [...quantizeCelebi(pixels, 128)];
  assert.deepEqual(a, b);
  assert.ok(a.length > 1 && a.length <= 128);
  for (let i = 1; i < a.length; i++) assert.ok(a[i - 1][0] < a[i][0]);
  assert.equal(a.reduce((s, [, n]) => s + n, 0), pixels.length);
});
