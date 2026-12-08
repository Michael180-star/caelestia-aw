"""Reference implementation used to generate ricemill's parity fixtures.

This is a hand transcription of caelestia-cli (https://github.com/caelestia-dots/cli, GPL-3.0):
  utils/material/generator.py  gen_scheme()
  utils/material/score.py      Score.score()
  utils/colourfulness.py       get_variant()
  utils/wallpaper.py           get_thumb(), get_smart_opts()
running on materialyoucolor (PyPI), which is what caelestia itself depends on.

Usage (with `pip install materialyoucolor pillow` in a venv):
  python caelestia_reference.py schemes < seeds.json         -> {seed: {mode/variant/flavour: colours}}
  python caelestia_reference.py images  < images.json        -> [{name, seed, variant, mode, colours}]
images.json is a list of {name, width, height, path} where path holds raw RGBA bytes.
"""

import json
import math
import os
import sys
import tempfile

from materialyoucolor.blend import Blend
from materialyoucolor.dislike.dislike_analyzer import DislikeAnalyzer
from materialyoucolor.dynamiccolor.material_dynamic_colors import MaterialDynamicColors
from materialyoucolor.hct import Hct
from materialyoucolor.quantize import ImageQuantizeCelebi
from materialyoucolor.scheme.scheme_content import SchemeContent
from materialyoucolor.scheme.scheme_expressive import SchemeExpressive
from materialyoucolor.scheme.scheme_fidelity import SchemeFidelity
from materialyoucolor.scheme.scheme_fruit_salad import SchemeFruitSalad
from materialyoucolor.scheme.scheme_monochrome import SchemeMonochrome
from materialyoucolor.scheme.scheme_neutral import SchemeNeutral
from materialyoucolor.scheme.scheme_rainbow import SchemeRainbow
from materialyoucolor.scheme.scheme_tonal_spot import SchemeTonalSpot
from materialyoucolor.scheme.scheme_vibrant import SchemeVibrant
from materialyoucolor.utils.color_utils import argb_from_rgb
from materialyoucolor.utils.math_utils import (
    difference_degrees,
    rotation_direction,
    sanitize_degrees_double,
    sanitize_degrees_int,
)
from PIL import Image

VARIANTS = ["tonalspot", "vibrant", "expressive", "fidelity", "fruitsalad", "monochrome", "neutral", "rainbow", "content"]


def h(x):
    return Hct.from_int(int(f"0xFF{x}", 16))


light_gruvbox = [h(x) for x in "FDF9F3 FF6188 A9DC76 FC9867 FFD866 F47FD4 78DCE8 333034 121212 FF6188 A9DC76 FC9867 FFD866 F47FD4 78DCE8 333034".split()]
dark_gruvbox = [h(x) for x in "282828 CC241D 98971A D79921 458588 B16286 689D6A A89984 928374 FB4934 B8BB26 FABD2F 83A598 D3869B 8EC07C EBDBB2".split()]
light_cat = [h(x) for x in "dc8a78 dd7878 ea76cb 8839ef d20f39 e64553 fe640b df8e1d 40a02b 179299 04a5e5 209fb5 1e66f5 7287fd".split()]
dark_cat = [h(x) for x in "f5e0dc f2cdcd f5c2e7 cba6f7 f38ba8 eba0ac fab387 f9e2af a6e3a1 94e2d5 89dceb 74c7ec 89b4fa b4befe".split()]
kcolours = [{"name": n, "hct": h(x)} for n, x in [("klink", "2980b9"), ("kvisited", "9b59b6"), ("knegative", "da4453"), ("kneutral", "f67400"), ("kpositive", "27ae60")]]
names = "rosewater flamingo pink mauve red maroon peach yellow green teal sky sapphire blue lavender".split()
SCHEMES = dict(content=SchemeContent, expressive=SchemeExpressive, fidelity=SchemeFidelity, fruitsalad=SchemeFruitSalad,
               monochrome=SchemeMonochrome, neutral=SchemeNeutral, rainbow=SchemeRainbow, tonalspot=SchemeTonalSpot)


def lighten(c, a):
    d = (100 - c.tone) * a
    return Hct.from_hct(c.hue, c.chroma + d / 5, c.tone + d)


def darken(c, a):
    d = c.tone * a
    return Hct.from_hct(c.hue, c.chroma - d / 5, c.tone - d)


def grayscale(c, light):
    c = darken(c, 0.35) if light else lighten(c, 0.65)
    c.chroma = 0
    return c


def mix(a, b, w):
    return Hct.from_int(Blend.cam16_ucs(a.to_int(), b.to_int(), w))


def harmonize(f, t, boost):
    rot = min(difference_degrees(f.hue, t.hue) * 0.8, 100)
    hue = sanitize_degrees_double(f.hue + rot * rotation_direction(f.hue, t.hue))
    return Hct.from_hct(hue, f.chroma, f.tone * (1 + boost))


def gen_scheme(mode, variant, flavour, primary):
    is_light = mode == "light"
    colours = {}
    ps = SCHEMES.get(variant, SchemeVibrant)(source_color_hct=primary, is_dark=not is_light, contrast_level=0.0)
    for c in MaterialDynamicColors().all_colors:
        colours[c.name] = c.get_hct(ps)
    if "primaryPaletteKeyColor" in colours:
        for c in "primary", "secondary", "tertiary", "neutral":
            colours[f"{c}_paletteKeyColor"] = colours[f"{c}PaletteKeyColor"]
        colours["neutral_variant_paletteKeyColor"] = colours["neutralVariantPaletteKeyColor"]
    for i, c in enumerate(light_gruvbox if is_light else dark_gruvbox):
        colours[f"term{i}"] = grayscale(c, is_light) if variant == "monochrome" else harmonize(
            c, colours["primary_paletteKeyColor"], (0.35 if i < 8 else 0.2) * (-1 if is_light else 1))
    for i, c in enumerate(light_cat if is_light else dark_cat):
        colours[names[i]] = grayscale(c, is_light) if variant == "monochrome" else harmonize(
            c, colours["primary_paletteKeyColor"], (-0.2 if is_light else 0.05))
    for k in kcolours:
        colours[k["name"]] = harmonize(k["hct"], colours["primary"], 0.1)
        colours[f"{k['name']}Selection"] = harmonize(k["hct"], colours["onPrimaryFixedVariant"], 0.1)
        if variant == "monochrome":
            colours[k["name"]] = grayscale(colours[k["name"]], is_light)
            colours[f"{k['name']}Selection"] = grayscale(colours[f"{k['name']}Selection"], is_light)
    if variant == "neutral":
        for n, c in colours.items():
            colours[n].chroma -= 15
    if flavour == "hard":
        for c in "background", *(k for k in colours.keys() if k.startswith("surface")):
            colours[c] = lighten(colours[c], 0.4) if is_light else darken(colours[c], 0.8)
        colours["term0"] = lighten(colours["term0"], 0.4) if is_light else darken(colours["term0"], 0.9)
    colours["text"] = colours["onBackground"]
    colours["subtext1"] = colours["onSurfaceVariant"]
    colours["subtext0"] = colours["outline"]
    for n, w in [("overlay2", .86), ("overlay1", .71), ("overlay0", .57), ("surface2", .43), ("surface1", .29), ("surface0", .14)]:
        colours[n] = mix(colours["surface"], colours["outline"], w)
    colours["base"] = colours["surface"]
    colours["mantle"] = darken(colours["surface"], 0.03)
    colours["crust"] = darken(colours["surface"], 0.05)
    if flavour == "hard":
        for c in "base", "mantle", "crust":
            colours[c] = lighten(colours[c], 0.4) if is_light else darken(colours[c], 0.9)
        for i in range(3):
            colours[f"overlay{i}"] = lighten(colours[f"overlay{i}"], 0.4) if is_light else darken(colours[f"overlay{i}"], 0.8)
            colours[f"surface{i}"] = lighten(colours[f"surface{i}"], 0.4) if is_light else darken(colours[f"surface{i}"], 0.8)
    colours = {k: hex(v.to_int())[4:] for k, v in colours.items()}
    if is_light:
        colours.update(success="4F6354", onSuccess="FFFFFF", successContainer="D1E8D5", onSuccessContainer="0C1F13")
    else:
        colours.update(success="B5CCBA", onSuccess="213528", successContainer="374B3E", onSuccessContainer="D1E9D6")
    return colours


def score(colors_to_population):
    colors_hct, hue_population, population_sum = [], [0] * 360, 0
    for rgb, population in colors_to_population.items():
        hct = Hct.from_int(rgb)
        colors_hct.append(hct)
        hue_population[int(hct.hue)] += population
        population_sum += population
    excited = [0.0] * 360
    for hue in range(360):
        p = hue_population[hue] / population_sum
        for i in range(hue - 14, hue + 16):
            excited[int(sanitize_degrees_int(i))] += p
    scored = []
    for hct in colors_hct:
        p = excited[int(sanitize_degrees_int(round(hct.hue)))]
        cw = 0.1 if hct.chroma < 48.0 else 0.3
        scored.append({"hct": hct, "score": p * 100.0 * 0.7 + (hct.chroma - 48.0) * cw})
    scored.sort(key=lambda x: x["score"], reverse=True)
    for cutoff in range(20, -1, -1):
        for it in scored:
            if it["hct"].chroma > cutoff and it["hct"].tone > cutoff * 3:
                return DislikeAnalyzer.fix_if_disliked(it["hct"])
    return DislikeAnalyzer.fix_if_disliked(scored[0]["hct"])


def colourfulness(img):
    px = list(img.get_flattened_data() if hasattr(img, "get_flattened_data") else img.getdata())
    rg = [abs(r - g) for r, g, b in px]
    yb = [abs(0.5 * (r + g) - b) for r, g, b in px]
    mean = lambda v: sum(v) / len(v) if v else 0
    std = lambda v, m: math.sqrt(sum((x - m) ** 2 for x in v) / len(v)) if v else 0
    mrg, myb = mean(rg), mean(yb)
    return math.sqrt(std(rg, mrg) ** 2 + std(yb, myb) ** 2) + 0.3 * math.sqrt(mrg ** 2 + myb ** 2)


def analyse_image(item, tmp):
    with open(item["path"], "rb") as f:
        img = Image.frombytes("RGBA", (item["width"], item["height"]), f.read()).convert("RGB")
    img.thumbnail((128, 128), Image.Resampling.NEAREST)  # wallpaper.get_thumb
    thumb = os.path.join(tmp, item["name"] + ".jpg")
    img.save(thumb, "JPEG")
    seed = score(ImageQuantizeCelebi(thumb, 1, 128))  # material/score.py
    with Image.open(thumb) as t:  # wallpaper.get_smart_opts
        cf = colourfulness(t)
        variant = "neutral" if cf < 10 else "content" if cf < 20 else "tonalspot"
        t.thumbnail((1, 1), Image.Resampling.LANCZOS)
        mode = "light" if Hct.from_int(argb_from_rgb(*t.getpixel((0, 0)))).tone > 60 else "dark"
    return {"name": item["name"], "seed": hex(seed.to_int())[4:], "variant": variant, "mode": mode,
            "colourfulness": cf, "colours": gen_scheme(mode, variant, "default", seed)}


if __name__ == "__main__":
    data = json.load(sys.stdin)
    if sys.argv[1] == "schemes":
        out = {s: {f"{m}/{v}/{f}": gen_scheme(m, v, f, h(s)) for m in ("dark", "light") for v in VARIANTS for f in ("default", "hard")} for s in data}
    else:
        tmp = tempfile.mkdtemp()
        out = [analyse_image(item, tmp) for item in data]
    json.dump(out, sys.stdout)
