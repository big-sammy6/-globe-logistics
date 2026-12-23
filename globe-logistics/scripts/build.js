'use strict';
/** Bundles the React app and generates Tailwind CSS into client/dist. */
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const { compile } = require('tailwindcss');

const root = path.join(__dirname, '..');
const src = path.join(root, 'client', 'src');
const dist = path.join(root, 'client', 'dist');

const sources = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : [path.join(dir, e.name)]))
  .filter((f) => /\.(jsx?|html)$/.test(f));

async function css() {
  const tailwindDir = path.dirname(require.resolve('tailwindcss/package.json'));
  const compiler = await compile(fs.readFileSync(path.join(src, 'styles.css'), 'utf8'), {
    base: src,
    loadStylesheet: async (id) => {
      const file = id === 'tailwindcss' ? path.join(tailwindDir, 'index.css') : path.join(tailwindDir, id.replace(/^tailwindcss\//, ''));
      return { path: file, base: path.dirname(file), content: fs.readFileSync(file, 'utf8') };
    },
  });
  // Every word-like token in the sources is a candidate class; Tailwind ignores the rest.
  const candidates = new Set(sources(src).flatMap((f) => fs.readFileSync(f, 'utf8').split(/[\s"'`{}<>=;]+/)));
  fs.writeFileSync(path.join(dist, 'app.css'), compiler.build([...candidates]));
}

async function build() {
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });
  fs.cpSync(path.join(root, 'client', 'static'), dist, { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(src, 'main.jsx')],
    outfile: path.join(dist, 'app.js'),
    bundle: true, minify: true, format: 'iife', target: 'es2020', jsx: 'automatic', logLevel: 'warning',
    define: { 'process.env.NODE_ENV': '"production"' },
    nodePaths: (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
  });
  await css();
  console.log('Front end built into client/dist');
}

build().catch((err) => { console.error(err); process.exit(1); });
