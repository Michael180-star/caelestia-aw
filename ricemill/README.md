# Ricemill

Drop in a wallpaper, see the exact theme [caelestia](https://github.com/caelestia-dots) would build from it on a whole desktop, and take the files.

Ricemill is a single web page. It runs caelestia-cli's wallpaper-to-colour-scheme pipeline in the browser, byte for byte. It shows the result on a mock Hyprland desktop: the caelestia bar, foot with fastfetch, btop and an editor, laid out with this repo's gaps, rounding and borders. It then exports the same theme files caelestia-cli writes. Nothing is uploaded: decoding and colour maths run in the tab.

```sh
npm install        # esbuild only
npm run build      # -> dist/ricemill.html, one self-contained file
npm test           # parity, engine and export tests (~45 s)
```

## How exact is it?

Accuracy is the product, so it is tested against a hand transcription of the Python pipeline, `scripts/reference/caelestia_reference.py` (Pillow, materialyoucolor 3.1.0):

| What | Result |
| --- | --- |
| Scheme generation, 118 seeds × 9 variants × 2 modes × 2 flavours | 4,246 / 4,248 identical |
| Wallpaper → seed, variant, mode, scheme (36 synthetic wallpapers, 64–3840 px) | 36 / 36 identical |
| PNG uploaded in Chromium vs Python, end to end | identical |

The two exceptions are near-white light/neutral surfaces of one seed. There, V8 and glibc round `sin`/`cbrt` differently in the last bit and the HCT gamut solver amplifies that. They are listed in `test/parity.test.js` together with the measurements.

To get there, the engine reimplements several pieces exactly rather than approximately:

- Pillow's NEAREST thumbnail, including its accumulated float coordinates
- the JPEG q75 round trip caelestia does before quantizing: a libjpeg-turbo encode (fixed-point colour conversion, h2v2 downsampling, islow FDCT, reciprocal quantization) followed by an stb_image decode
- materialyoucolor's C++ Celebi quantizer, including glibc's `rand()`, C's integer `abs()` on doubles and `std::map` ordering
- caelestia's own scoring and smart variant/mode rules, and Python's round-half-even

`scripts/make-fixtures.mjs` regenerates the fixtures from the reference (it needs a Python with Pillow and materialyoucolor 3.1.0; see the file).

## Layout

```
src/engine/   scheme.js (gen_scheme), image.js (thumbnail, score, smart opts),
              quantize.js (Celebi/WSMeans), jpeg.js (libjpeg-turbo + stb_image)
src/app/      the page: index.html, app.css, main.js, desktop.js (mock desktop),
              samples.js (procedural wallpapers), export.js (files, zip, install.sh)
src/templates caelestia-cli's templates, unchanged
vendor/       material-color-utilities, built by scripts/vendor-mcu.mjs (2 documented patches)
```

## The installer

The zip contains `install.sh`. Run with no arguments, it only prints its plan. With `--apply` it writes each file to the same place caelestia-cli would. It only touches apps whose config directory already exists, backs up every file it replaces to `*.ricemill-<time>.bak`, and stays below `$HOME`, with no sudo and no network. `test/export.test.js` runs it against a fake home directory.

## Licence

GPL-3.0-only, see `LICENSE`. Third-party code and the trademark note are in `NOTICE`.
