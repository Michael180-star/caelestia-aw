// Theme files, byte-compatible with what caelestia-cli writes (utils/theme.py),
// plus a small, dry-run-by-default installer. Pure functions: no DOM here.

/** Python's json.dumps(obj) for flat string maps (", " and ": " separators). */
export function pyJson(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  return `{${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${pyJson(v)}`).join(', ')}}`;
}

export const schemeJson = ({ flavour, mode, variant }, colours) =>
  pyJson({ name: 'dynamic', flavour, mode, variant, colours });

export const schemeTxt = (colours) => Object.entries(colours).map(([k, v]) => `${k} ${v}`).join('\n') + '\n';

export const genConf = (colours) => Object.entries(colours).map(([k, v]) => `$${k} = ${v}\n`).join('');

export const genLua = (colours) => `return {\n${Object.entries(colours).map(([k, v]) => `  ${k} = "${v}",\n`).join('')}}`;

export const genScss = (colours) => Object.entries(colours).map(([k, v]) => `$${k}: #${v};\n`).join('');

/** gen_replace(): every "{{ $name }}" becomes the colour, optionally with '#'. */
export function fillTemplate(template, colours, hash = false) {
  let out = template;
  for (const [name, colour] of Object.entries(colours)) out = out.split(`{{ $${name} }}`).join(hash ? `#${colour}` : colour);
  return out;
}

const ansi = (c, ...i) => `\x1b]${i.join(';')};rgb:${c.slice(0, 2)}/${c.slice(2, 4)}/${c.slice(4, 6)}\x1b\\`;

/** gen_sequences(): OSC 10/11/12/17 and palette 0-18. */
export function genSequences(c) {
  let s = ansi(c.onSurface, 10) + ansi(c.surface, 11) + ansi(c.secondary, 12) + ansi(c.secondary, 17);
  for (let i = 0; i < 16; i++) s += ansi(c[`term${i}`], 4, i);
  return s + ansi(c.primary, 4, 16) + ansi(c.secondary, 4, 17) + ansi(c.tertiary, 4, 18);
}

/**
 * Every file in the bundle. `dest` is where caelestia-cli writes the same file
 * (relative to an XDG base, see install.sh), `needs` is the directory that must
 * already exist for the installer to touch it.
 */
export function buildFiles(opts, colours, templates) {
  const { mode } = opts;
  const t = (name, hash = true) => fillTemplate(templates[name], colours, hash);
  return [
    { path: 'scheme.json', label: 'Caelestia shell', content: schemeJson(opts, colours), dest: '$STATE/caelestia/scheme.json', needs: '$STATE/caelestia' },
    { path: 'scheme.txt', label: 'Plain palette', content: schemeTxt(colours) },
    { path: 'hypr/current.lua', label: 'Hyprland (Lua config)', content: genLua(colours), dest: '$CONFIG/hypr/scheme/current.lua', needs: '$CONFIG/hypr', when: 'lua' },
    { path: 'hypr/current.conf', label: 'Hyprland (hyprlang)', content: genConf(colours), dest: '$CONFIG/hypr/scheme/current.conf', needs: '$CONFIG/hypr', when: 'conf' },
    { path: 'sequences.txt', label: 'Terminal colours', content: genSequences(colours), dest: '$STATE/caelestia/sequences.txt', needs: '$STATE/caelestia' },
    { path: 'btop/caelestia.theme', label: 'btop', content: t('btop.theme'), dest: '$CONFIG/btop/themes/caelestia.theme', needs: '$CONFIG/btop' },
    { path: 'fuzzel/fuzzel.ini', label: 'fuzzel', content: t('fuzzel.ini', false), dest: '$CONFIG/fuzzel/fuzzel.ini', needs: '$CONFIG/fuzzel' },
    { path: 'gtk/gtk.css', label: 'GTK 3 and 4', content: t('gtk.css'), dest: ['$CONFIG/gtk-3.0/gtk.css', '$CONFIG/gtk-4.0/gtk.css'], needs: ['$CONFIG/gtk-3.0', '$CONFIG/gtk-4.0'] },
    { path: 'gtk/thunar.css', label: 'Thunar', content: t('thunar.css'), dest: ['$CONFIG/gtk-3.0/thunar.css', '$CONFIG/gtk-4.0/thunar.css'], needs: ['$CONFIG/gtk-3.0', '$CONFIG/gtk-4.0'] },
    { path: 'qt/caelestia.colors', label: 'Qt (qtengine)', content: t(`qt${mode}.colors`), dest: '$CONFIG/qtengine/caelestia.colors', needs: '$CONFIG/qtengine' },
    { path: 'spicetify/color.ini', label: 'Spotify (spicetify)', content: t(`spicetify-${mode}.ini`, false), dest: '$CONFIG/spicetify/Themes/caelestia/color.ini', needs: '$CONFIG/spicetify' },
    { path: 'nvtop/nvtop.colors', label: 'nvtop', content: t('nvtop.colors'), dest: '$CONFIG/nvtop/nvtop.colors', needs: '$CONFIG/nvtop' },
    { path: 'htop/htoprc', label: 'htop', content: t('htop.theme'), dest: '$CONFIG/htop/htoprc', needs: '$CONFIG/htop' },
    { path: 'cava/config', label: 'cava', content: t('cava.conf'), dest: '$CONFIG/cava/config', needs: '$CONFIG/cava' },
    { path: 'warp/caelestia.yaml', label: 'Warp', content: t('warp.yaml').split('{{ $warp_mode }}').join(mode === 'dark' ? 'darker' : 'lighter'), dest: '$DATA/warp-terminal/themes/caelestia.yaml', needs: '$DATA/warp-terminal' },
    { path: 'colours.scss', label: 'SCSS variables', content: genScss(colours) },
  ];
}

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const shPath = (p) => `"${p.replace(/^\$(STATE|CONFIG|DATA)/, '$$$1')}"`;

/** POSIX sh installer: dry run unless --apply, backs up what it replaces, never leaves $HOME. */
export function installScript(files, meta) {
  const lines = [];
  for (const f of files) {
    if (!f.dest) continue;
    const dests = [].concat(f.dest), needs = [].concat(f.needs);
    dests.forEach((d, i) => {
      const guard = f.when ? `[ "$hypr" = ${f.when} ] && ` : '';
      lines.push(`${guard}put ${shq(f.path)} ${shPath(d)} ${shPath(needs[i] ?? needs[0])}`);
    });
  }
  return `#!/bin/sh
# Ricemill theme installer: ${meta}
#
# Dry run by default: it only prints what it would do.
#   sh install.sh           show the plan
#   sh install.sh --apply   write the files
#
# Writes only below your XDG config/state/data directories, and only for
# programs whose config directory already exists. Any file it replaces is
# copied to <file>.ricemill-<time>.bak first. No sudo, no network, no daemons.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
apply=0
case "\${1:-}" in
  --apply) apply=1 ;;
  ""|--dry-run) ;;
  *) echo "usage: sh install.sh [--apply]" >&2; exit 2 ;;
esac

CONFIG=\${XDG_CONFIG_HOME:-$HOME/.config}
STATE=\${XDG_STATE_HOME:-$HOME/.local/state}
DATA=\${XDG_DATA_HOME:-$HOME/.local/share}
stamp=$(date +%Y%m%d-%H%M%S)
wrote=0

# A Lua Hyprland config reads scheme/current.lua, a hyprlang config current.conf.
if [ -f "$CONFIG/hypr/hyprland.lua" ]; then hypr=lua; else hypr=conf; fi

put() {
  src="$here/$1" dst=$2 need=$3
  if [ ! -d "$need" ]; then
    printf 'skip   %s (no %s)\\n' "$dst" "$need"; return 0
  fi
  if [ -f "$dst" ] && cmp -s "$src" "$dst"; then
    printf 'same   %s\\n' "$dst"; return 0
  fi
  if [ "$apply" = 0 ]; then
    printf 'would  %s\\n' "$dst"; return 0
  fi
  mkdir -p "$(dirname -- "$dst")"
  if [ -e "$dst" ]; then
    cp -p -- "$dst" "$dst.ricemill-$stamp.bak"
    printf 'backup %s.ricemill-%s.bak\\n' "$dst" "$stamp"
  fi
  tmp="$dst.ricemill-tmp.$$"
  cp -- "$src" "$tmp" && mv -f -- "$tmp" "$dst"
  printf 'wrote  %s\\n' "$dst"
  wrote=$((wrote + 1))
}

${lines.join('\n')}

if [ "$apply" = 0 ]; then
  echo
  echo "Nothing was written. Run again with --apply to install."
  exit 0
fi

# Recolour this terminal right away; others pick it up from sequences.txt.
if [ -t 1 ]; then cat "$here/sequences.txt"; fi
echo
echo "Done: $wrote file(s). To undo, move a .ricemill-*.bak file back over the original."
`;
}

/** Store-only ZIP (no compression), enough for a few hundred KB of text. */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(entries, date = new Date()) {
  const enc = new TextEncoder();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.path);
    const data = typeof e.content === 'string' ? enc.encode(e.content) : e.content;
    const crc = crc32(data);
    const mode = e.executable ? 0o100755 : 0o100644;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, (3 << 8) | 20, true); // made by Unix, so the mode below is honoured
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(38, (mode << 16) >>> 0, true);
    cen.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cenSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}
