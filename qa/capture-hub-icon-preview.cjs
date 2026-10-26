'use strict';
// Render the actual icon JSX as SVG primitives, not a hand-maintained duplicate.
// This is artwork QA, not a browser/native-device screenshot or an app build.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.CAPTURE_ICON_OUTPUT || path.join(root, 'evidence/capture-hub-icon'));
const source = path.join(root, 'mobile/src/games/capture-globe/CaptureGlobeIcon.tsx');
const compiled = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  fileName: source,
}).outputText;

function primitive(tag) {
  return ({ testID, accessible, accessibilityElementsHidden, importantForAccessibility, ...props }) =>
    React.createElement(tag, tag === 'svg' ? { xmlns: 'http://www.w3.org/2000/svg', ...props } : props);
}
const moduleValue = { exports: {} };
const svgPrimitives = { __esModule: true, default: primitive('svg'), Circle: primitive('circle'), G: primitive('g'), Path: primitive('path') };
vm.runInNewContext(compiled, {
  module: moduleValue,
  exports: moduleValue.exports,
  require(name) {
    if (name === 'react') return React;
    if (name === 'react-native-svg') return svgPrimitives;
    throw new Error(`Unexpected icon dependency: ${name}`);
  },
}, { filename: source });
const { CaptureGlobeIcon } = moduleValue.exports;
const icon = size => renderToStaticMarkup(React.createElement(CaptureGlobeIcon, { size }));
const text = (x, y, value, size = 16) => `<text x="${x}" y="${y}" font-family="DejaVu Sans,sans-serif" font-size="${size}" fill="#24302b" text-anchor="middle">${value}</text>`;

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const sizes = [48, 64, 128, 164];
  for (const size of sizes) {
    const svg = icon(size);
    assert(svg.includes('viewBox="0 0 160 160"'));
    assert(!/<(?:image|text|foreignObject)\b/.test(svg), 'Icon must remain self-contained, text-free vector artwork');
    fs.writeFileSync(path.join(output, `capture-globe-${size}.svg`), svg);
    await sharp(Buffer.from(svg)).png().toFile(path.join(output, `capture-globe-${size}.png`));
  }

  // A simple user-facing art preview; the implementation remains vector-only.
  const hero = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" rx="48" fill="#e8dfc7"/><g transform="translate(72 72)">${icon(496)}</g></svg>`;
  await sharp(Buffer.from(hero)).png().toFile(path.join(output, 'capture-globe-hub-icon.png'));
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="430"><rect width="800" height="430" fill="#f5f0e1"/>${text(400, 34, 'Capture the Globe · source-vector size check', 22)}<rect x="28" y="60" width="278" height="300" rx="20" fill="#e8dfc7"/><g transform="translate(56 76)">${icon(224)}</g>${text(167, 335, 'Hub artwork')}${sizes.map((size, i) => {
    const x = 348 + (i % 2) * 210, y = 70 + Math.floor(i / 2) * 150;
    return `<g transform="translate(${x + (164 - size) / 2} ${y})">${icon(size)}</g>${text(x + 82, y + Math.max(size, 64) + 22, `${size}px`)}`;
  }).join('')}</svg>`;
  await sharp(Buffer.from(sheet)).png().toFile(path.join(output, 'capture-globe-size-check.png'));
  fs.writeFileSync(path.join(output, 'provenance.json'), JSON.stringify({
    kind: 'Source JSX rendered to SVG primitives and PNG; not a browser or native-device screenshot',
    source: path.relative(root, source), sizes, production: 'React Native SVG, no raster asset or external resource',
  }, null, 2) + '\n');
  console.log(JSON.stringify({ output, sizes, source }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
