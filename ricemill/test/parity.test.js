// Parity with caelestia-cli: same colours, bit for bit. Fixtures come from
// scripts/reference/caelestia_reference.py (see scripts/make-fixtures.mjs).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyse } from '../src/engine/image.js';
import { FLAVOURS, MODES, VARIANTS, genScheme, hexToHct } from '../src/engine/scheme.js';
import { wallpaper } from './fixtures/wallpapers.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const sha = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
const schemes = fixture('schemes.json');
const images = fixture('images.json');

test('sample schemes match caelestia exactly (readable diff)', () => {
  assert.deepEqual(genScheme({ mode: 'dark', variant: 'content', flavour: 'default' }, hexToHct('7171ac')), schemes.samples['7171ac']);
  // Yellow neutral palette at tone 99: exercises both parity patches in vendor/.
  assert.deepEqual(genScheme({ mode: 'light', variant: 'tonalspot', flavour: 'default' }, hexToHct('d6cb4d')), schemes.samples.d6cb4d);
});

// Known divergences, kept deliberately small and explicit.
//
// The colour maths here runs in V8, the reference runs on CPython + glibc libm.
// Functions like cbrt, atan2, pow and exp can differ in the last bit between the
// two (measured on 50,000 random inputs: V8 and glibc disagree on 3% (sin) to
// 48% (cbrt) of them; glibc itself also differs between FMA and non-FMA CPUs). Almost
// always those bits vanish when colours are rounded to 8-bit sRGB. Near white,
// though, HCT's gamut solver is chaotic: one ULP in the hue can move a tone-99
// neutral from fffbff to ffffd3. That is what the entries below are. They are
// 2 of the 4,248 fixture combinations (light/neutral surfaces of one seed); the
// other 4,246 match caelestia byte for byte.
const KNOWN_LIBM_DIVERGENCES = new Set([
  '707517 light/neutral/default',
  '707517 light/neutral/hard',
]);

test(`all 36 mode/variant/flavour combinations match for ${Object.keys(schemes.hashes).length} seeds`, () => {
  const bad = [];
  let checked = 0;
  for (const [seed, expected] of Object.entries(schemes.hashes)) {
    for (const mode of MODES) for (const variant of VARIANTS) for (const flavour of FLAVOURS) {
      const key = `${mode}/${variant}/${flavour}`;
      const got = sha(genScheme({ mode, variant, flavour }, hexToHct(seed))).slice(0, 16);
      checked++;
      if (got !== expected[key] && !KNOWN_LIBM_DIVERGENCES.has(`${seed} ${key}`)) bad.push(`${seed} ${key}`);
    }
  }
  assert.equal(checked, Object.keys(schemes.hashes).length * 36);
  assert.deepEqual(bad, []);
});

test(`wallpaper -> seed/variant/mode/scheme matches caelestia for ${images.length} wallpapers`, () => {
  for (const ref of images) {
    const w = wallpaper(ref.index);
    const a = analyse(w.rgba, w.width, w.height);
    assert.equal(a.seedHex, ref.seed, `${ref.name}: seed`);
    assert.equal(a.variant, ref.variant, `${ref.name}: variant (colourfulness ${ref.colourfulness})`);
    assert.equal(a.mode, ref.mode, `${ref.name}: mode`);
    const colours = genScheme({ mode: a.mode, variant: a.variant, flavour: 'default' }, a.seed);
    assert.equal(sha(colours), ref.schemeHash, `${ref.name}: scheme`);
  }
});
