import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { buildFiles, crc32, fillTemplate, genSequences, installScript, pyJson, schemeJson, zip } from '../src/app/export.js';
import { genScheme, hexToHct } from '../src/engine/scheme.js';

const templatesDir = new URL('../src/templates/', import.meta.url);
const templates = Object.fromEntries(readdirSync(templatesDir).map((f) => [f, readFileSync(new URL(f, templatesDir), 'utf8')]));
const opts = { mode: 'dark', variant: 'tonalspot', flavour: 'default' };
const colours = genScheme(opts, hexToHct('7171ac'));
const files = buildFiles(opts, colours, templates);

test('scheme.json is formatted like Python json.dumps', () => {
  assert.equal(pyJson({ a: 'x', b: { c: 'd' } }), '{"a": "x", "b": {"c": "d"}}');
  const s = schemeJson(opts, { primary: 'c4c0ff' });
  assert.equal(s, '{"name": "dynamic", "flavour": "default", "mode": "dark", "variant": "tonalspot", "colours": {"primary": "c4c0ff"}}');
  assert.deepEqual(JSON.parse(files[0].content).colours, colours);
});

test('templates are fully filled', () => {
  assert.equal(fillTemplate('a={{ $primary }} b={{ $primary }}', { primary: '112233' }, true), 'a=#112233 b=#112233');
  for (const f of files) assert.doesNotMatch(f.content, /\{\{ \$/, `${f.path} still has a placeholder`);
  assert.match(files.find((f) => f.path === 'warp/caelestia.yaml').content, /details: darker/);
});

test('terminal sequences cover fg, bg, cursor, selection and 19 palette slots', () => {
  const s = genSequences(colours);
  assert.equal(s.match(/\x1b\]/g).length, 4 + 19);
  assert.ok(s.startsWith(`\x1b]10;rgb:${colours.onSurface.slice(0, 2)}/`));
});

test('zip is readable by an independent unzipper', (t) => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const dir = mkdtempSync(join(tmpdir(), 'ricemill-zip-'));
  const archive = join(dir, 't.zip');
  writeFileSync(archive, zip([...files, { path: 'install.sh', content: '#!/bin/sh\n', executable: true }]));
  let listing;
  try {
    listing = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("\\n".join(i.filename+" "+oct(i.external_attr>>16) for i in z.infolist()))', archive], { encoding: 'utf8' });
  } catch (e) {
    if (e.code === 'ENOENT') return t.skip('python3 not available');
    throw e;
  }
  assert.match(listing, /^scheme\.json 0o100644$/m);
  assert.match(listing, /^install\.sh 0o100755$/m);
});

test('install.sh: valid sh, dry run writes nothing, --apply backs up and writes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ricemill-install-'));
  const bundle = join(root, 'bundle'), home = join(root, 'home');
  for (const f of files) {
    mkdirSync(dirname(join(bundle, f.path)), { recursive: true });
    writeFileSync(join(bundle, f.path), f.content);
  }
  writeFileSync(join(bundle, 'install.sh'), installScript(files, 'test'));
  // A home with caelestia, btop and Hyprland (Lua) set up, and an old btop theme.
  for (const d of ['.local/state/caelestia', '.config/btop/themes', '.config/hypr']) mkdirSync(join(home, d), { recursive: true });
  writeFileSync(join(home, '.config/hypr/hyprland.lua'), '-- user config\n');
  writeFileSync(join(home, '.config/btop/themes/caelestia.theme'), 'old\n');
  const env = { PATH: process.env.PATH, HOME: home };
  const run = (...args) => execFileSync('sh', [join(bundle, 'install.sh'), ...args], { env, encoding: 'utf8' });
  try { execFileSync('sh', ['-n', join(bundle, 'install.sh')]); } catch (e) {
    if (e.code === 'ENOENT') return t.skip('no sh');
    throw e;
  }

  const plan = run();
  assert.match(plan, /would  .*\/\.local\/state\/caelestia\/scheme\.json/);
  assert.match(plan, /skip   .*fuzzel\.ini/);
  assert.doesNotMatch(plan, /current\.conf/);
  assert.equal(existsSync(join(home, '.local/state/caelestia/scheme.json')), false);

  const out = run('--apply');
  assert.match(out, /backup .*caelestia\.theme\.ricemill-/);
  assert.equal(readFileSync(join(home, '.local/state/caelestia/scheme.json'), 'utf8'), files[0].content);
  assert.equal(readFileSync(join(home, '.config/hypr/scheme/current.lua'), 'utf8'), files.find((f) => f.path === 'hypr/current.lua').content);
  assert.equal(existsSync(join(home, '.config/fuzzel')), false, 'must not create config dirs of programs that are not installed');
  const backups = readdirSync(join(home, '.config/btop/themes')).filter((f) => f.includes('.ricemill-'));
  assert.equal(backups.length, 1);
  assert.equal(readFileSync(join(home, '.config/btop/themes', backups[0]), 'utf8'), 'old\n');
  assert.match(run('--apply'), /same   .*scheme\.json/);
});
