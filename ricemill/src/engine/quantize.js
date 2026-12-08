// Exact JS port of the C++ quantizer that caelestia-cli really runs:
// materialyoucolor-python's materialyoucolor/quantize/{wu,wsmeans,lab,utils,celebi}.cc
// (itself derived from Google's material-color-utilities C++, Apache-2.0).
//
// It differs from the TypeScript QuantizerCelebi in ways that change the seed colour:
//  * WSMeans runs up to 100 iterations (TS: 10);
//  * initial cluster assignment uses glibc rand() seeded with 42688;
//  * the "did this point move" test uses C's integer abs() on a double (see ABS below);
//  * the result is a std::map, i.e. ordered by ARGB value, which is the order the scorer sees.

// ---- glibc rand() (TYPE_3 additive feedback generator), as used by srand()/rand() ----------
export function glibcRand(seed) {
  const r = new Int32Array(344);
  r[0] = seed === 0 ? 1 : seed | 0;
  for (let i = 1; i < 31; i++) {
    // 16807 * r[i-1] % 2147483647 via Schrage's method, as glibc's srandom_r does.
    const hi = Math.trunc(r[i - 1] / 127773);
    const lo = r[i - 1] % 127773;
    let word = 16807 * lo - 2836 * hi;
    if (word < 0) word += 2147483647;
    r[i] = word;
  }
  for (let i = 31; i < 34; i++) r[i] = r[i - 31];
  for (let i = 34; i < 344; i++) r[i] = (r[i - 31] + r[i - 3]) | 0;
  // Ring buffer of the last 34 values.
  const ring = new Int32Array(34);
  for (let i = 0; i < 34; i++) ring[i] = r[310 + i];
  let k = 0; // ring index of r[n-34]
  return () => {
    const v = (ring[(k + 3) % 34] + ring[(k + 31) % 34]) | 0; // r[n-31] + r[n-3]
    ring[k] = v;
    k = (k + 1) % 34;
    return v >>> 1;
  };
}

// ---- colour utils (utils.cc / lab.cc) -----------------------------------------------------
const WHITE = [95.047, 100.0, 108.883];
const cRound = (x) => (x < 0 ? -Math.round(-x) : Math.round(x)); // C round(): half away from 0

function linearized(c) {
  const n = c / 255.0;
  return n <= 0.040449936 ? (n / 12.92) * 100.0 : Math.pow((n + 0.055) / 1.055, 2.4) * 100.0;
}
const LINEARIZED = Array.from({ length: 256 }, (_, i) => linearized(i));

function delinearized(c) {
  const n = c / 100;
  const d = n <= 0.0031308 ? n * 12.92 : 1.055 * Math.pow(n, 1.0 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, cRound(d * 255.0)));
}

const argbFromRgb = (r, g, b) => (0xff000000 | ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)) >>> 0;

function labFromInt(argb) {
  const rl = LINEARIZED[(argb >>> 16) & 0xff];
  const gl = LINEARIZED[(argb >>> 8) & 0xff];
  const bl = LINEARIZED[argb & 0xff];
  const x = 0.41233895 * rl + 0.35762064 * gl + 0.18051042 * bl;
  const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
  const z = 0.01932141 * rl + 0.11916382 * gl + 0.95034478 * bl;
  const e = 216.0 / 24389.0;
  const kappa = 24389.0 / 27.0;
  const f = (v) => (v > e ? Math.pow(v, 1.0 / 3.0) : (kappa * v + 16) / 116);
  const fy = f(y / WHITE[1]);
  const fx = f(x / WHITE[0]);
  const fz = f(z / WHITE[2]);
  return [116.0 * fy - 16, 500.0 * (fx - fy), 200.0 * (fy - fz)];
}

function intFromLab([l, a, b]) {
  const e = 216.0 / 24389.0;
  const kappa = 24389.0 / 27.0;
  const ke = 8.0;
  const fy = (l + 16.0) / 116.0;
  const fx = a / 500.0 + fy;
  const fz = fy - b / 200.0;
  const fx3 = fx * fx * fx;
  const xn = fx3 > e ? fx3 : (116.0 * fx - 16.0) / kappa;
  const yn = l > ke ? fy * fy * fy : l / kappa;
  const fz3 = fz * fz * fz;
  const zn = fz3 > e ? fz3 : (116.0 * fz - 16.0) / kappa;
  const x = xn * WHITE[0];
  const y = yn * WHITE[1];
  const z = zn * WHITE[2];
  const rL = 3.2406 * x - 1.5372 * y - 0.4986 * z;
  const gL = -0.9689 * x + 1.8758 * y + 0.0415 * z;
  const bL = 0.0557 * x - 0.204 * y + 1.057 * z;
  return argbFromRgb(delinearized(rL), delinearized(gL), delinearized(bL));
}

const deltaE = (p, q) => {
  const dl = p[0] - q[0];
  const da = p[1] - q[1];
  const db = p[2] - q[2];
  return dl * dl + da * da + db * db;
};

// ---- Wu (wu.cc) ---------------------------------------------------------------------------
const INDEX_BITS = 5;
const INDEX_COUNT = (1 << INDEX_BITS) + 1;
const TOTAL_SIZE = INDEX_COUNT * INDEX_COUNT * INDEX_COUNT;
const RED = 0;
const GREEN = 1;
const BLUE = 2;
const idx = (r, g, b) => (r << (INDEX_BITS * 2)) + (r << (INDEX_BITS + 1)) + (g << INDEX_BITS) + r + g + b;

function vol(c, m) {
  return (
    m[idx(c.r1, c.g1, c.b1)] - m[idx(c.r1, c.g1, c.b0)] - m[idx(c.r1, c.g0, c.b1)] + m[idx(c.r1, c.g0, c.b0)] -
    m[idx(c.r0, c.g1, c.b1)] + m[idx(c.r0, c.g1, c.b0)] + m[idx(c.r0, c.g0, c.b1)] - m[idx(c.r0, c.g0, c.b0)]
  );
}

function bottom(c, dir, m) {
  if (dir === RED) {
    return -m[idx(c.r0, c.g1, c.b1)] + m[idx(c.r0, c.g1, c.b0)] + m[idx(c.r0, c.g0, c.b1)] - m[idx(c.r0, c.g0, c.b0)];
  } else if (dir === GREEN) {
    return -m[idx(c.r1, c.g0, c.b1)] + m[idx(c.r1, c.g0, c.b0)] + m[idx(c.r0, c.g0, c.b1)] - m[idx(c.r0, c.g0, c.b0)];
  }
  return -m[idx(c.r1, c.g1, c.b0)] + m[idx(c.r1, c.g0, c.b0)] + m[idx(c.r0, c.g1, c.b0)] - m[idx(c.r0, c.g0, c.b0)];
}

function top(c, dir, p, m) {
  if (dir === RED) {
    return m[idx(p, c.g1, c.b1)] - m[idx(p, c.g1, c.b0)] - m[idx(p, c.g0, c.b1)] + m[idx(p, c.g0, c.b0)];
  } else if (dir === GREEN) {
    return m[idx(c.r1, p, c.b1)] - m[idx(c.r1, p, c.b0)] - m[idx(c.r0, p, c.b1)] + m[idx(c.r0, p, c.b0)];
  }
  return m[idx(c.r1, c.g1, p)] - m[idx(c.r1, c.g0, p)] - m[idx(c.r0, c.g1, p)] + m[idx(c.r0, c.g0, p)];
}

function variance(c, h) {
  const dr = vol(c, h.mr);
  const dg = vol(c, h.mg);
  const db = vol(c, h.mb);
  const m = h.moments;
  const xx =
    m[idx(c.r1, c.g1, c.b1)] - m[idx(c.r1, c.g1, c.b0)] - m[idx(c.r1, c.g0, c.b1)] + m[idx(c.r1, c.g0, c.b0)] -
    m[idx(c.r0, c.g1, c.b1)] + m[idx(c.r0, c.g1, c.b0)] + m[idx(c.r0, c.g0, c.b1)] - m[idx(c.r0, c.g0, c.b0)];
  const hyp = dr * dr + dg * dg + db * db;
  return xx - hyp / vol(c, h.weights);
}

function maximize(c, dir, first, last, whole, h) {
  const br = bottom(c, dir, h.mr);
  const bg = bottom(c, dir, h.mg);
  const bb = bottom(c, dir, h.mb);
  const bw = bottom(c, dir, h.weights);
  let max = 0.0;
  let cut = -1;
  for (let i = first; i < last; i++) {
    let hr = br + top(c, dir, i, h.mr);
    let hg = bg + top(c, dir, i, h.mg);
    let hb = bb + top(c, dir, i, h.mb);
    let hw = bw + top(c, dir, i, h.weights);
    if (hw === 0) continue;
    let temp = (hr * hr + hg * hg + hb * hb) / hw;
    hr = whole.r - hr;
    hg = whole.g - hg;
    hb = whole.b - hb;
    hw = whole.w - hw;
    if (hw === 0) continue;
    temp += (hr * hr + hg * hg + hb * hb) / hw;
    if (temp > max) {
      max = temp;
      cut = i;
    }
  }
  return { max, cut };
}

function cutBox(b1, b2, h) {
  const whole = { r: vol(b1, h.mr), g: vol(b1, h.mg), b: vol(b1, h.mb), w: vol(b1, h.weights) };
  const r = maximize(b1, RED, b1.r0 + 1, b1.r1, whole, h);
  const g = maximize(b1, GREEN, b1.g0 + 1, b1.g1, whole, h);
  const b = maximize(b1, BLUE, b1.b0 + 1, b1.b1, whole, h);
  let dir;
  if (r.max >= g.max && r.max >= b.max) {
    dir = RED;
    if (r.cut < 0) return false;
  } else if (g.max >= r.max && g.max >= b.max) {
    dir = GREEN;
  } else {
    dir = BLUE;
  }
  b2.r1 = b1.r1;
  b2.g1 = b1.g1;
  b2.b1 = b1.b1;
  if (dir === RED) {
    b2.r0 = b1.r1 = r.cut;
    b2.g0 = b1.g0;
    b2.b0 = b1.b0;
  } else if (dir === GREEN) {
    b2.r0 = b1.r0;
    b2.g0 = b1.g1 = g.cut;
    b2.b0 = b1.b0;
  } else {
    b2.r0 = b1.r0;
    b2.g0 = b1.g0;
    b2.b0 = b1.b1 = b.cut;
  }
  b1.vol = (b1.r1 - b1.r0) * (b1.g1 - b1.g0) * (b1.b1 - b1.b0);
  b2.vol = (b2.r1 - b2.r0) * (b2.g1 - b2.g0) * (b2.b1 - b2.b0);
  return true;
}

export function quantizeWu(pixels, maxColors) {
  if (maxColors <= 0 || maxColors > 256 || !pixels.length) return [];
  // int64 sums stay far below 2^53 for any image we feed (<= 128x128 thumbnails), so doubles are exact.
  const h = {
    weights: new Float64Array(TOTAL_SIZE),
    mr: new Float64Array(TOTAL_SIZE),
    mg: new Float64Array(TOTAL_SIZE),
    mb: new Float64Array(TOTAL_SIZE),
    moments: new Float64Array(TOTAL_SIZE),
  };
  const shift = 8 - INDEX_BITS;
  for (const p of pixels) {
    const r = (p >>> 16) & 0xff;
    const g = (p >>> 8) & 0xff;
    const b = p & 0xff;
    const i = idx((r >> shift) + 1, (g >> shift) + 1, (b >> shift) + 1);
    h.weights[i]++;
    h.mr[i] += r;
    h.mg[i] += g;
    h.mb[i] += b;
    h.moments[i] += r * r + g * g + b * b;
  }
  for (let r = 1; r < INDEX_COUNT; r++) {
    const area = new Float64Array(INDEX_COUNT);
    const areaR = new Float64Array(INDEX_COUNT);
    const areaG = new Float64Array(INDEX_COUNT);
    const areaB = new Float64Array(INDEX_COUNT);
    const area2 = new Float64Array(INDEX_COUNT);
    for (let g = 1; g < INDEX_COUNT; g++) {
      let line = 0, lineR = 0, lineG = 0, lineB = 0, line2 = 0.0;
      for (let b = 1; b < INDEX_COUNT; b++) {
        const i = idx(r, g, b);
        line += h.weights[i];
        lineR += h.mr[i];
        lineG += h.mg[i];
        lineB += h.mb[i];
        line2 += h.moments[i];
        area[b] += line;
        areaR[b] += lineR;
        areaG[b] += lineG;
        areaB[b] += lineB;
        area2[b] += line2;
        const prev = idx(r - 1, g, b);
        h.weights[i] = h.weights[prev] + area[b];
        h.mr[i] = h.mr[prev] + areaR[b];
        h.mg[i] = h.mg[prev] + areaG[b];
        h.mb[i] = h.mb[prev] + areaB[b];
        h.moments[i] = h.moments[prev] + area2[b];
      }
    }
  }

  const cubes = Array.from({ length: 256 }, () => ({ r0: 0, r1: 0, g0: 0, g1: 0, b0: 0, b1: 0, vol: 0 }));
  cubes[0].r1 = cubes[0].g1 = cubes[0].b1 = INDEX_COUNT - 1;
  const volumeVariance = new Float64Array(256);
  let next = 0;
  for (let i = 1; i < maxColors; ++i) {
    if (cutBox(cubes[next], cubes[i], h)) {
      volumeVariance[next] = cubes[next].vol > 1 ? variance(cubes[next], h) : 0.0;
      volumeVariance[i] = cubes[i].vol > 1 ? variance(cubes[i], h) : 0.0;
    } else {
      volumeVariance[next] = 0.0;
      i--;
    }
    next = 0;
    let temp = volumeVariance[0];
    for (let j = 1; j <= i; j++) {
      if (volumeVariance[j] > temp) {
        temp = volumeVariance[j];
        next = j;
      }
    }
    if (temp <= 0.0) {
      maxColors = i + 1;
      break;
    }
  }

  const out = [];
  for (let i = 0; i < maxColors; ++i) {
    const w = vol(cubes[i], h.weights);
    if (w > 0) {
      out.push(argbFromRgb(
        Math.trunc(vol(cubes[i], h.mr) / w),
        Math.trunc(vol(cubes[i], h.mg) / w),
        Math.trunc(vol(cubes[i], h.mb) / w),
      ));
    }
  }
  return out;
}

// ---- WSMeans (wsmeans.cc) -----------------------------------------------------------------
const MAX_ITERATIONS = 100;
const MIN_DELTA_E = 3.0;
// `abs(sqrt(a) - sqrt(b))` in wsmeans.cc resolves to C's int abs(int): the double is truncated
// toward zero first. Verified against the compiled module (test/quantize.parity.test.js).
const ABS = (x) => Math.abs(Math.trunc(x));

export function quantizeWsmeans(inputPixels, startingClusters, maxColors) {
  if (maxColors === 0 || !inputPixels.length) return new Map();
  if (maxColors > 256) maxColors = 256;

  const pixelToIndex = new Map();
  const pixels = [];
  const points = [];
  const counts = [];
  for (const p of inputPixels) {
    const i = pixelToIndex.get(p);
    if (i === undefined) {
      pixelToIndex.set(p, pixels.length);
      pixels.push(p);
      points.push(labFromInt(p));
      counts.push(1);
    } else {
      counts[i]++;
    }
  }

  let clusterCount = Math.min(maxColors, points.length);
  if (startingClusters.length) clusterCount = Math.min(clusterCount, startingClusters.length);

  const pixelCountSums = new Int32Array(256);
  const clusters = startingClusters.map(labFromInt);

  let rand = glibcRand(42688);
  const additional = clusterCount - clusters.length;
  if (!startingClusters.length && additional > 0) {
    for (let i = 0; i < additional; i++) {
      const l = (rand() / 2147483647) * 100.0 + 0.0;
      const a = (rand() / 2147483647) * (100.0 - -100.0) - 100.0;
      const b = (rand() / 2147483647) * (100.0 - -100.0) - 100.0;
      clusters.push([l, a, b]);
    }
  }

  rand = glibcRand(42688);
  const clusterIndices = new Int32Array(points.length);
  for (let i = 0; i < points.length; i++) clusterIndices[i] = rand() % clusterCount;

  const dist = new Float64Array(clusterCount * clusterCount);
  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    for (let i = 0; i < clusterCount; i++) {
      dist[i * clusterCount + i] = 0;
      for (let j = i + 1; j < clusterCount; j++) {
        const d = deltaE(clusters[i], clusters[j]);
        dist[j * clusterCount + i] = d;
        dist[i * clusterCount + j] = d;
      }
    }

    let colorMoved = false;
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      const prevIndex = clusterIndices[i];
      const prevDistance = deltaE(point, clusters[prevIndex]);
      let minDistance = prevDistance;
      let newIndex = -1;
      const row = prevIndex * clusterCount;
      for (let j = 0; j < clusterCount; j++) {
        if (dist[row + j] >= 4 * prevDistance) continue;
        const d = deltaE(point, clusters[j]);
        if (d < minDistance) {
          minDistance = d;
          newIndex = j;
        }
      }
      if (newIndex !== -1) {
        const change = ABS(Math.sqrt(minDistance) - Math.sqrt(prevDistance));
        if (change > MIN_DELTA_E) {
          colorMoved = true;
          clusterIndices[i] = newIndex;
        }
      }
    }

    if (!colorMoved && iteration !== 0) break;

    const sa = new Float64Array(256);
    const sb = new Float64Array(256);
    const sc = new Float64Array(256);
    for (let i = 0; i < clusterCount; i++) pixelCountSums[i] = 0;
    for (let i = 0; i < points.length; i++) {
      const ci = clusterIndices[i];
      const p = points[i];
      const n = counts[i];
      pixelCountSums[ci] += n;
      sa[ci] += p[0] * n;
      sb[ci] += p[1] * n;
      sc[ci] += p[2] * n;
    }
    for (let i = 0; i < clusterCount; i++) {
      const n = pixelCountSums[i];
      clusters[i] = n === 0 ? [0, 0, 0] : [sa[i] / n, sb[i] / n, sc[i] / n];
    }
  }

  const swatches = new Map(); // argb -> population (merged), C++ then re-keys by argb
  for (let i = 0; i < clusterCount; i++) {
    const argb = intFromLab(clusters[i]);
    const n = pixelCountSums[i];
    if (n === 0) continue;
    swatches.set(argb, (swatches.get(argb) ?? 0) + n);
  }
  // std::map<Argb, uint32_t>: iterate in ascending ARGB order.
  return new Map([...swatches.entries()].sort((a, b) => a[0] - b[0]));
}

/** QuantizeCelebiArgb from celebi.cc: drop non-opaque pixels, Wu -> WSMeans. */
export function quantizeCelebi(pixels, maxColors) {
  if (maxColors <= 0 || !pixels.length) return new Map();
  if (maxColors > 256) maxColors = 256;
  const opaque = [];
  for (const p of pixels) if (p >>> 24 === 255) opaque.push(p >>> 0);
  const wu = quantizeWu(opaque, maxColors);
  return quantizeWsmeans(opaque, wu, maxColors);
}
