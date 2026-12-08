// Builds dist/ricemill.html: one self-contained page (only the two web fonts load
// from Google Fonts, with system fallbacks). Usage: node scripts/build.mjs [--watch]
import { build, context } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'ricemill.html');
const textLoaders = Object.fromEntries(['.theme', '.conf', '.ini', '.colors', '.yaml', '.css'].map((e) => [e, 'text']));

const LICENSE_BANNER = `/*! Ricemill - GPL-3.0-only. Source: ricemill/ in this repository.
 * Includes material-color-utilities (Apache-2.0, Google LLC) and templates and
 * algorithms from caelestia-cli (GPL-3.0, caelestia-dots). */`;

const options = {
  entryPoints: [join(root, 'src/app/main.js')],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  banner: { js: LICENSE_BANNER },
  loader: textLoaders,
  write: false,
  logLevel: 'warning',
};

function assemble(result) {
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const css = readFileSync(join(root, 'src/app/app.css'), 'utf8');
  const html = readFileSync(join(root, 'src/app/index.html'), 'utf8')
    .replace('/*APP_CSS*/', () => css)
    .replace('/*APP_JS*/', () => js);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
}

if (process.argv.includes('--watch')) {
  const ctx = await context({ ...options, plugins: [{ name: 'assemble', setup(b) { b.onEnd((r) => r.errors.length || assemble(r)); } }] });
  await ctx.watch();
  console.log('watching src/ ...');
} else {
  assemble(await build(options));
}
