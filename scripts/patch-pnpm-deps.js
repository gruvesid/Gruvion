/**
 * Patch pnpm strict layout so Next.js + Tailwind can resolve nested deps (dlv, cssesc).
 * Run after pnpm install (e.g. postinstall).
 */
const path = require('path');
const fs = require('fs');

const root = path.resolve(__dirname, '../node_modules');
const pnpm = path.join(root, '.pnpm');

function patchTailwindDlv() {
  const setupPath = path.join(pnpm, 'tailwindcss@3.4.19', 'node_modules', 'tailwindcss', 'lib', 'lib', 'setupContextUtils.js');
  if (!fs.existsSync(setupPath)) return;
  let content = fs.readFileSync(setupPath, 'utf8');
  const patched = 'require(require("path").join(__dirname, "..", "..", "node_modules", "dlv", "dist", "dlv.js"))';
  if (content.includes('require("dlv")') && !content.includes('dist/dlv.js')) {
    content = content.replace(/require\("dlv"\)/g, patched);
    fs.writeFileSync(setupPath, content);
    console.log('[patch-pnpm-deps] Patched tailwindcss setupContextUtils.js for dlv');
  }
}

function copyDlvIntoTailwind() {
  const src = path.join(pnpm, 'dlv@1.1.3', 'node_modules', 'dlv');
  const destDir = path.join(pnpm, 'tailwindcss@3.4.19', 'node_modules', 'tailwindcss', 'node_modules');
  const dest = path.join(destDir, 'dlv');
  if (!fs.existsSync(src)) return;
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
  if (!fs.existsSync(dest)) {
    copyRecursive(src, dest);
    console.log('[patch-pnpm-deps] Copied dlv into tailwindcss/node_modules');
  }
}

function patchPostcssSelectorParserCssesc() {
  // postcss-selector-parser requires('cssesc') from dist/selectors/className.js; with pnpm that can fail.
  // Patch to require from repo root node_modules (cssesc is a root devDependency).
  const classNamePath = path.join(pnpm, 'postcss-selector-parser@6.1.2', 'node_modules', 'postcss-selector-parser', 'dist', 'selectors', 'className.js');
  if (!fs.existsSync(classNamePath)) return;
  let content = fs.readFileSync(classNamePath, 'utf8');
  const patchedRequire = 'require(require("path").join(__dirname, "..", "..", "..", "..", "..", "..", "cssesc"))';
  const alreadyPatched = content.includes('cssesc"))');
  if (content.includes('require("cssesc")') && !alreadyPatched) {
    content = content.replace(/require\("cssesc"\)/g, patchedRequire);
    fs.writeFileSync(classNamePath, content);
    console.log('[patch-pnpm-deps] Patched postcss-selector-parser for cssesc');
  }
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      copyRecursive(path.join(src, name), path.join(dest, name));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

patchTailwindDlv();
copyDlvIntoTailwind();
patchPostcssSelectorParserCssesc();
