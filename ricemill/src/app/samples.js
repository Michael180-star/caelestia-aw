// Procedural sample wallpapers, so the app opens with something on screen.
// Drawn on a canvas at any size; same picture at every size (up to antialiasing).

const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function ridge(ctx, W, H, y0, amp, colour, r) {
  ctx.beginPath();
  ctx.moveTo(0, H);
  const pts = 14;
  let y = y0;
  for (let i = 0; i <= pts; i++) {
    y = y0 + (r() - 0.5) * amp * (i % 2 ? 1 : 0.6);
    ctx.lineTo((i / pts) * W, y * H);
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
}

function vgrad(ctx, H, stops) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  return g;
}

export const SAMPLES = [
  {
    id: 'dusk',
    name: 'Dusk ridges',
    draw(ctx, W, H) {
      const r = rng(7);
      ctx.fillStyle = vgrad(ctx, H, [[0, '#1d1640'], [0.45, '#6b3a73'], [0.72, '#e07a5f'], [1, '#f6c28b']]);
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffd9a0';
      ctx.beginPath();
      ctx.arc(W * 0.68, H * 0.6, H * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ['#8c4a6e', '#5e2f5c', '#3c1f47', '#241433', '#140b1f'].forEach((c, i) => ridge(ctx, W, H, 0.55 + i * 0.09, 0.12 - i * 0.01, c, r));
    },
  },
  {
    id: 'tide',
    name: 'Tidepool',
    draw(ctx, W, H) {
      const r = rng(11);
      ctx.fillStyle = vgrad(ctx, H, [[0, '#0f7c8c'], [0.5, '#05445e'], [1, '#021826']]);
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = '#e0fbff';
      for (let i = 0; i < 7; i++) {
        const x = W * (0.1 + r() * 0.8);
        ctx.beginPath();
        ctx.moveTo(x - W * 0.02, 0);
        ctx.lineTo(x + W * 0.03, 0);
        ctx.lineTo(x + W * (0.1 + r() * 0.1), H);
        ctx.lineTo(x - W * 0.08, H);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#0b3b2e';
      ctx.lineCap = 'round';
      for (let i = 0; i < 16; i++) {
        const x = W * r();
        ctx.lineWidth = H * (0.012 + r() * 0.012);
        ctx.beginPath();
        ctx.moveTo(x, H);
        ctx.bezierCurveTo(x + W * 0.05, H * 0.8, x - W * 0.05, H * 0.65, x + W * 0.02 * (r() - 0.5), H * (0.45 + r() * 0.2));
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(224,251,255,.45)';
      for (let i = 0; i < 40; i++) {
        ctx.lineWidth = H * 0.002;
        ctx.beginPath();
        ctx.arc(W * r(), H * r(), H * (0.004 + r() * 0.012), 0, Math.PI * 2);
        ctx.stroke();
      }
    },
  },
  {
    id: 'sakura',
    name: 'Sakura',
    draw(ctx, W, H) {
      const r = rng(5);
      ctx.fillStyle = vgrad(ctx, H, [[0, '#fff4ec'], [1, '#fbd3d9']]);
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#5b3a3a';
      ctx.lineCap = 'round';
      const branch = (x, y, a, len, w, d) => {
        if (d > 7 || w < 0.6) return;
        const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        if (d > 3) {
          ctx.fillStyle = ['#f7a1b5', '#f28ca5', '#fcc5d2'][d % 3];
          for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            ctx.arc(x2 + (r() - 0.5) * len, y2 + (r() - 0.5) * len, H * (0.008 + r() * 0.01), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        branch(x2, y2, a - 0.35 - r() * 0.3, len * 0.78, w * 0.68, d + 1);
        branch(x2, y2, a + 0.25 + r() * 0.3, len * 0.72, w * 0.66, d + 1);
      };
      branch(0, H * 0.25, 0.15, W * 0.16, H * 0.03, 0);
      branch(W, H * 0.1, Math.PI - 0.5, W * 0.12, H * 0.022, 1);
      ctx.fillStyle = '#f28ca5';
      for (let i = 0; i < 60; i++) {
        ctx.beginPath();
        ctx.ellipse(W * r(), H * (0.4 + r() * 0.6), H * 0.008, H * 0.004, r() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    id: 'fog',
    name: 'Paper fog',
    draw(ctx, W, H) {
      const r = rng(3);
      ctx.fillStyle = vgrad(ctx, H, [[0, '#ecebe7'], [1, '#d6d3cd']]);
      ctx.fillRect(0, 0, W, H);
      ['#c9c6bf', '#b5b2ab', '#9e9b95', '#85837e'].forEach((c, i) => ridge(ctx, W, H, 0.62 + i * 0.1, 0.06, c, r));
      ctx.fillStyle = '#5f5d59';
      for (let i = 0; i < 26; i++) {
        const x = W * r(), h = H * (0.05 + r() * 0.07), b = H * (0.9 + r() * 0.1);
        ctx.beginPath();
        ctx.moveTo(x, b - h);
        ctx.lineTo(x + h * 0.25, b);
        ctx.lineTo(x - h * 0.25, b);
        ctx.fill();
      }
    },
  },
  {
    id: 'neon',
    name: 'Neon grid',
    draw(ctx, W, H) {
      ctx.fillStyle = vgrad(ctx, H, [[0, '#07021a'], [0.55, '#2a0845'], [0.56, '#0b0221'], [1, '#05010f']]);
      ctx.fillRect(0, 0, W, H);
      const cx = W / 2, cy = H * 0.55, rad = H * 0.24;
      const sun = ctx.createLinearGradient(0, cy - rad, 0, cy);
      sun.addColorStop(0, '#ffd166');
      sun.addColorStop(1, '#ff2e88');
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, rad, Math.PI, 0);
      ctx.clip();
      ctx.fillStyle = sun;
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad);
      ctx.fillStyle = '#2a0845';
      for (let i = 0; i < 6; i++) ctx.fillRect(cx - rad, cy - rad * 0.45 + i * rad * 0.09, rad * 2, rad * 0.012 * (i + 1));
      ctx.restore();
      ctx.strokeStyle = '#19e3ff';
      ctx.lineWidth = Math.max(1, H * 0.002);
      for (let i = -12; i <= 12; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * W * 0.01, cy);
        ctx.lineTo(cx + i * W * 0.12, H);
        ctx.stroke();
      }
      for (let i = 0; i < 10; i++) {
        const y = cy + (H - cy) * ((i / 10) ** 2);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    },
  },
  {
    id: 'moss',
    name: 'Moss',
    draw(ctx, W, H) {
      const r = rng(19);
      ctx.fillStyle = vgrad(ctx, H, [[0, '#1f2a1c'], [1, '#0e140d']]);
      ctx.fillRect(0, 0, W, H);
      const greens = ['#34452c', '#405536', '#4f6a3f', '#5d7a48', '#6f8b52'];
      for (let i = 0; i < 260; i++) {
        const x = W * r(), y = H * r(), s = H * (0.02 + r() * 0.05);
        ctx.fillStyle = greens[Math.floor(r() * greens.length)];
        ctx.beginPath();
        ctx.ellipse(x, y, s, s * 0.45, r() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
];

/** Draw a sample into a new canvas and return {rgba, width, height, canvas}. */
export function renderSample(sample, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  sample.draw(ctx, width, height);
  return { canvas, width, height, rgba: ctx.getImageData(0, 0, width, height).data };
}
