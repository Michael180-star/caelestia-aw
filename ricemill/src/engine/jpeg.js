// Simulates caelestia-cli's thumbnail JPEG round trip, bit for bit:
//   Pillow img.save(thumb, "JPEG")      -> libjpeg-turbo, quality 75, 4:2:0, islow FDCT
//   ImageQuantizeCelebi -> stbi_load()  -> stb_image IDCT, fancy upsampling, YCbCr->RGB
// Entropy coding is lossless, so we go straight from quantized coefficients to the decoder.
// Sources ported: libjpeg-turbo jccolor.c, jcsample.c, jcprepct.c, jfdctint.c, jcdctmgr.c,
// jcparam.c (IJG licence) and stb_image.h v2.x (public domain / MIT).

// ---- quantization tables (jcparam.c, natural order) -----------------------------------------
const STD_LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const STD_CHROMA = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

export function qualityTable(base, quality = 75) {
  const scale = quality < 50 ? Math.trunc(5000 / quality) : 200 - quality * 2;
  return base.map((b) => {
    let t = Math.trunc((b * scale + 50) / 100);
    if (t <= 0) t = 1;
    if (t > 32767) t = 32767;
    if (t > 255) t = 255; // force_baseline
    return t;
  });
}

// ---- libjpeg-turbo reciprocal quantizer (jcdctmgr.c, 16-bit DCTELEM as in SIMD builds) -----
function computeReciprocal(divisor) {
  if (divisor === 1) return { recip: 1, corr: 0, shift: -16 };
  const b = 31 - Math.clz32(divisor); // flss(divisor) - 1
  let r = 16 + b;
  let fq = Math.floor(2 ** r / divisor);
  const fr = 2 ** r % divisor;
  let c = Math.floor(divisor / 2);
  if (fr === 0) {
    fq = Math.floor(fq / 2);
    r--;
  } else if (fr <= Math.floor(divisor / 2)) {
    c++;
  } else {
    fq++;
  }
  return { recip: fq & 0xffff, corr: c & 0xffff, shift: r - 16 };
}

function makeQuantizer(table) {
  const recips = table.map((q) => computeReciprocal(q << 3));
  return (ws, out) => {
    for (let i = 0; i < 64; i++) {
      const { recip, corr, shift } = recips[i];
      let t = ws[i];
      const neg = t < 0;
      if (neg) t = -t;
      // UDCTELEM2 is 32-bit; (t + corr) < 2^16 and recip <= 2^16, so the product is exact here.
      let p = (t + corr) * recip;
      p = Math.floor(p / 2 ** (shift + 16));
      out[i] = neg ? -p : p;
    }
  };
}

// ---- jfdctint.c (islow) -------------------------------------------------------------------
const CONST_BITS = 13;
const PASS1_BITS = 2;
const F0298 = 2446, F0390 = 3196, F0541 = 4433, F0765 = 6270, F0899 = 7373, F1175 = 9633;
const F1501 = 12299, F1847 = 15137, F1961 = 16069, F2053 = 16819, F2562 = 20995, F3072 = 25172;
const descale = (x, n) => Math.floor((x + 2 ** (n - 1)) / 2 ** n);
const short = (x) => (x << 16) >> 16;

export function fdctIslow(d) {
  for (let r = 0; r < 64; r += 8) {
    const t0 = d[r] + d[r + 7], t7 = d[r] - d[r + 7];
    const t1 = d[r + 1] + d[r + 6], t6 = d[r + 1] - d[r + 6];
    const t2 = d[r + 2] + d[r + 5], t5 = d[r + 2] - d[r + 5];
    const t3 = d[r + 3] + d[r + 4], t4 = d[r + 3] - d[r + 4];
    const t10 = t0 + t3, t13 = t0 - t3, t11 = t1 + t2, t12 = t1 - t2;
    d[r] = short((t10 + t11) * (1 << PASS1_BITS));
    d[r + 4] = short((t10 - t11) * (1 << PASS1_BITS));
    let z1 = (t12 + t13) * F0541;
    d[r + 2] = short(descale(z1 + t13 * F0765, CONST_BITS - PASS1_BITS));
    d[r + 6] = short(descale(z1 + t12 * -F1847, CONST_BITS - PASS1_BITS));
    z1 = t4 + t7;
    let z2 = t5 + t6, z3 = t4 + t6, z4 = t5 + t7;
    const z5 = (z3 + z4) * F1175;
    const a4 = t4 * F0298, a5 = t5 * F2053, a6 = t6 * F3072, a7 = t7 * F1501;
    z1 *= -F0899; z2 *= -F2562; z3 *= -F1961; z4 *= -F0390;
    z3 += z5; z4 += z5;
    d[r + 7] = short(descale(a4 + z1 + z3, CONST_BITS - PASS1_BITS));
    d[r + 5] = short(descale(a5 + z2 + z4, CONST_BITS - PASS1_BITS));
    d[r + 3] = short(descale(a6 + z2 + z3, CONST_BITS - PASS1_BITS));
    d[r + 1] = short(descale(a7 + z1 + z4, CONST_BITS - PASS1_BITS));
  }
  for (let c = 0; c < 8; c++) {
    const v = (k) => d[c + 8 * k];
    const t0 = v(0) + v(7), t7 = v(0) - v(7);
    const t1 = v(1) + v(6), t6 = v(1) - v(6);
    const t2 = v(2) + v(5), t5 = v(2) - v(5);
    const t3 = v(3) + v(4), t4 = v(3) - v(4);
    const t10 = t0 + t3, t13 = t0 - t3, t11 = t1 + t2, t12 = t1 - t2;
    d[c] = short(descale(t10 + t11, PASS1_BITS));
    d[c + 32] = short(descale(t10 - t11, PASS1_BITS));
    let z1 = (t12 + t13) * F0541;
    d[c + 16] = short(descale(z1 + t13 * F0765, CONST_BITS + PASS1_BITS));
    d[c + 48] = short(descale(z1 + t12 * -F1847, CONST_BITS + PASS1_BITS));
    z1 = t4 + t7;
    let z2 = t5 + t6, z3 = t4 + t6, z4 = t5 + t7;
    const z5 = (z3 + z4) * F1175;
    const a4 = t4 * F0298, a5 = t5 * F2053, a6 = t6 * F3072, a7 = t7 * F1501;
    z1 *= -F0899; z2 *= -F2562; z3 *= -F1961; z4 *= -F0390;
    z3 += z5; z4 += z5;
    d[c + 56] = short(descale(a4 + z1 + z3, CONST_BITS + PASS1_BITS));
    d[c + 40] = short(descale(a5 + z2 + z4, CONST_BITS + PASS1_BITS));
    d[c + 24] = short(descale(a6 + z2 + z3, CONST_BITS + PASS1_BITS));
    d[c + 8] = short(descale(a7 + z1 + z4, CONST_BITS + PASS1_BITS));
  }
}

// ---- jccolor.c rgb_ycc_convert --------------------------------------------------------------
const SCALEBITS = 16;
const FIX = (x) => Math.trunc(x * (1 << SCALEBITS) + 0.5);
const ONE_HALF = 1 << (SCALEBITS - 1);
const CBCR_OFFSET = 128 << SCALEBITS;

function rgbToYcc(r, g, b) {
  const y = (FIX(0.299) * r + FIX(0.587) * g + FIX(0.114) * b + ONE_HALF) >> SCALEBITS;
  const cb = (-FIX(0.16874) * r - FIX(0.33126) * g + FIX(0.5) * b + CBCR_OFFSET + ONE_HALF - 1) >> SCALEBITS;
  const cr = (FIX(0.5) * r - FIX(0.41869) * g - FIX(0.08131) * b + CBCR_OFFSET + ONE_HALF - 1) >> SCALEBITS;
  return [y, cb, cr];
}

// ---- stb_image decoder pieces ---------------------------------------------------------------
const f2f = (x) => Math.trunc(Math.fround(x) * 4096 + 0.5);
const K = {
  c0541: f2f(0.5411961), cm1847: f2f(-1.847759065), c0765: f2f(0.765366865),
  c1175: f2f(1.175875602), c0298: f2f(0.298631336), c2053: f2f(2.053119869),
  c3072: f2f(3.072711026), c1501: f2f(1.50132111), cm0899: f2f(-0.899976223),
  cm2562: f2f(-2.562915447), cm1961: f2f(-1.96157056), cm0390: f2f(-0.390180644),
};

function idct1d(s0, s1, s2, s3, s4, s5, s6, s7) {
  let p2 = s2, p3 = s6;
  let p1 = (p2 + p3) * K.c0541;
  let t2 = p1 + p3 * K.cm1847;
  let t3 = p1 + p2 * K.c0765;
  p2 = s0; p3 = s4;
  let t0 = (p2 + p3) * 4096;
  let t1 = (p2 - p3) * 4096;
  const x0 = t0 + t3, x3 = t0 - t3, x1 = t1 + t2, x2 = t1 - t2;
  t0 = s7; t1 = s5; t2 = s3; t3 = s1;
  p3 = t0 + t2;
  let p4 = t1 + t3;
  p1 = t0 + t3;
  p2 = t1 + t2;
  const p5 = (p3 + p4) * K.c1175;
  t0 *= K.c0298; t1 *= K.c2053; t2 *= K.c3072; t3 *= K.c1501;
  p1 = p5 + p1 * K.cm0899;
  p2 = p5 + p2 * K.cm2562;
  p3 *= K.cm1961;
  p4 *= K.cm0390;
  t3 += p1 + p4; t2 += p2 + p3; t1 += p2 + p4; t0 += p1 + p3;
  return [x0, x1, x2, x3, t0, t1, t2, t3];
}

const clamp8 = (x) => (x < 0 ? 0 : x > 255 ? 255 : x);

/** stbi__idct_block: data (dequantized, natural order) -> 8x8 samples written into out. */
export function stbIdct(data, out, offset, stride) {
  const val = new Int32Array(64);
  for (let i = 0; i < 8; i++) {
    const d = (k) => data[i + 8 * k];
    if (d(1) === 0 && d(2) === 0 && d(3) === 0 && d(4) === 0 && d(5) === 0 && d(6) === 0 && d(7) === 0) {
      const dc = d(0) * 4;
      for (let k = 0; k < 8; k++) val[i + 8 * k] = dc;
    } else {
      let [x0, x1, x2, x3, t0, t1, t2, t3] = idct1d(d(0), d(1), d(2), d(3), d(4), d(5), d(6), d(7));
      x0 += 512; x1 += 512; x2 += 512; x3 += 512;
      val[i] = (x0 + t3) >> 10; val[i + 56] = (x0 - t3) >> 10;
      val[i + 8] = (x1 + t2) >> 10; val[i + 48] = (x1 - t2) >> 10;
      val[i + 16] = (x2 + t1) >> 10; val[i + 40] = (x2 - t1) >> 10;
      val[i + 24] = (x3 + t0) >> 10; val[i + 32] = (x3 - t0) >> 10;
    }
  }
  for (let i = 0; i < 8; i++) {
    const v = (k) => val[i * 8 + k];
    let [x0, x1, x2, x3, t0, t1, t2, t3] = idct1d(v(0), v(1), v(2), v(3), v(4), v(5), v(6), v(7));
    const bias = 65536 + (128 << 17);
    x0 += bias; x1 += bias; x2 += bias; x3 += bias;
    const o = offset + i * stride;
    out[o] = clamp8((x0 + t3) >> 17); out[o + 7] = clamp8((x0 - t3) >> 17);
    out[o + 1] = clamp8((x1 + t2) >> 17); out[o + 6] = clamp8((x1 - t2) >> 17);
    out[o + 2] = clamp8((x2 + t1) >> 17); out[o + 5] = clamp8((x2 - t1) >> 17);
    out[o + 3] = clamp8((x3 + t0) >> 17); out[o + 4] = clamp8((x3 - t0) >> 17);
  }
}

/** stbi__resample_row_hv_2 (identical to its SSE2 variant). */
function resampleRowHv2(out, near, far, w) {
  if (w === 1) {
    out[0] = out[1] = (3 * near[0] + far[0] + 2) >> 2;
    return;
  }
  let t1 = 3 * near[0] + far[0];
  out[0] = (t1 + 2) >> 2;
  for (let i = 1; i < w; i++) {
    const t0 = t1;
    t1 = 3 * near[i] + far[i];
    out[i * 2 - 1] = (3 * t0 + t1 + 8) >> 4;
    out[i * 2] = (3 * t1 + t0 + 8) >> 4;
  }
  out[w * 2 - 1] = (t1 + 2) >> 2;
}

const float2fixed = (x) => Math.trunc(Math.fround(Math.fround(x) * 4096 + 0.5)) << 8;
const CR_R = float2fixed(1.402);
const CR_G = -float2fixed(0.71414);
const CB_G = -float2fixed(0.34414);
const CB_B = float2fixed(1.772);

/** stbi__YCbCr_to_RGB_row (the SSE2 path computes the same values). */
export function stbYccToRgb(y, cb, cr) {
  const yf = (y << 20) + (1 << 19);
  const crc = cr - 128;
  const cbc = cb - 128;
  const r = (yf + crc * CR_R) >> 20;
  const g = (yf + crc * CR_G + ((cbc * CB_G) & 0xffff0000)) >> 20;
  const b = (yf + cbc * CB_B) >> 20;
  return [clamp8(r), clamp8(g), clamp8(b)];
}

// ---- the round trip -------------------------------------------------------------------------
const LUMA_Q = qualityTable(STD_LUMA);
const CHROMA_Q = qualityTable(STD_CHROMA);
const quantLuma = makeQuantizer(LUMA_Q);
const quantChroma = makeQuantizer(CHROMA_Q);

/** Encode a plane (already padded to whole blocks) and decode it again, block by block. */
function codePlane(plane, w, h, qtable, quantize) {
  const out = new Uint8Array(w * h);
  const ws = new Int32Array(64);
  const coef = new Int32Array(64);
  const deq = new Int32Array(64);
  for (let by = 0; by < h; by += 8) {
    for (let bx = 0; bx < w; bx += 8) {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) ws[y * 8 + x] = plane[(by + y) * w + bx + x] - 128;
      fdctIslow(ws);
      quantize(ws, coef);
      for (let i = 0; i < 64; i++) deq[i] = short(coef[i] * qtable[i]);
      stbIdct(deq, out, by * w + bx, w);
    }
  }
  return out;
}

/**
 * @param {Uint8ClampedArray|Uint8Array} rgba width*height*4
 * @returns {Uint8ClampedArray} the RGBA pixels stb_image returns for Pillow's JPEG of this image
 */
export function jpegRoundTrip(rgba, width, height) {
  const W = width, H = height;
  // Component geometry (jcmaster.c initial_setup, 4:2:0)
  const lumaBW = Math.ceil(W / 8), lumaBH = Math.ceil(H / 8);
  const chromaBW = Math.ceil(W / 16), chromaBH = Math.ceil(H / 16);
  const LW = lumaBW * 8, LH = lumaBH * 8;
  const CW = chromaBW * 8, CH = chromaBH * 8;
  const fullW = CW * 2; // h2v2_downsample expands input rows to output_cols * 2
  const evenH = H + (H % 2); // jcprepct expand_bottom_edge to a full row group

  // Colour conversion with edge replication.
  const Y = new Uint8Array(LW * LH);
  const Cb = new Uint8Array(fullW * evenH);
  const Cr = new Uint8Array(fullW * evenH);
  for (let y = 0; y < evenH; y++) {
    const sy = Math.min(y, H - 1);
    for (let x = 0; x < Math.max(fullW, LW); x++) {
      const sx = Math.min(x, W - 1);
      const i = (sy * W + sx) * 4;
      const [yy, cb, cr] = rgbToYcc(rgba[i], rgba[i + 1], rgba[i + 2]);
      if (x < fullW) {
        Cb[y * fullW + x] = cb;
        Cr[y * fullW + x] = cr;
      }
      if (x < LW && y < LH) Y[y * LW + x] = yy;
    }
  }
  // Luma rows beyond the image replicate the last luma row (expand_bottom_edge on output).
  for (let y = evenH; y < LH; y++) Y.copyWithin(y * LW, (H - 1) * LW, H * LW);

  // h2v2 downsampling with alternating bias 1,2,1,2 ...
  const chromaRows = evenH / 2;
  const down = (src) => {
    const dst = new Uint8Array(CW * CH);
    for (let oy = 0; oy < chromaRows; oy++) {
      const r0 = 2 * oy * fullW, r1 = (2 * oy + 1) * fullW;
      let bias = 1;
      for (let ox = 0; ox < CW; ox++) {
        dst[oy * CW + ox] = (src[r0 + 2 * ox] + src[r0 + 2 * ox + 1] + src[r1 + 2 * ox] + src[r1 + 2 * ox + 1] + bias) >> 2;
        bias ^= 3;
      }
    }
    for (let oy = chromaRows; oy < CH; oy++) dst.copyWithin(oy * CW, (chromaRows - 1) * CW, chromaRows * CW);
    return dst;
  };

  const Yd = codePlane(Y, LW, LH, LUMA_Q, quantLuma);
  const Cbd = codePlane(down(Cb), CW, CH, CHROMA_Q, quantChroma);
  const Crd = codePlane(down(Cr), CW, CH, CHROMA_Q, quantChroma);

  // stb_image: fancy-upsample chroma row by row, then convert.
  const out = new Uint8ClampedArray(W * H * 4);
  const cy = Math.ceil(H / 2); // img_comp.y for chroma
  const wLores = Math.ceil(W / 2);
  const upCb = new Uint8Array(wLores * 2);
  const upCr = new Uint8Array(wLores * 2);
  let ystep = 1, ypos = 0, line0 = 0, line1 = 0; // vs >> 1 = 1
  for (let j = 0; j < H; j++) {
    const yBot = ystep >= 1;
    const near = yBot ? line1 : line0;
    const far = yBot ? line0 : line1;
    resampleRowHv2(upCb, Cbd.subarray(near * CW), Cbd.subarray(far * CW), wLores);
    resampleRowHv2(upCr, Crd.subarray(near * CW), Crd.subarray(far * CW), wLores);
    if (++ystep >= 2) {
      ystep = 0;
      line0 = line1;
      if (++ypos < cy) line1++;
    }
    for (let x = 0; x < W; x++) {
      const [r, g, b] = stbYccToRgb(Yd[j * LW + x], upCb[x], upCr[x]);
      const o = (j * W + x) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  }
  return out;
}
