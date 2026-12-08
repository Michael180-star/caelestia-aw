// Deterministic synthetic wallpapers for parity tests. Only JS generates them; the Python
// reference reads the raw RGBA bytes, so no cross-language maths has to agree here.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZES = [
  [1920, 1080], [2560, 1440], [1366, 768], [1080, 1920], [1000, 1000],
  [800, 600], [2560, 1080], [100, 60], [1280, 853], [333, 777], [127, 129], [64, 48],
];
const KINDS = ['gradient', 'blobs', 'noise', 'shards', 'light', 'glow'];

function hsv(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

export function wallpaper(index) {
  const [width, height] = SIZES[index % SIZES.length];
  const kind = KINDS[index % KINDS.length];
  const rnd = mulberry32(1000 + index);
  const col = (sat = 1) => hsv(rnd(), rnd() * sat, 0.05 + rnd() * 0.95);
  const px = new Uint8ClampedArray(width * height * 4);
  const set = (x, y, [r, g, b]) => {
    const i = (y * width + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
  };

  if (kind === 'gradient') {
    const a = col(), b = col(), c = col();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const t = y / Math.max(height - 1, 1), u = x / Math.max(width - 1, 1);
      set(x, y, [0, 1, 2].map((k) => Math.round(a[k] * (1 - t) * (1 - u / 2) + b[k] * t + c[k] * u / 2 * (1 - t))));
    }
  } else if (kind === 'blobs') {
    const bg = col();
    const blobs = Array.from({ length: 4 + Math.floor(rnd() * 20) }, () => ({
      x: rnd() * width, y: rnd() * height, r: (0.05 + rnd() * 0.3) * Math.max(width, height), c: col(),
    }));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let c = bg;
      for (const b of blobs) if ((x - b.x) ** 2 + (y - b.y) ** 2 < b.r ** 2) c = b.c;
      set(x, y, c);
    }
  } else if (kind === 'noise') {
    const base = col(0.2);
    for (let y = 0; y < height; y += 3) for (let x = 0; x < width; x += 3) {
      const n = Math.floor(rnd() * 80) - 40;
      const c = base.map((v) => v + n + Math.floor(rnd() * 12) - 6);
      for (let dy = 0; dy < 3 && y + dy < height; dy++) for (let dx = 0; dx < 3 && x + dx < width; dx++) set(x + dx, y + dy, c);
    }
  } else if (kind === 'shards') {
    const cols = Array.from({ length: 3 + Math.floor(rnd() * 8) }, () => col());
    const angles = cols.map(() => rnd() * Math.PI);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let k = 0;
      for (let i = 0; i < angles.length; i++) if (Math.sin(x * Math.cos(angles[i]) / 97 + y * Math.sin(angles[i]) / 89 + i) > 0.3) k = i;
      set(x, y, cols[k]);
    }
  } else if (kind === 'light') {
    const bg = [200 + rnd() * 55, 200 + rnd() * 55, 200 + rnd() * 55].map(Math.floor);
    const dots = Array.from({ length: 2 + Math.floor(rnd() * 8) }, () => ({
      x: rnd() * width, y: rnd() * height, r: (0.02 + rnd() * 0.2) * width, c: col(0.6),
    }));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let c = bg;
      for (const d of dots) if ((x - d.x) ** 2 + (y - d.y) ** 2 < d.r ** 2) c = d.c;
      set(x, y, c);
    }
  } else {
    const c = col(), cx = rnd() * width, cy = rnd() * height, R = 0.7 * Math.max(width, height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const t = Math.max(0, 1 - Math.hypot(x - cx, y - cy) / R);
      set(x, y, c.map((v) => Math.floor(v * t * t + 10)));
    }
  }
  return { name: `wall-${String(index).padStart(2, '0')}-${kind}-${width}x${height}`, width, height, rgba: px };
}

export const WALLPAPER_COUNT = 36;
