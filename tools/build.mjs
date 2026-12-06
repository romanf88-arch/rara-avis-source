// Builds the site into dist/: bundles the scripts, joins the stylesheets, and stamps a version
// into the file addresses so browsers and the service worker pick up each new build.
// The Firebase code is split into dist/chunks/ and loaded after the first screen is drawn.
// Run: npm run build   (add -- --minify for a release build, -- --fake for a stand-in cloud to test screens)
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile, access, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const at = (path) => new URL(path, root);
const disk = (path) => fileURLToPath(at(path));
const minify = process.argv.includes('--minify');
const fake = process.argv.includes('--fake');
// --demo: a public demo copy. It has no Firebase project, so it cannot reach the owner's sign-in, data, or
// Gemini, and it keeps its words and caches under names of its own (the site's storage is shared).
const demo = process.argv.includes('--demo');
const exists = (url) => access(url).then(() => true, () => false);

if (minify && fake) throw new Error('A release build cannot include the stand-in cloud.');
if (demo && fake) throw new Error('A demo build cannot include the stand-in cloud.');
// The place game's pictures must all be real drawings in a release.
const catalog = JSON.parse(await readFile(at('src/place/catalog.json'), 'utf8'));
const art = JSON.parse(await readFile(at('src/place/art.json'), 'utf8'));
if (minify) {
  const missing = catalog.items.filter((item) => !art[item.id]).map((item) => item.id);
  const standins = Object.keys(art).filter((id) => art[id].standin);
  if (missing.length || standins.length) {
    throw new Error(`A release build cannot include stand-in pictures. Stand-ins: ${standins.length}. Missing: ${missing.join(', ') || 'none'}.`);
  }
}

await mkdir(at('dist/'), { recursive: true });
// Chunk names carry a hash of their content, so old ones are removed before each build.
await rm(at('dist/chunks/'), { recursive: true, force: true });
const result = await build({
  absWorkingDir: disk('./'),
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  splitting: true,
  target: ['es2022'],
  outdir: 'dist',
  entryNames: 'app',
  chunkNames: 'chunks/[name]-[hash]',
  sourcemap: !minify,
  minify,
  metafile: true,
  define: { __FAKE_CLOUD__: String(fake), __DEMO__: String(demo) },
  // A demo build gets a settings file with no Firebase project in place of src/cloud/config.js, so the real
  // project's settings never enter its files (checked after the build).
  plugins: demo ? [{
    name: 'demo-has-no-project',
    setup(b) {
      b.onResolve({ filter: /^\.\/config\.js$/ }, (args) => (/[\\/]src[\\/]cloud[\\/]index\.js$/.test(args.importer) ? { path: 'config.js', namespace: 'demo' } : undefined));
      b.onLoad({ filter: /.*/, namespace: 'demo' }, () => ({ contents: 'export const CLOUD = null;\n', loader: 'js' }));
    },
  }] : [],
  logLevel: 'warning',
});
const chunks = Object.keys(result.metafile.outputs)
  .filter((file) => file.startsWith('dist/chunks/') && file.endsWith('.js'))
  .map((file) => file.slice('dist/'.length))
  .sort();

if (!fake && chunks.some((chunk) => chunk.startsWith('chunks/fake-'))) throw new Error('The stand-in cloud is in a build that must not have it.');
// A release has no source maps. One left by an earlier test build is removed.
if (minify) await rm(at('dist/app.js.map'), { force: true });

const css = (await readFile(at('css/interaction-kit.css'), 'utf8')) + '\n' + (await readFile(at('css/app.css'), 'utf8'));
await writeFile(at('dist/app.css'), css);
await cp(at('src/vendor/interaction-kit.js'), at('dist/interaction-kit.js'));

// The version covers every file the service worker stores, so any change makes a new cache.
const hash = createHash('sha256').update(await readFile(at('dist/app.js'))).update(css);
for (const chunk of chunks) hash.update(await readFile(at(`dist/${chunk}`)));
for (const file of ['index.html', 'sw.js', 'manifest.webmanifest', 'src/vendor/interaction-kit.js', 'icon.svg']) {
  if (await exists(at(file))) hash.update(await readFile(at(file)));
}
const version = hash.digest('hex').slice(0, 10);
const stamp = (text) => text.replaceAll('__V__', version).replace('/*__CHUNKS__*/[]', JSON.stringify(chunks));

await writeFile(at('dist/index.html'), stamp(await readFile(at('index.html'), 'utf8')));
await writeFile(at('dist/version.txt'), version + '\n');
// In a demo build the service worker's caches are named rara-demo-..., so the real app's worker never deletes
// them and the demo's never deletes the real app's; the installed app is called Rara Avis demo.
const named = (file, text) => (!demo ? text : file === 'sw.js'
  ? text.replaceAll('rara-avis-', 'rara-demo-')
  : text.replace('"name": "Rara Avis"', '"name": "Rara Avis demo"'));
for (const file of ['sw.js', 'manifest.webmanifest']) {
  if (await exists(at(file))) await writeFile(at(`dist/${file}`), named(file, stamp(await readFile(at(file), 'utf8'))));
}
if (demo) {
  // The proof that the demo cannot reach the owner's project: none of its settings is in any file the demo ships.
  const { CLOUD } = await import(new URL('src/cloud/config.js', root));
  const secrets = CLOUD ? [CLOUD.firebase.apiKey, CLOUD.firebase.projectId, CLOUD.firebase.appId, CLOUD.recaptchaSiteKey, CLOUD.googleClientId].filter(Boolean) : [];
  const files = ['dist/app.js', 'dist/index.html', 'dist/sw.js', 'dist/manifest.webmanifest', ...chunks.map((c) => `dist/${c}`)];
  for (const file of files) {
    const text = await readFile(at(file), 'utf8');
    const found = secrets.filter((s) => text.includes(s));
    if (found.length) throw new Error(`The demo build must not contain the Firebase project's settings, but ${file} does.`);
    if (/rara-avis-(shell|pictures|place|spoken)-|'rara-avis-v1'/.test(text) && file !== 'dist/index.html') throw new Error(`The demo build uses the real app's storage names in ${file}.`);
  }
}
for (const file of ['icon-192.png', 'icon-512.png', 'icon.svg']) {
  if (await exists(at(file))) await cp(at(file), at(`dist/${file}`));
}
// The place game's pictures. Raw drawings and contact sheets (art/) never go into dist/.
await rm(at('dist/place/'), { recursive: true, force: true });
await mkdir(at('dist/place/'), { recursive: true });
for (const item of catalog.items) {
  if (art[item.id]) await cp(at(`place/${item.id}.webp`), at(`dist/place/${item.id}.webp`));
}
// A test build also takes pictures that are not in the catalog yet (the test street, ?street).
if (fake) {
  for (const id of Object.keys(art).filter((id) => !catalog.items.some((item) => item.id === id))) {
    if (await exists(at(`place/${id}.webp`))) await cp(at(`place/${id}.webp`), at(`dist/place/${id}.webp`));
  }
}
// License notices for the code bundled into app.js, the chunks, and interaction-kit.js.
const notices = [
  ['ts-fsrs (scheduling)', 'node_modules/ts-fsrs/LICENSE'],
  ['@open-spaced-repetition/srs-kit (scheduling)', 'node_modules/@open-spaced-repetition/srs-kit/LICENSE'],
  // The Firebase packages state "Apache-2.0" in package.json and ship no license file, so the standard text is taken from another package.
  ['Firebase JavaScript SDK, Copyright Google LLC (sign-in, sync, and requests to Gemini), Apache License 2.0', 'node_modules/@grpc/grpc-js/LICENSE'],
  ['idb (used by the Firebase SDK)', 'node_modules/idb/LICENSE'],
  ['tslib (used by the Firebase SDK)', 'node_modules/tslib/LICENSE.txt'],
  ['re2js (used by the Firebase SDK)', 'node_modules/re2js/LICENSE'],
  ['better-design interaction kit (press and focus feedback)', 'src/vendor/interaction-kit.LICENSE'],
];
let licenses = 'Rara Avis includes the following open-source code.\n';
for (const [name, file] of notices) {
  if (await exists(at(file))) licenses += `\n==== ${name} ====\n\n${(await readFile(at(file), 'utf8')).trim()}\n`;
}
licenses += '\nDictionary text shown in the app comes from Wiktionary (CC BY-SA 4.0) and the Free Dictionary API (CC BY-SA 3.0).\nEach picture shows its own author and license. The typeface is Gentium Book Plus (SIL Open Font License), loaded from Google Fonts.\n';
await writeFile(at('dist/LICENSES.txt'), licenses);
await writeFile(at('dist/.nojekyll'), '');
// The packages whose code is in the output, so the notices above can be checked against them.
const bundled = [...new Set(Object.keys(result.metafile.inputs)
  .map((file) => (file.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/) || [])[1])
  .filter(Boolean))].sort();
console.log(`bundled packages: ${bundled.join(', ')}`);
console.log(`built dist/ version ${version}${minify ? ' (minified)' : ''}${fake ? ' (stand-in cloud)' : ''}, ${chunks.length} chunk(s)`);
