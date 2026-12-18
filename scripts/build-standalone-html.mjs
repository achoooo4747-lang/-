import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const publicDir = path.join(rootDir, 'public');
const indexPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexPath)) {
  throw new Error('dist/index.html not found. Run vite build first.');
}

let html = fs.readFileSync(indexPath, 'utf8');

const cssMatch = html.match(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/i);
const jsMatch = html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/i);

if (!cssMatch || !jsMatch) {
  throw new Error('Could not find built CSS or JS tags in dist/index.html');
}

const cssRelPath = cssMatch[1].replace(/^\/+/, '');
const jsRelPath = jsMatch[1].replace(/^\/+/, '');

const cssContent = fs.readFileSync(path.join(distDir, cssRelPath), 'utf8').replace(/<\/style/gi, '<\\/style');
const jsContent = fs.readFileSync(path.join(distDir, jsRelPath), 'utf8').replace(/<\/script/gi, '<\\/script');

let publicDataJson = 'undefined';
const publicDataPath = path.join(publicDir, 'public_data.js');
if (fs.existsSync(publicDataPath)) {
  const rawPublicJs = fs.readFileSync(publicDataPath, 'utf8');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(rawPublicJs, sandbox);
  if (sandbox.window && sandbox.window.PUBLIC_DATA !== undefined) {
    publicDataJson = JSON.stringify(sandbox.window.PUBLIC_DATA).replace(/<\/script/gi, '<\\/script');
  }
}

const dataScriptTag =
  `<script id="standalone-public-data">/*__PUBLIC_DATA_START__*/window.PUBLIC_DATA=${publicDataJson};/*__PUBLIC_DATA_END__*/</script>`;

html = html
  .replace(
    /<script[^>]*src="\/public_data\.js"[^>]*><\/script>/i,
    () => dataScriptTag
  )
  .replace(
    /<script([^>]*)src="\/restricted\/cost_data\.js"([^>]*)><\/script>/i,
    (_m, a, b) => `<script${a}src="./restricted/cost_data.js"${b}></script>`
  )
  .replace(cssMatch[0], () => `<style id="standalone-app-css">\n${cssContent}\n</style>`)
  .replace(jsMatch[0], () => '')
  .replace(
    /<\/body>/i,
    () => `<script id="standalone-app-js" type="module">\n${jsContent}\n</script>\n</body>`
  );

fs.mkdirSync(publicDir, { recursive: true });
fs.writeFileSync(path.join(publicDir, 'Project_MH_standalone.txt'), html, 'utf8');
fs.writeFileSync(path.join(distDir, 'Project_MH_standalone.txt'), html, 'utf8');

console.log(
  `Generated standalone HTML (.txt): ${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB`
);
