import { analyse } from '../engine/image.js';
import { VARIANTS, genScheme, hexToHct, toHex } from '../engine/scheme.js';
import { desktopHTML } from './desktop.js';
import { buildFiles, installScript, schemeJson, zip } from './export.js';
import { SAMPLES, renderSample } from './samples.js';
import templates from './templates.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const VARIANT_NAMES = { tonalspot: 'Tonal spot', vibrant: 'Vibrant', expressive: 'Expressive', fidelity: 'Fidelity', fruitsalad: 'Fruit salad', monochrome: 'Monochrome', neutral: 'Neutral', rainbow: 'Rainbow', content: 'Content' };
const SCREEN_W = 1280;

const S = {
  source: null, // { kind: 'sample'|'image'|'video'|'seed', name }
  a: null, // analysis of the current wallpaper frame
  seed: null, // Hct
  variant: 'auto',
  mode: 'auto',
  flavour: 'default',
  file: 'scheme.json',
  colours: null,
  opts: null,
};

try {
  const saved = JSON.parse(localStorage.getItem('ricemill:v1') || '{}');
  if (saved.variant === 'auto' || VARIANTS.includes(saved.variant)) S.variant = saved.variant;
  if (['auto', 'dark', 'light'].includes(saved.mode)) S.mode = saved.mode;
  if (['default', 'hard'].includes(saved.flavour)) S.flavour = saved.flavour;
} catch { /* storage unavailable: defaults are fine */ }

// Inside claude.ai the page saves files through the host's `downloads` capability;
// opened as a plain file it falls back to an <a download> link.
let downloadsP = null;
const downloadsCap = () => {
  if (!downloadsP && window.claude?.use) downloadsP = window.claude.use('downloads').catch(() => null);
  return downloadsP ?? Promise.resolve(null);
};
downloadsCap();

// ---------- desktop ----------
const screen = $('screen');
screen.innerHTML = desktopHTML();
const desk = $('desk');
const deskObserver = new ResizeObserver(() => { screen.style.transform = `scale(${desk.clientWidth / SCREEN_W})`; });
deskObserver.observe(desk);

function setWall(el) {
  const wall = $('wall');
  for (const old of wall.querySelectorAll('video')) old.pause();
  wall.replaceChildren(el);
}

// ---------- wallpaper sources ----------
let token = 0; // ignore results of loads that a newer load replaced

async function useFrame(rgba, width, height) {
  S.a = analyse(rgba, width, height);
  S.seed = S.a.seed;
  render();
}

async function loadSample(sample) {
  const my = ++token;
  const full = renderSample(sample, 1920, 1200);
  if (my !== token) return;
  S.source = { kind: 'sample', name: sample.name };
  $('framepick').hidden = true;
  setWall(full.canvas);
  await useFrame(full.rgba, full.width, full.height);
  caption(`Sample wallpaper “${sample.name}”, drawn in your browser. Your own files stay in this tab: nothing is uploaded.`);
  for (const b of $('samples').children) b.setAttribute('aria-pressed', String(b.dataset.id === sample.id));
}

function frameOf(source, width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
}

async function loadImage(file) {
  const my = ++token;
  let bmp;
  try {
    bmp = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } catch {
    try { bmp = await createImageBitmap(file); } catch { return say(`Could not read “${file.name}” as an image.`); }
  }
  if (my !== token) return;
  const rgba = frameOf(bmp, bmp.width, bmp.height);
  const img = new Image();
  img.alt = '';
  img.src = URL.createObjectURL(file);
  S.source = { kind: 'image', name: file.name };
  $('framepick').hidden = true;
  setWall(img);
  await useFrame(rgba, bmp.width, bmp.height);
  caption(`${file.name}, ${bmp.width} × ${bmp.height}. Read in this tab, never uploaded.`);
  clearSamples();
}

const once = (el, ev) => new Promise((ok, fail) => {
  el.addEventListener(ev, ok, { once: true });
  el.addEventListener('error', () => fail(new Error('media error')), { once: true });
});

let grabber = null;
async function grabVideoFrame(t) {
  const my = token;
  grabber.currentTime = t;
  await once(grabber, 'seeked');
  if (my !== token) return;
  await useFrame(frameOf(grabber, grabber.videoWidth, grabber.videoHeight), grabber.videoWidth, grabber.videoHeight);
  $('frameOut').value = `${t.toFixed(1)} s`;
}

async function loadVideo(file) {
  ++token;
  const url = URL.createObjectURL(file);
  const make = () => Object.assign(document.createElement('video'), { src: url, muted: true, playsInline: true, preload: 'auto' });
  const shown = make();
  shown.loop = true;
  grabber = make();
  try { await once(grabber, 'loadeddata'); } catch { return say(`Could not play “${file.name}” in this browser.`); }
  S.source = { kind: 'video', name: file.name };
  setWall(shown);
  shown.play().catch(() => {});
  const range = $('frameT');
  range.max = String(Math.max(0, grabber.duration || 0));
  range.value = '0';
  $('framepick').hidden = !(grabber.duration > 0.1);
  await grabVideoFrame(0);
  caption(`${file.name}, ${grabber.videoWidth} × ${grabber.videoHeight}. Colours come from the frame you pick, the first by default.`);
  clearSamples();
}

function seedWallpaper() {
  // A soft wallpaper painted from the scheme itself, for seeds typed by hand or opened from a link.
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 800;
  const ctx = c.getContext('2d');
  const k = S.colours;
  const g = ctx.createLinearGradient(0, 0, 1280, 800);
  g.addColorStop(0, `#${k.primaryContainer}`);
  g.addColorStop(0.55, `#${k.surfaceContainerHigh}`);
  g.addColorStop(1, `#${k.tertiaryContainer}`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1280, 800);
  [['primary', 980, 220, 260], ['tertiary', 300, 640, 300], ['secondary', 760, 760, 200]].forEach(([n, x, y, r]) => {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `#${k[n]}aa`);
    rg.addColorStop(1, `#${k[n]}00`);
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 1280, 800);
  });
  setWall(c);
}

function useSeed(hex, fromLink = false) {
  ++token;
  S.a = null;
  S.seed = hexToHct(hex);
  S.source = { kind: 'seed', name: `#${hex}` };
  $('framepick').hidden = true;
  clearSamples();
  render();
  seedWallpaper();
  caption(fromLink ? `Opened from a link: seed #${hex}. Drop a wallpaper to start from a picture instead.` : `Seed #${hex}, typed by hand. The wallpaper is painted from the scheme.`);
}

function openFile(file) {
  if (!file) return;
  if (file.type.startsWith('video/')) loadVideo(file);
  else loadImage(file);
}

// ---------- rendering ----------
const viewerQuery = matchMedia('(prefers-color-scheme: dark)');
const viewerMode = () => {
  const t = document.documentElement.dataset.theme;
  return t === 'light' || t === 'dark' ? t : viewerQuery.matches ? 'dark' : 'light';
};

const PAGE_VARS = { bg: 'surface', bg2: 'surfaceContainerLow', panel: 'surfaceContainer', panel2: 'surfaceContainerHighest', ink: 'onSurface', muted: 'onSurfaceVariant', line: 'outlineVariant', acc: 'primary', onacc: 'onPrimary', accc: 'primaryContainer', onaccc: 'onPrimaryContainer', tert: 'tertiary' };

function effective() {
  const auto = S.a ? { variant: S.a.variant, mode: S.a.mode } : { variant: 'tonalspot', mode: 'dark' };
  return {
    auto,
    variant: S.variant === 'auto' ? auto.variant : S.variant,
    mode: S.mode === 'auto' ? auto.mode : S.mode,
    flavour: S.flavour,
  };
}

function render() {
  if (!S.seed) return;
  const e = effective();
  S.opts = { mode: e.mode, variant: e.variant, flavour: e.flavour };
  S.colours = genScheme(S.opts, S.seed);
  for (const [k, v] of Object.entries(S.colours)) screen.style.setProperty(`--${k}`, `#${v}`);

  const pm = viewerMode();
  const page = pm === e.mode ? S.colours : genScheme({ ...S.opts, mode: pm }, S.seed);
  const root = document.documentElement.style;
  for (const [v, k] of Object.entries(PAGE_VARS)) root.setProperty(`--${v}`, `#${page[k]}`);

  renderControls(e);
  renderSteps();
  renderPalette();
  renderFiles();
  if (S.source?.kind === 'seed' && !S.a) seedWallpaper();
  try { localStorage.setItem('ricemill:v1', JSON.stringify({ variant: S.variant, mode: S.mode, flavour: S.flavour })); } catch { /* ignore */ }
  const sample = S.source?.kind === 'sample' ? SAMPLES.find((x) => x.name === S.source.name) : null;
  const name = `${sample ? `w-${sample.id}` : `s-${seedHex()}`}-${S.variant}-${S.mode}-${S.flavour}`;
  lastHash = name;
  if (location.hash.slice(1) !== name) { try { history.replaceState(null, '', `#${name}`); } catch { /* sandboxed */ } }
}

const seedHex = () => toHex(S.seed.toInt());
let lastHash = '';

function seg(el, items, current, onPick) {
  el.innerHTML = items.map(([value, label]) =>
    `<button type="button" role="radio" data-v="${esc(value)}" aria-checked="${value === current}">${label}</button>`).join('');
  el.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (b) onPick(b.dataset.v);
  };
}

function renderControls(e) {
  seg($('variant'), [['auto', `Auto <small>${esc(VARIANT_NAMES[e.auto.variant])}</small>`], ...VARIANTS.map((v) => [v, VARIANT_NAMES[v]])], S.variant, (v) => { S.variant = v; render(); });
  seg($('mode'), [['auto', `Auto <small>${e.auto.mode}</small>`], ['dark', 'Dark'], ['light', 'Light']], S.mode, (v) => { S.mode = v; render(); });
  seg($('flavour'), [['default', 'Default'], ['hard', 'Hard']], S.flavour, (v) => { S.flavour = v; render(); });
  const hex = seedHex();
  $('seedSw').style.background = `#${hex}`;
  if (document.activeElement !== $('seedIn')) $('seedIn').value = `#${hex}`;
  $('seedWhy').textContent = S.a ? 'Picked from the wallpaper. Type to override.' : 'Typed or linked. Drop a wallpaper to pick one.';
}

function renderSteps() {
  const a = S.a;
  const c = $('thumb');
  const ctx = c.getContext('2d');
  if (a) {
    c.width = a.thumb.width;
    c.height = a.thumb.height;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(a.thumb.rgba), a.thumb.width, a.thumb.height), 0, 0);
    $('thumbNote').textContent = `Shrunk to ${a.thumb.width} × ${a.thumb.height} with nearest-neighbour sampling, saved as JPEG at quality 75 and read back, exactly as caelestia-cli does.`;
    const total = [...a.quantized.values()].reduce((s, n) => s + n, 0);
    const top = [...a.quantized].sort((x, y) => y[1] - x[1]).slice(0, 8);
    const max = top[0][1];
    $('pop').innerHTML = top.map(([argb, n]) =>
      `<div><i style="width:${(100 * n / max).toFixed(1)}%;background:#${toHex(argb)}"></i><span>${(100 * n / total).toFixed(1)}%</span></div>`).join('');
    $('popNote').textContent = `${a.quantized.size} colours left after Wu's quantizer and 100 rounds of weighted k-means seeded by glibc's rand(). The eight largest are shown.`;
  } else {
    $('pop').innerHTML = '<div>Open a wallpaper to see its colours</div>';
  }
  c.hidden = !a;
  $('thumbEmpty').hidden = !!a;
  $('pickSw').style.background = `#${seedHex()}`;
  $('pickHct').innerHTML = `<dt>Hue</dt><dd>${S.seed.hue.toFixed(1)}°</dd><dt>Chroma</dt><dd>${S.seed.chroma.toFixed(1)}</dd><dt>Tone</dt><dd>${S.seed.tone.toFixed(1)}</dd><dt>Hex</dt><dd>#${seedHex()}</dd>`;
  const cf = a ? a.colourfulness : null, tone = a ? a.tone : null;
  $('gC').style.left = `${Math.min(100, (cf ?? 0) / 40 * 100)}%`;
  $('gCv').textContent = a ? `${cf.toFixed(1)} → ${VARIANT_NAMES[a.variant].toLowerCase()}` : '–';
  $('gT').style.left = `${Math.min(100, tone ?? 0)}%`;
  $('gTv').textContent = a ? `${tone.toFixed(1)} → ${a.mode}` : '–';
}

const GROUPS = [
  ['Surfaces', ['background', 'surfaceDim', 'surface', 'surfaceBright', 'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest', 'surfaceVariant', 'inverseSurface', 'onSurface', 'onSurfaceVariant', 'outline', 'outlineVariant']],
  ['Primary', ['primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'primaryFixed', 'primaryFixedDim', 'inversePrimary']],
  ['Secondary', ['secondary', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer']],
  ['Tertiary', ['tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer']],
  ['Status', ['error', 'onError', 'errorContainer', 'onErrorContainer', 'success', 'onSuccess', 'successContainer', 'onSuccessContainer']],
  ['Terminal', Array.from({ length: 16 }, (_, i) => `term${i}`)],
  ['Named', ['rosewater', 'flamingo', 'pink', 'mauve', 'red', 'maroon', 'peach', 'yellow', 'green', 'teal', 'sky', 'sapphire', 'blue', 'lavender']],
];

function renderPalette() {
  $('palette').innerHTML = GROUPS.map(([title, keys]) => `<div class="group"><h3>${title}</h3><div class="sw">${keys.map((k) => {
    const v = S.colours[k].toLowerCase();
    return `<button type="button" data-copy="${v}" title="Copy #${v}"><i style="background:#${v}"></i><b>${k}</b><code>#${v}</code></button>`;
  }).join('')}</div></div>`).join('');
}

const baseName = () => `ricemill-${seedHex()}-${S.opts.variant}-${S.opts.mode}${S.opts.flavour === 'hard' ? '-hard' : ''}`;
const describe = () => `${S.opts.variant} ${S.opts.mode} ${S.opts.flavour} from #${seedHex()}${S.source ? ` (${S.source.name})` : ''}`;

function bundle() {
  const files = buildFiles(S.opts, S.colours, templates);
  const readme = `Ricemill theme: ${describe()}

Each file is what caelestia-cli writes for the same app. To install:

  sh install.sh           # shows what it would do, writes nothing
  sh install.sh --apply   # writes the files, backing up what it replaces

Only apps whose config directory already exists are touched.
hypr/current.lua or hypr/current.conf: Hyprland reads one of them
depending on whether your config is Lua (hyprland.lua) or hyprlang.

Made with Ricemill (GPL-3.0). Templates from caelestia-cli (GPL-3.0).
`;
  return [...files, { path: 'install.sh', label: 'Installer', content: installScript(files, describe()), executable: true }, { path: 'README.txt', label: 'Read me', content: readme }];
}

function renderFiles() {
  const files = bundle();
  if (!files.some((f) => f.path === S.file)) S.file = 'scheme.json';
  $('filelist').innerHTML = files.map((f) =>
    `<button type="button" role="option" data-path="${esc(f.path)}" aria-selected="${f.path === S.file}">${esc(f.label)}<small>${esc(f.path)}</small></button>`).join('');
  const f = files.find((x) => x.path === S.file);
  $('fvPath').textContent = f.path;
  $('fvDest').textContent = f.dest ? `→ ${[].concat(f.dest).join(', ').replace(/\$CONFIG/g, '~/.config').replace(/\$STATE/g, '~/.local/state').replace(/\$DATA/g, '~/.local/share')}` : '';
  // Escape sequences are invisible; show them the way `cat -v` would.
  $('fvBody').textContent = f.path === 'sequences.txt' ? f.content.replace(/\x1b/g, '^[').replace(/\^\[\\/g, '^[\\\n') : f.content;
  const n = baseName();
  $('installCmd').textContent = `unzip ${n}.zip -d ${n}\nsh ${n}/install.sh            # prints the plan\nsh ${n}/install.sh --apply    # writes the files, with backups`;
}

// ---------- actions ----------
function say(text) { $('msg').textContent = text; }
function caption(text) { $('caption').textContent = text; }
function clearSamples() { for (const b of $('samples').children) b.setAttribute('aria-pressed', 'false'); }

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    say(`Copied ${what}.`);
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand?.('copy');
    t.remove();
    say(ok ? `Copied ${what}.` : `Copying is blocked here. Select the text and copy it by hand.`);
  }
}

async function download() {
  if (!S.colours) return;
  const n = baseName();
  const data = zip(bundle().map((f) => ({ ...f, path: `${n}/${f.path}` })));
  const filename = `${n}.zip`;
  const downloads = await downloadsCap();
  if (downloads) {
    try {
      await downloads.save({ filename, data: new Blob([data], { type: 'application/zip' }) });
      say(`Saved ${filename}.`);
    } catch (err) {
      const code = err?.code;
      say(code === 'declined' ? 'Download cancelled.' : code === 'rate_limited' ? 'A save is already open. Try again in a moment.' : 'Saving files is not available here. Copy the files below instead.');
    }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/zip' }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  say(`Downloading ${filename}.`);
}

$('file').addEventListener('change', (ev) => { openFile(ev.target.files[0]); ev.target.value = ''; });
$('frameT').addEventListener('change', (ev) => { if (grabber) grabVideoFrame(Number(ev.target.value)); });
$('frameT').addEventListener('input', (ev) => { $('frameOut').value = `${Number(ev.target.value).toFixed(1)} s`; });
$('dl').addEventListener('click', download);
$('copyJson').addEventListener('click', () => S.colours && copy(schemeJson(S.opts, S.colours), 'scheme.json'));
// Inside a frame (as an artifact) location.href is the frame's own address, not one to share:
// the host's address bar follows the hash instead, so offer the palette there.
const framed = (() => { try { return window.top !== window; } catch { return true; } })();
if (framed) $('copyLink').textContent = 'Copy palette';
$('copyLink').addEventListener('click', () => (framed
  ? S.colours && copy(Object.entries(S.colours).map(([k, v]) => `${k} ${v}`).join('\n') + '\n', 'the palette')
  : copy(location.href, 'a link to this scheme')));
$('copyFile').addEventListener('click', () => {
  const f = bundle().find((x) => x.path === S.file);
  if (f) copy(f.content, f.path);
});
$('filelist').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  S.file = b.dataset.path;
  renderFiles();
});
$('palette').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-copy]');
  if (b) copy(`#${b.dataset.copy}`, `#${b.dataset.copy}`);
});
$('seedIn').addEventListener('change', (ev) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(ev.target.value.trim());
  if (m) useSeed(m[1].toLowerCase());
  else say('A seed is six hex digits, like #7171ac.');
});

// Drag and drop anywhere on the page.
let dragDepth = 0;
addEventListener('dragenter', (ev) => { ev.preventDefault(); dragDepth++; desk.classList.add('drag'); });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; desk.classList.remove('drag'); } });
addEventListener('dragover', (ev) => ev.preventDefault());
addEventListener('drop', (ev) => {
  ev.preventDefault();
  dragDepth = 0;
  desk.classList.remove('drag');
  openFile(ev.dataTransfer?.files?.[0]);
});

new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
viewerQuery.addEventListener('change', render);

// Sample chips.
$('samples').innerHTML = SAMPLES.map((s) => `<button type="button" data-id="${s.id}" aria-pressed="false" title="${esc(s.name)}" aria-label="Sample: ${esc(s.name)}"></button>`).join('');
for (const b of $('samples').children) {
  const s = SAMPLES.find((x) => x.id === b.dataset.id);
  b.append(renderSample(s, 160, 100).canvas);
  b.addEventListener('click', () => loadSample(s));
}

// Links: #s-<hex>-<variant>-<mode>-<flavour> for a seed, #w-<sample>-... for a sample wallpaper.
function fromHash() {
  const m = /^#([sw])-([0-9a-z]+)-(auto|[a-z]+)-(auto|dark|light)-(default|hard)$/.exec(location.hash);
  if (!m || (m[3] !== 'auto' && !VARIANTS.includes(m[3]))) return false;
  const sample = m[1] === 'w' ? SAMPLES.find((x) => x.id === m[2]) : null;
  if (m[1] === 's' && !/^[0-9a-f]{6}$/.test(m[2])) return false;
  if (m[1] === 'w' && !sample) return false;
  if (location.hash.slice(1) === lastHash) return true;
  [S.variant, S.mode, S.flavour] = [m[3], m[4], m[5]];
  if (sample) loadSample(sample);
  else useSeed(m[2], true);
  return true;
}
addEventListener('hashchange', fromHash);

if (!fromHash()) loadSample(SAMPLES[0]);
