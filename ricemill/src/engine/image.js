// Image -> seed colour, following caelestia-cli (GPL-3.0):
//   wallpaper.get_thumb      : PIL thumbnail((128,128), NEAREST)
//   material/score.py        : ImageQuantizeCelebi(thumb, 1, 128) + caelestia's own Score
//   colourfulness.get_variant: neutral / content / tonalspot by colourfulness
//   wallpaper.get_smart_opts : light/dark from the tone of the 1x1 LANCZOS thumbnail
//
// All functions take plain RGBA byte arrays so they run identically in Node and the browser.

import {
  DislikeAnalyzer,
  Hct,
  argbFromRgb,
  sanitizeDegreesInt,
} from '../../vendor/material-color-utilities.js';
import { quantizeCelebi } from './quantize.js';
import { jpegRoundTrip } from './jpeg.js';

/** Python's round(): round half to even. */
export function pyRound(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** PIL Image.thumbnail's preserve_aspect_ratio(); returns null when no resize happens. */
export function thumbnailSize(width, height, max = 128) {
  let x = max;
  let y = max;
  if (x >= width && y >= height) return null;
  const aspect = width / height;
  const roundAspect = (n, key) => {
    const lo = Math.floor(n);
    const hi = Math.ceil(n);
    // Python's min(lo, hi, key=key) returns the first minimal element.
    return Math.max(key(hi) < key(lo) ? hi : lo, 1);
  };
  if (x / y >= aspect) {
    x = roundAspect(y * aspect, (n) => Math.abs(aspect - n / y));
  } else {
    y = roundAspect(x / aspect, (n) => (n === 0 ? 0 : Math.abs(aspect - x / n)));
  }
  return [x, y];
}

const coord = (v) => (v < 0 ? -1 : Math.trunc(v));

/**
 * Pillow's nearest-neighbour resize (ImagingScaleAffine), reproduced exactly, including the
 * floating-point accumulation (xo += a0, yo += a4) it uses for source coordinates.
 */
export function resizeNearest(rgba, width, height, outW, outH) {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const a0 = width / outW;
  const a4 = height / outH;
  const xin = new Int32Array(outW);
  let xo = a0 * 0.5;
  for (let x = 0; x < outW; x++) {
    xin[x] = Math.min(coord(xo), width - 1);
    xo += a0;
  }
  let yo = a4 * 0.5;
  for (let y = 0; y < outH; y++, yo += a4) {
    const yi = Math.min(coord(yo), height - 1);
    for (let x = 0; x < outW; x++) {
      const s = (yi * width + xin[x]) * 4;
      const d = (y * outW + x) * 4;
      out[d] = rgba[s];
      out[d + 1] = rgba[s + 1];
      out[d + 2] = rgba[s + 2];
      out[d + 3] = 255;
    }
  }
  return out;
}

/** PIL thumbnail((128, 128), NEAREST), before the JPEG save. */
export function makeThumbnail(rgba, width, height) {
  const size = thumbnailSize(width, height, 128);
  if (!size) return { rgba: Uint8ClampedArray.from(rgba), width, height };
  return { rgba: resizeNearest(rgba, width, height, size[0], size[1]), width: size[0], height: size[1] };
}

/**
 * caelestia get_thumb(): the thumbnail as it is read back from thumbnail.jpg, i.e. after
 * Pillow's JPEG encode and stb_image's decode (simulated exactly in jpeg.js).
 */
export function caelestiaThumbnail(rgba, width, height) {
  const t = makeThumbnail(rgba, width, height);
  return { ...t, rgba: jpegRoundTrip(t.rgba, t.width, t.height) };
}

export function rgbaToArgb(rgba) {
  const n = rgba.length / 4;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = argbFromRgb(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) >>> 0;
  }
  return out;
}

/** caelestia's Score.score (filter_enabled=False, as score() calls it). */
export function scorePrimary(colorsToPopulation) {
  const colorsHct = [];
  const huePopulation = new Array(360).fill(0);
  let populationSum = 0;
  for (const [argb, population] of colorsToPopulation) {
    const hct = Hct.fromInt(argb);
    colorsHct.push(hct);
    huePopulation[Math.trunc(hct.hue)] += population;
    populationSum += population;
  }

  const hueExcited = new Array(360).fill(0);
  for (let hue = 0; hue < 360; hue++) {
    const proportion = huePopulation[hue] / populationSum;
    for (let i = hue - 14; i < hue + 16; i++) hueExcited[sanitizeDegreesInt(i)] += proportion;
  }

  const scored = [];
  for (const hct of colorsHct) {
    const proportion = hueExcited[sanitizeDegreesInt(pyRound(hct.hue))];
    const proportionScore = proportion * 100.0 * 0.7;
    const chromaWeight = hct.chroma < 48.0 ? 0.1 : 0.3;
    scored.push({ hct, score: proportionScore + (hct.chroma - 48.0) * chromaWeight });
  }
  scored.sort((a, b) => b.score - a.score); // stable, like Python's sort(reverse=True)

  for (let cutoff = 20; cutoff >= 0; cutoff--) {
    const hit = scored.find(({ hct }) => hct.chroma > cutoff && hct.tone > cutoff * 3);
    if (hit) return DislikeAnalyzer.fixIfDisliked(hit.hct);
  }
  if (scored.length) return DislikeAnalyzer.fixIfDisliked(scored[0].hct);
  throw new Error('No colors available for scoring');
}

/** Seed colour for a thumbnail: Celebi quantizer (128 colours) + caelestia score. */
export function seedFromThumbnail(thumb) {
  const pixels = rgbaToArgb(thumb.rgba);
  return scorePrimary(quantizeCelebi(pixels, 128));
}

/** colourfulness.calc_colourfulness (Hasler & Suesstrunk, with caelestia's 0.3 weight). */
export function colourfulness(rgba) {
  const n = rgba.length / 4;
  if (!n) return 0;
  const rg = new Float64Array(n);
  const yb = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    rg[i] = Math.abs(r - g);
    yb[i] = Math.abs(0.5 * (r + g) - b);
  }
  const mean = (a) => {
    let s = 0;
    for (const v of a) s += v;
    return s / a.length;
  };
  const std = (a, m) => {
    let s = 0;
    for (const v of a) s += (v - m) ** 2;
    return Math.sqrt(s / a.length);
  };
  const mrg = mean(rg);
  const myb = mean(yb);
  const srg = std(rg, mrg);
  const syb = std(yb, myb);
  return Math.sqrt(srg ** 2 + syb ** 2) + 0.3 * Math.sqrt(mrg ** 2 + myb ** 2);
}

export function variantFor(rgba) {
  const c = colourfulness(rgba);
  if (c < 10) return 'neutral';
  if (c < 20) return 'content';
  return 'tonalspot';
}

/**
 * Average colour as PIL computes it for thumbnail((1,1), LANCZOS) on a <=128px image:
 * a box reduce() to ~2x2 followed by a symmetric Lanczos tap. We use the exact block means,
 * which can differ from PIL's fixed-point result by at most a unit per channel.
 */
export function averageColour(rgba, width, height) {
  const fx = Math.max(Math.trunc(width / 2), 1);
  const fy = Math.max(Math.trunc(height / 2), 1);
  const bw = Math.ceil(width / fx);
  const bh = Math.ceil(height / fy);
  const sums = [];
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = by * fy; y < Math.min((by + 1) * fy, height); y++) {
        for (let x = bx * fx; x < Math.min((bx + 1) * fx, width); x++) {
          const i = (y * width + x) * 4;
          r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
        }
      }
      sums.push([r / n, g / n, b / n]);
    }
  }
  const avg = [0, 1, 2].map((c) => sums.reduce((s, v) => s + v[c], 0) / sums.length);
  return avg.map((v) => Math.min(255, Math.max(0, Math.round(v))));
}

export function modeFor(rgba, width, height) {
  const [r, g, b] = averageColour(rgba, width, height);
  return Hct.fromInt(argbFromRgb(r, g, b)).tone > 60 ? 'light' : 'dark';
}

/**
 * Full analysis of a decoded wallpaper frame, plus the intermediate values the
 * app shows (thumbnail after the JPEG round trip, quantized palette, and the
 * colourfulness and tone that picked the variant and mode).
 */
export function analyse(rgba, width, height) {
  const thumb = caelestiaThumbnail(rgba, width, height);
  const quantized = quantizeCelebi(rgbaToArgb(thumb.rgba), 128);
  const seed = scorePrimary(quantized);
  const avg = averageColour(thumb.rgba, thumb.width, thumb.height);
  const tone = Hct.fromInt(argbFromRgb(...avg)).tone;
  return {
    seed,
    seedHex: (seed.toInt() >>> 0).toString(16).slice(2),
    variant: variantFor(thumb.rgba),
    mode: tone > 60 ? 'light' : 'dark',
    thumb,
    quantized,
    colourfulness: colourfulness(thumb.rgba),
    tone,
  };
}
