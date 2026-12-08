// Port of caelestia-cli's `gen_scheme` (src/caelestia/utils/material/generator.py, GPL-3.0).
// Produces the exact same colour map (same keys, same order, same values) as the Python
// implementation running on materialyoucolor 3.x. Verified by test/scheme.parity.test.js.

import {
  Blend,
  Hct,
  MaterialDynamicColors,
  SchemeContent,
  SchemeExpressive,
  SchemeFidelity,
  SchemeFruitSalad,
  SchemeMonochrome,
  SchemeNeutral,
  SchemeRainbow,
  SchemeTonalSpot,
  SchemeVibrant,
  differenceDegrees,
  rotationDirection,
  sanitizeDegreesDouble,
} from '../../vendor/material-color-utilities.js';

export const VARIANTS = [
  'tonalspot',
  'vibrant',
  'expressive',
  'fidelity',
  'fruitsalad',
  'monochrome',
  'neutral',
  'rainbow',
  'content',
];
export const MODES = ['dark', 'light'];
export const FLAVOURS = ['default', 'hard'];

// materialyoucolor's DynamicScheme.DEFAULT_SPEC_VERSION. Variants without a 2025 definition
// fall back to 2021 inside the library, exactly as they do in Python.
const SPEC_VERSION = '2025';

// Same order as materialyoucolor's COLOR_NAMES; output key order matters for scheme.json diffs.
const COLOR_NAMES = [
  'background', 'onBackground', 'surface', 'surfaceDim', 'surfaceBright',
  'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh',
  'surfaceContainerHighest', 'onSurface', 'surfaceVariant', 'onSurfaceVariant', 'outline',
  'outlineVariant', 'inverseSurface', 'inverseOnSurface', 'shadow', 'scrim', 'surfaceTint',
  'primary', 'primaryDim', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'inversePrimary',
  'primaryFixed', 'primaryFixedDim', 'onPrimaryFixed', 'onPrimaryFixedVariant',
  'secondary', 'secondaryDim', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer',
  'secondaryFixed', 'secondaryFixedDim', 'onSecondaryFixed', 'onSecondaryFixedVariant',
  'tertiary', 'tertiaryDim', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer',
  'tertiaryFixed', 'tertiaryFixedDim', 'onTertiaryFixed', 'onTertiaryFixedVariant',
  'error', 'errorDim', 'onError', 'errorContainer', 'onErrorContainer',
  'primaryPaletteKeyColor', 'secondaryPaletteKeyColor', 'tertiaryPaletteKeyColor',
  'neutralPaletteKeyColor', 'neutralVariantPaletteKeyColor', 'errorPaletteKeyColor',
];

const hexToHct = (hex) => Hct.fromInt((0xff000000 | parseInt(hex, 16)) >>> 0);
const list = (s) => s.split(' ').map(hexToHct);

const LIGHT_GRUVBOX = list('FDF9F3 FF6188 A9DC76 FC9867 FFD866 F47FD4 78DCE8 333034 121212 FF6188 A9DC76 FC9867 FFD866 F47FD4 78DCE8 333034');
const DARK_GRUVBOX = list('282828 CC241D 98971A D79921 458588 B16286 689D6A A89984 928374 FB4934 B8BB26 FABD2F 83A598 D3869B 8EC07C EBDBB2');
const LIGHT_CATPPUCCIN = list('dc8a78 dd7878 ea76cb 8839ef d20f39 e64553 fe640b df8e1d 40a02b 179299 04a5e5 209fb5 1e66f5 7287fd');
const DARK_CATPPUCCIN = list('f5e0dc f2cdcd f5c2e7 cba6f7 f38ba8 eba0ac fab387 f9e2af a6e3a1 94e2d5 89dceb 74c7ec 89b4fa b4befe');
const KCOLOURS = [
  ['klink', '2980b9'],
  ['kvisited', '9b59b6'],
  ['knegative', 'da4453'],
  ['kneutral', 'f67400'],
  ['kpositive', '27ae60'],
].map(([name, hex]) => ({ name, hct: hexToHct(hex) }));
const COLOUR_NAMES = [
  'rosewater', 'flamingo', 'pink', 'mauve', 'red', 'maroon', 'peach',
  'yellow', 'green', 'teal', 'sky', 'sapphire', 'blue', 'lavender',
];

function lighten(colour, amount) {
  const diff = (100 - colour.tone) * amount;
  return Hct.from(colour.hue, colour.chroma + diff / 5, colour.tone + diff);
}

function darken(colour, amount) {
  const diff = colour.tone * amount;
  return Hct.from(colour.hue, colour.chroma - diff / 5, colour.tone - diff);
}

function grayscale(colour, light) {
  const c = light ? darken(colour, 0.35) : lighten(colour, 0.65);
  c.chroma = 0;
  return c;
}

function mix(a, b, w) {
  return Hct.fromInt(Blend.cam16Ucs(a.toInt(), b.toInt(), w));
}

function harmonize(from, to, toneBoost) {
  const diff = differenceDegrees(from.hue, to.hue);
  const rotation = Math.min(diff * 0.8, 100);
  const hue = sanitizeDegreesDouble(from.hue + rotation * rotationDirection(from.hue, to.hue));
  return Hct.from(hue, from.chroma, from.tone * (1 + toneBoost));
}

function schemeClass(variant) {
  switch (variant) {
    case 'content': return SchemeContent;
    case 'expressive': return SchemeExpressive;
    case 'fidelity': return SchemeFidelity;
    case 'fruitsalad': return SchemeFruitSalad;
    case 'monochrome': return SchemeMonochrome;
    case 'neutral': return SchemeNeutral;
    case 'rainbow': return SchemeRainbow;
    case 'tonalspot': return SchemeTonalSpot;
    default: return SchemeVibrant;
  }
}

export const toHex = (argb) => (argb >>> 0).toString(16).padStart(8, '0').slice(2);

/**
 * @param {{mode: 'dark'|'light', variant: string, flavour: 'default'|'hard'}} scheme
 * @param {Hct} primary seed colour
 * @returns {Record<string, string>} colour name -> 6 digit lowercase hex (no '#')
 */
export function genScheme(scheme, primary) {
  const isLight = scheme.mode === 'light';
  const mono = scheme.variant === 'monochrome';
  // Values are Hct objects until the end. Some keys intentionally alias the same object
  // (just like the Python dict does), which matters for the in-place chroma edit below.
  const colours = new Map();

  const Scheme = schemeClass(scheme.variant);
  const dyn = new Scheme(primary, !isLight, 0.0, SPEC_VERSION);
  const mdc = new MaterialDynamicColors();
  for (const name of COLOR_NAMES) {
    const colour = mdc[name]();
    if (colour !== undefined) colours.set(name, colour.getHct(dyn));
  }

  // Backwards compatibility with old colour names
  for (const c of ['primary', 'secondary', 'tertiary', 'neutral']) {
    colours.set(`${c}_paletteKeyColor`, colours.get(`${c}PaletteKeyColor`));
  }
  colours.set('neutral_variant_paletteKeyColor', colours.get('neutralVariantPaletteKeyColor'));

  // Harmonize terminal colours
  (isLight ? LIGHT_GRUVBOX : DARK_GRUVBOX).forEach((hct, i) => {
    colours.set(
      `term${i}`,
      mono
        ? grayscale(hct, isLight)
        : harmonize(hct, colours.get('primary_paletteKeyColor'), (i < 8 ? 0.35 : 0.2) * (isLight ? -1 : 1)),
    );
  });

  // Harmonize named colours
  (isLight ? LIGHT_CATPPUCCIN : DARK_CATPPUCCIN).forEach((hct, i) => {
    colours.set(
      COLOUR_NAMES[i],
      mono ? grayscale(hct, isLight) : harmonize(hct, colours.get('primary_paletteKeyColor'), isLight ? -0.2 : 0.05),
    );
  });

  // KColours
  for (const { name, hct } of KCOLOURS) {
    colours.set(name, harmonize(hct, colours.get('primary'), 0.1));
    colours.set(`${name}Selection`, harmonize(hct, colours.get('onPrimaryFixedVariant'), 0.1));
    if (mono) {
      colours.set(name, grayscale(colours.get(name), isLight));
      colours.set(`${name}Selection`, grayscale(colours.get(`${name}Selection`), isLight));
    }
  }

  if (scheme.variant === 'neutral') {
    // In-place edit, applied once per *key*: aliased objects are desaturated twice, as in Python.
    for (const hct of colours.values()) hct.chroma = hct.chroma - 15;
  }

  const hard = scheme.flavour === 'hard';
  // Darken surfaces for hard flavour
  if (hard) {
    const keys = ['background', ...[...colours.keys()].filter((k) => k.startsWith('surface'))];
    for (const k of keys) colours.set(k, isLight ? lighten(colours.get(k), 0.4) : darken(colours.get(k), 0.8));
    colours.set('term0', isLight ? lighten(colours.get('term0'), 0.4) : darken(colours.get('term0'), 0.9));
  }

  // Deprecated (catppuccin-style) names, still used by many templates
  colours.set('text', colours.get('onBackground'));
  colours.set('subtext1', colours.get('onSurfaceVariant'));
  colours.set('subtext0', colours.get('outline'));
  colours.set('overlay2', mix(colours.get('surface'), colours.get('outline'), 0.86));
  colours.set('overlay1', mix(colours.get('surface'), colours.get('outline'), 0.71));
  colours.set('overlay0', mix(colours.get('surface'), colours.get('outline'), 0.57));
  colours.set('surface2', mix(colours.get('surface'), colours.get('outline'), 0.43));
  colours.set('surface1', mix(colours.get('surface'), colours.get('outline'), 0.29));
  colours.set('surface0', mix(colours.get('surface'), colours.get('outline'), 0.14));
  colours.set('base', colours.get('surface'));
  colours.set('mantle', darken(colours.get('surface'), 0.03));
  colours.set('crust', darken(colours.get('surface'), 0.05));

  if (hard) {
    for (const c of ['base', 'mantle', 'crust']) {
      colours.set(c, isLight ? lighten(colours.get(c), 0.4) : darken(colours.get(c), 0.9));
    }
    for (let i = 0; i < 3; i++) {
      for (const n of [`overlay${i}`, `surface${i}`]) {
        colours.set(n, isLight ? lighten(colours.get(n), 0.4) : darken(colours.get(n), 0.8));
      }
    }
  }

  const out = {};
  for (const [k, v] of colours) out[k] = toHex(v.toInt());

  // Extended material
  Object.assign(
    out,
    isLight
      ? { success: '4F6354', onSuccess: 'FFFFFF', successContainer: 'D1E8D5', onSuccessContainer: '0C1F13' }
      : { success: 'B5CCBA', onSuccess: '213528', successContainer: '374B3E', onSuccessContainer: 'D1E9D6' },
  );
  return out;
}

export { Hct, hexToHct };
