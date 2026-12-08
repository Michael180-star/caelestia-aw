// The mock desktop: a 1280x800 "screen" laid out like a Hyprland + caelestia
// shell session (gaps 5/10, rounding 15, 1px borders, foot at alpha .78).
// Every colour is a CSS variable named after a scheme colour, e.g. var(--primary),
// so recolouring is just setting 120 custom properties on the root element.

const span = (colour, text, extra = '') => `<span style="color:var(--${colour})${extra}">${text}</span>`;
const it = ';font-style:italic';
const bold = ';font-weight:700';

const icon = {
  logo: '<path d="M12 2.5 3.5 21h4.2L12 11.8 16.3 21h4.2z" />',
  wifi: '<path d="M12 18.5a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2ZM4.2 11.6a11 11 0 0 1 15.6 0l-1.7 1.7a8.6 8.6 0 0 0-12.2 0zm3.4 3.4a6.2 6.2 0 0 1 8.8 0l-1.7 1.7a3.8 3.8 0 0 0-5.4 0zM.8 8.2a15.8 15.8 0 0 1 22.4 0l-1.7 1.7a13.4 13.4 0 0 0-19 0z" />',
  bt: '<path d="M11 2h1l6 5.5-4.3 4.5 4.3 4.5L12 22h-1v-7.6l-4 4-1.4-1.4L10.6 12 5.6 7l1.4-1.4 4 4zm2 2.6v5.3L15.6 7.5zm0 9.5v5.3l2.6-2.6z" />',
  bat: '<path d="M9 2h6v2h2.2c.9 0 1.8.8 1.8 1.8v14.4c0 1-.9 1.8-1.8 1.8H6.8C5.9 22 5 21.2 5 20.2V5.8C5 4.8 5.9 4 6.8 4H9zm-1 9v9h8v-9z" />',
  vol: '<path d="M3 9h4l5-5v16l-5-5H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4M14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6" />',
  power: '<path d="M11 2h2v10h-2zm6.4 2.6A9 9 0 1 1 6.6 4.6L8 6a7 7 0 1 0 8 0z" />',
};
const svg = (name, colour, size = 20) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="fill:var(--${colour})" aria-hidden="true">${icon[name]}</svg>`;

function bar() {
  const ws = [1, 2, 3, 4, 5].map((n) => (n === 1
    ? `<i class="ws on">${n}</i>`
    : `<i class="ws${n === 3 ? ' busy' : ''}">${n}</i>`)).join('');
  return `<aside class="bar">
    <div class="logo">${svg('logo', 'primary', 26)}</div>
    <div class="wsgroup">${ws}</div>
    <div class="title">foot · ~/Pictures/Wallpapers</div>
    <div class="tray">${svg('vol', 'onSurfaceVariant', 18)}${svg('bt', 'onSurfaceVariant', 18)}</div>
    <div class="clock"><b>21</b><b>47</b></div>
    <div class="status">${svg('wifi', 'onSurface', 18)}${svg('bat', 'onSurface', 18)}</div>
    <div class="power">${svg('power', 'error', 20)}</div>
  </aside>`;
}

function terminal() {
  // Box geometry from the fastfetch config in this repo: 37 columns,
  // "│ <icon>  <key padded to 6>  <value right-aligned in 22> │".
  const row = (key, value, colour) =>
    `${span('term7', '│ ')}${span(colour, '•')}${span('term7', `  ${key.padEnd(6)}  `)}${span(colour, value.padStart(22))}${span('term7', ' │')}`;
  const blocks = (from) => Array.from({ length: 8 }, (_, i) => `<i style="background:var(--term${from + i})"></i>`).join('');
  const prompt = (dur, cmd) => `<span>${span('term7', `◄ ${dur} `, it)}${span('term11', '◎', bold)} ${cmd}</span>`;
  const dir = `<span>${span('term4', '⌂/Pictures/Wallpapers', it)}</span>`;
  const lines = [
    ['pl', prompt('0ms', 'fastfetch') + dir],
    ['', ''],
    ['', span('term7', `╭${'─'.repeat(35)}╮`)],
    ['', row('kernel', '6.12.9-arch1-1', 'primary')],
    ['', row('uptime', '2 hours, 14 mins', 'term7')],
    ['', row('shell', 'fish 4.0.0', 'primary')],
    ['', row('mem', '5.21 GiB / 31.27 GiB', 'secondary')],
    ['', row('pkgs', '1284 (pacman)', 'term7')],
    ['', row('user', 'rice', 'primary')],
    ['', row('hname', 'archlinux', 'term7')],
    ['', row('distro', 'Arch Linux', 'tertiary')],
    ['', span('term7', `╰${'─'.repeat(35)}╯`)],
    ['', ''],
    ['blocks', blocks(0)],
    ['blocks', blocks(8)],
    ['', ''],
    ['pl', prompt('12ms', 'ls') + dir],
    ['', `${span('term4', 'animated', bold)}  ${span('term5', 'dusk.png', bold)}  ${span('term5', 'sakura.jpg', bold)}  ${span('term5', 'tidepool.mp4', bold)}  ${span('term2', 'swap.sh', bold)}`],
    ['', ''],
    ['pl', prompt('8ms', `caelestia wallpaper -f ${span('term4', '~/Pictures/Wallpapers/dusk.png', it)}`)],
    ['pl', prompt('1.3s', '<i class="cursor"></i>')],
  ];
  return `<section class="win foot active"><div class="term">${lines.map(([cls, html]) => `<div class="ln ${cls}">${html}</div>`).join('')}</div></section>`;
}

function btop() {
  const bars = Array.from({ length: 64 }, (_, i) => {
    const h = 18 + 62 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11)) + (i % 5) * 3;
    return `<i style="height:${Math.min(96, h).toFixed(0)}%"></i>`;
  }).join('');
  const meter = (label, pct, grad) =>
    `<div class="meter"><span>${label}</span><b><i style="width:${pct}%;background:linear-gradient(90deg,var(--${grad[0]}),var(--${grad[1]}),var(--${grad[2]}))"></i></b><span>${pct}%</span></div>`;
  const procs = [
    ['1742', 'quickshell', '4.1', '612M'],
    ['2210', 'firefox', '3.7', '1.4G'],
    ['988', 'Hyprland', '2.2', '388M'],
    ['3051', 'codium', '1.9', '702M'],
    ['4120', 'foot', '0.4', '61M'],
    ['4188', 'btop', '0.3', '9M'],
  ];
  return `<section class="win btop">
    <div class="box cpu"><em>${span('primary', '¹')}cpu</em><em class="r">${span('onSurface', '3.9 GHz')}</em>
      <div class="graph">${bars}</div></div>
    <div class="row2">
      <div class="box mem"><em>${span('primary', '²')}mem</em>
        ${meter('Used', 41, ['green', 'teal', 'sky'])}
        ${meter('Cached', 22, ['sapphire', 'blue', 'lavender'])}
        ${meter('Free', 37, ['mauve', 'lavender', 'blue'])}
        ${meter('Temp', 58, ['green', 'yellow', 'red'])}
      </div>
      <div class="box proc"><em>${span('primary', '⁴')}proc</em>
        <div class="ph"><span>Pid</span><span>Program</span><span>Cpu%</span><span>Mem</span></div>
        ${procs.map((p, i) => `<div class="pr${i === 0 ? ' sel' : ''}">${p.map((c) => `<span>${c}</span>`).join('')}</div>`).join('')}
      </div>
    </div>
  </section>`;
}

function editor() {
  const k = (t) => span('mauve', t);
  const s = (t) => span('green', t);
  const f = (t) => span('blue', t);
  const n = (t) => span('peach', t);
  const c = (t) => span('onSurfaceVariant', t, it);
  const o = (t) => span('teal', t);
  const code = [
    `${k('local')} scheme ${o('=')} ${f('require')}(${s('"scheme.current"')})`,
    '',
    `${k('return')} {`,
    `    windowRounding ${o('=')} ${n('15')},`,
    `    windowBorderSize ${o('=')} ${n('1')},`,
    `    ${c('-- picked from your wallpaper')}`,
    `    activeWindowBorderColour ${o('=')} ${s('"rgba("')} ${o('..')} scheme.primary ${o('..')} ${s('"e6)"')},`,
    `    shadowColour ${o('=')} ${s('"rgba("')} ${o('..')} scheme.inversePrimary ${o('..')} ${s('"10)"')},`,
    `    blurSize ${o('=')} ${n('8')},`,
    '}',
  ];
  const nums = code.map((_, i) => `<span${i === 6 ? ' class="cur"' : ''}>${i + 1}</span>`).join('');
  return `<section class="win editor">
    <div class="tabs"><span class="tab on">variables.lua</span><span class="tab">hyprland.lua</span></div>
    <div class="code"><div class="nums">${nums}</div><pre>${code.join('\n')}</pre></div>
    <div class="status"><span>${span('primary', '●')} main</span><span>Lua · UTF-8</span></div>
  </section>`;
}

export function desktopHTML() {
  return `<div class="wall" id="wall"></div>
    <div class="frame"></div>
    ${bar()}
    ${terminal()}
    ${btop()}
    ${editor()}`;
}
