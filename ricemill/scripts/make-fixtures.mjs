// Regenerates test/fixtures/{schemes,images}.json from the Python reference.
//   PYTHON=/path/to/venv/bin/python node scripts/make-fixtures.mjs
// The venv needs `pip install materialyoucolor pillow` (the same libraries caelestia-cli uses).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mulberry32, wallpaper, WALLPAPER_COUNT } from '../test/fixtures/wallpapers.mjs';

const python = process.env.PYTHON || 'python3';
const ref = new URL('./reference/caelestia_reference.py', import.meta.url).pathname;
const fixtures = new URL('../test/fixtures/', import.meta.url).pathname;
const run = (mode, input) =>
  JSON.parse(execFileSync(python, ['-I', ref, mode], { input: JSON.stringify(input), maxBuffer: 1 << 30 }).toString());
export const sha = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex');

// Seeds: fixed edge cases + pseudo-random colours, yellow/cyan/grey heavy (where specs branch).
const rnd = mulberry32(42);
const hex = (n) => n.toString(16).padStart(6, '0');
const seeds = ['7171ac', '000000', 'ffffff', 'ff0000', '00ff00', '0000ff', '808080', 'd6cb4d', '65ce0c', '390062'];
while (seeds.length < 120) {
  const r = rnd();
  if (r < 0.5) seeds.push(hex(Math.floor(rnd() * 0x1000000)));
  else {
    const v = Math.floor(rnd() * 256);
    const d = () => Math.max(0, Math.min(255, v + Math.floor(rnd() * 60) - 30));
    seeds.push(hex((d() << 16) | (d() << 8) | (r < 0.75 ? d() : Math.floor(rnd() * 80))));
  }
}
console.log(`schemes: ${seeds.length} seeds x 36 combinations ...`);
const schemes = run('schemes', seeds);
writeFileSync(
  join(fixtures, 'schemes.json'),
  JSON.stringify({
    generatedBy: 'scripts/make-fixtures.mjs + scripts/reference/caelestia_reference.py',
    // seed -> { "mode/variant/flavour": first 16 hex chars of sha256(JSON colours) }
    hashes: Object.fromEntries(Object.entries(schemes).map(([s, combos]) => [
      s, Object.fromEntries(Object.entries(combos).map(([k, v]) => [k, sha(v).slice(0, 16)])),
    ])),
    samples: { '7171ac': schemes['7171ac']['dark/content/default'], d6cb4d: schemes.d6cb4d['light/tonalspot/default'] },
  }, null, 1),
);

console.log(`images: ${WALLPAPER_COUNT} wallpapers ...`);
const dir = mkdtempSync(join(tmpdir(), 'ricemill-'));
const items = [];
for (let i = 0; i < WALLPAPER_COUNT; i++) {
  const w = wallpaper(i);
  const path = join(dir, `${w.name}.rgba`);
  writeFileSync(path, w.rgba);
  items.push({ index: i, name: w.name, width: w.width, height: w.height, path });
}
const images = run('images', items).map((r, i) => ({
  index: items[i].index, name: r.name, seed: r.seed, variant: r.variant, mode: r.mode,
  colourfulness: r.colourfulness, schemeHash: sha(r.colours),
}));
writeFileSync(join(fixtures, 'images.json'), JSON.stringify(images, null, 1));
console.log('done');
