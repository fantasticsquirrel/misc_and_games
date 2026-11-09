const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const webRoot = path.join(root, 'mobile', 'dist-web');
const output = '/tmp/ui-captures/battleship-resolution/2026-11-09';
const resultsPath = path.join(output, 'results.json');
const routeOnly = process.env.BATTLESHIP_RESOLUTION_ROUTE_ONLY === '1';
const storageKey = 'little-game-hub:v1';
const assets = require('../mobile/src/games/battleship/art/ships.json');
const cases = [1, 1.5, 3].flatMap(deviceScaleFactor => [
  { name: `portrait-dpr-${deviceScaleFactor}`, orientation: 'portrait', width: 393, height: 851, deviceScaleFactor },
  { name: `landscape-dpr-${deviceScaleFactor}`, orientation: 'landscape', width: 851, height: 393, deviceScaleFactor },
]);
const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const close = (left, right, epsilon = 0.75) => Math.abs(left - right) <= epsilon;
const coordinate = ({ row, col }) => `${String.fromCharCode(65 + col)}${row + 1}`;
const cellsFor = (placement, length) => Array.from({ length }, (_, offset) => ({
  row: placement.row + (placement.orientation === 'vertical' ? offset : 0),
  col: placement.col + (placement.orientation === 'horizontal' ? offset : 0),
}));

function pngSize(buffer) {
  assert.equal(buffer.toString('ascii', 1, 4), 'PNG', 'screenshot is a PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function writeResults(results, status = 'running', failure = null) {
  fs.writeFileSync(resultsPath, JSON.stringify({
    status,
    generatedAt: new Date().toISOString(),
    source: 'qa/battleship-resolution.cjs',
    delivery: routeOnly
      ? 'Playwright route fulfillment from mobile/dist-web (sandbox fallback; no listening socket)'
      : 'fresh loopback HTTP server serving mobile/dist-web',
    output,
    cases: results,
    ...(failure ? { failure: String(failure.stack || failure) } : {}),
  }, null, 2));
}

async function startServer() {
  assert(fs.existsSync(path.join(webRoot, 'index.html')), 'mobile/dist-web/index.html exists; run the fresh web export first');
  if (routeOnly) return { server: null, url: 'http://battleship-resolution.local/' };
  const server = http.createServer((request, response) => {
    try {
      const requestUrl = new URL(request.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(requestUrl.pathname);
      const relative = pathname === '/' ? 'index.html' : `.${pathname}`;
      const file = path.resolve(webRoot, relative);
      if (file !== webRoot && !file.startsWith(`${webRoot}${path.sep}`)) {
        response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Forbidden');
        return;
      }
      const body = fs.readFileSync(file);
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(body);
    } catch (error) {
      response.writeHead(error && error.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error && error.code === 'ENOENT' ? 'Not found' : 'Server error');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address === 'object');
  return { server, url: `http://127.0.0.1:${address.port}` };
}

async function installRouteFallback(page) {
  if (!routeOnly) return;
  await page.route('http://battleship-resolution.local/**', async route => {
    try {
      const requestUrl = new URL(route.request().url());
      const pathname = decodeURIComponent(requestUrl.pathname);
      const relative = pathname === '/' ? 'index.html' : `.${pathname}`;
      const file = path.resolve(webRoot, relative);
      if (file !== webRoot && !file.startsWith(`${webRoot}${path.sep}`)) {
        await route.fulfill({ status: 403, body: 'Forbidden', contentType: 'text/plain; charset=utf-8' });
        return;
      }
      await route.fulfill({
        status: 200,
        body: fs.readFileSync(file),
        contentType: mime[path.extname(file)] || 'application/octet-stream',
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      });
    } catch (error) {
      await route.fulfill({
        status: error && error.code === 'ENOENT' ? 404 : 500,
        body: error && error.code === 'ENOENT' ? 'Not found' : 'Route error',
        contentType: 'text/plain; charset=utf-8',
      });
    }
  });
}

async function screenshotPage(page, filename, expectedWidth, dpr) {
  const file = path.join(output, filename);
  const buffer = await page.screenshot({ path: file, fullPage: true, scale: 'device' });
  const pixels = pngSize(buffer);
  assert(close(pixels.width, expectedWidth * dpr, 1), `${filename} uses device pixels: ${JSON.stringify(pixels)}`);
  return { file, pixels, bytes: buffer.length };
}

async function screenshotComponent(locator, filename, dpr) {
  const box = await locator.boundingBox();
  assert(box && box.width > 0 && box.height > 0, `${filename} component has positive geometry`);
  const file = path.join(output, filename);
  const buffer = await locator.screenshot({ path: file, scale: 'device' });
  const pixels = pngSize(buffer);
  // Chromium expands fractional element clips around bordered elements by up
  // to two CSS pixels; keep the allowance proportional while full-page shots
  // below still prove the exact device-scale viewport width.
  const clipAllowance = Math.ceil(2 * dpr + 1);
  assert(close(pixels.width, Math.round(box.width * dpr), clipAllowance), `${filename} width uses device pixels`);
  assert(close(pixels.height, Math.round(box.height * dpr), clipAllowance), `${filename} height uses device pixels`);
  return { file, css: box, pixels, bytes: buffer.length };
}

async function savedSession(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state ?? null, storageKey);
}

async function artOrientation(page, boardTestID, id) {
  return page.getByTestId(boardTestID).locator(`[data-testid="battleship-ship-art-${id}"] svg`).evaluate(svg => svg.getAttribute('viewBox'));
}

async function inspectArt(page, { id, length, orientation, placement, cellPrefix, boardTestID, panelTestID }) {
  const expectedAsset = assets[id];
  assert(expectedAsset, `${id} source asset exists`);
  const wrapper = page.getByTestId(boardTestID).locator(`[data-testid="battleship-ship-art-${id}"]`);
  await wrapper.waitFor();
  const expectedCells = cellsFor(placement, length);
  const data = await wrapper.evaluate((element, input) => {
    const rect = value => {
      const box = value.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
    };
    const svg = element.querySelector(':scope > svg');
    if (!svg) throw Error('Ship wrapper has no direct SVG viewport');
    const groups = [...svg.querySelectorAll('g')];
    const paths = [...svg.querySelectorAll('path')];
    const board = element.closest('[data-testid^="battleship-board-"]');
    if (!board) throw Error('Ship wrapper has no Battleship board ancestor');
    const ancestors = [];
    let current = element;
    let reachedRoot = false;
    while (current) {
      const computed = getComputedStyle(current);
      ancestors.push({
        tag: current.tagName.toLowerCase(),
        testID: current.getAttribute('data-testid'),
        transform: computed.transform,
        scale: computed.scale,
        zoom: computed.zoom,
        willChange: computed.willChange,
      });
      if (current.getAttribute('data-testid') === 'app-safe') {
        reachedRoot = true;
        break;
      }
      current = current.parentElement;
    }
    const cells = input.expectedCells.map(cell => {
      const coordinate = `${String.fromCharCode(65 + cell.col)}${cell.row + 1}`;
      const node = board.querySelector(`[data-testid="${input.cellPrefix}-${coordinate}"]`);
      if (!node) throw Error(`Missing cell ${input.cellPrefix}-${coordinate}`);
      return { coordinate, rect: rect(node), label: node.getAttribute('aria-label') };
    });
    const fleetLayer = element.closest('[data-testid="battleship-fleet-art-layer"]');
    const artLayer = fleetLayer?.parentElement ?? null;
    const markerLayer = artLayer?.nextElementSibling ?? null;
    return {
      wrapper: rect(element),
      svg: rect(svg),
      svgAttributes: {
        width: svg.getAttribute('width'),
        height: svg.getAttribute('height'),
        viewBox: svg.getAttribute('viewBox'),
        preserveAspectRatio: svg.getAttribute('preserveAspectRatio'),
        styleTransform: getComputedStyle(svg).transform,
      },
      groupTransforms: groups.map(group => group.getAttribute('transform')).filter(Boolean),
      paths: paths.map(path => ({ d: path.getAttribute('d'), fill: path.getAttribute('fill') })),
      intermediaryCount: element.querySelectorAll('img,canvas').length,
      boardIntermediaryCount: board.querySelectorAll('img,canvas').length,
      board: rect(board),
      cells,
      ancestors,
      reachedRoot,
      artLayerZ: artLayer ? getComputedStyle(artLayer).zIndex : null,
      markerLayerZ: markerLayer ? getComputedStyle(markerLayer).zIndex : null,
    };
  }, { expectedCells, cellPrefix });

  assert(data.reachedRoot, `${id} reaches app-safe`);
  assert(data.ancestors.some(ancestor => ancestor.testID === panelTestID), `${id} traverses ${panelTestID}`);
  assert(data.ancestors.some(ancestor => ancestor.testID === 'session-input-boundary'), `${id} traverses session boundary`);
  assert(data.ancestors.some(ancestor => ancestor.testID === 'app-page'), `${id} traverses app-page`);
  assert(data.ancestors.every(ancestor => ancestor.transform === 'none'),
    `${id} has no CSS transform through app-safe: ${JSON.stringify(data.ancestors)}`);
  assert(data.ancestors.every(ancestor => ancestor.scale === 'none' && ancestor.zoom === '1'),
    `${id} has no CSS scale or zoom through app-safe: ${JSON.stringify(data.ancestors)}`);
  assert(close(data.wrapper.x, data.cells[0].rect.x) && close(data.wrapper.y, data.cells[0].rect.y),
    `${id} wrapper begins on ${data.cells[0].coordinate}`);
  assert(close(data.wrapper.width, data.cells[0].rect.width * (orientation === 'horizontal' ? length : 1)),
    `${id} wrapper width is final cell geometry`);
  assert(close(data.wrapper.height, data.cells[0].rect.height * (orientation === 'vertical' ? length : 1)),
    `${id} wrapper height is final cell geometry`);
  assert(close(data.wrapper.width, data.svg.width) && close(data.wrapper.height, data.svg.height),
    `${id} SVG native viewport equals its final wrapper`);
  assert.equal(data.svgAttributes.width, '100%');
  assert.equal(data.svgAttributes.height, '100%');
  assert.equal(data.svgAttributes.preserveAspectRatio, 'none');
  assert.equal(data.svgAttributes.styleTransform, 'none');
  assert.equal(data.svgAttributes.viewBox,
    orientation === 'vertical' ? `0 0 100 ${length * 100}` : expectedAsset.viewBox);
  assert.deepEqual(data.groupTransforms, orientation === 'vertical'
    ? ['translate(100 0) rotate(90)', expectedAsset.transform]
    : [expectedAsset.transform]);
  assert.deepEqual(data.paths, expectedAsset.paths, `${id} renders source paths rather than an image`);
  assert.equal(data.intermediaryCount, 0);
  assert.equal(data.boardIntermediaryCount, 0);
  assert.equal(data.artLayerZ, '2');
  assert.equal(data.markerLayerZ, '3');
  assert(data.cells.some(cell => Math.abs(cell.rect.width - Math.round(cell.rect.width)) > 0.01
    || Math.abs(cell.rect.x - Math.round(cell.rect.x)) > 0.01),
  `${id} is exercised on fractional board geometry`);
  return data;
}

async function assertNoDocumentScroll(page, label) {
  const data = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight },
    body: { clientWidth: document.body.clientWidth, scrollWidth: document.body.scrollWidth, clientHeight: document.body.clientHeight, scrollHeight: document.body.scrollHeight },
    html: { clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth, clientHeight: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight },
  }));
  for (const [name, value] of Object.entries({ body: data.body, html: data.html })) {
    assert(value.scrollWidth <= value.clientWidth + 1, `${label} has no ${name} horizontal scroll: ${JSON.stringify(data)}`);
    assert(value.scrollHeight <= value.clientHeight + 1, `${label} has no ${name} vertical scroll: ${JSON.stringify(data)}`);
  }
  return data;
}

async function assertLiveBounds(page, label) {
  const data = await page.evaluate(() => {
    const box = id => {
      const element = document.querySelector(`[data-testid="${id}"]`);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
    };
    return { viewport: { width: innerWidth, height: innerHeight }, target: box('battleship-board-target'), confirm: box('battleship-confirm-row'), own: box('battleship-board-own') };
  });
  for (const [name, rect] of Object.entries({ target: data.target, confirm: data.confirm, own: data.own })) {
    assert(rect, `${label} ${name} exists`);
    assert(rect.x >= -1 && rect.y >= -1 && rect.right <= data.viewport.width + 1 && rect.bottom <= data.viewport.height + 1,
      `${label} ${name} is in bounds: ${JSON.stringify(data)}`);
  }
  assert(data.target.width > data.own.width && data.target.height > data.own.height, `${label} target is larger than own`);
  assert(data.target.bottom <= data.confirm.y + 1 && data.confirm.bottom <= data.own.y + 1,
    `${label} preserves target/confirm/own order: ${JSON.stringify(data)}`);
  await assertNoDocumentScroll(page, label);
  return data;
}

async function assertHeaderBounds(board, label) {
  const data = await board.evaluate(element => {
    const rect = value => {
      const box = value.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
    };
    const entry = (cell, axis) => {
      const leaves = [...cell.querySelectorAll('*')].filter(node => node.children.length === 0 && node.textContent?.trim());
      const text = leaves.at(-1);
      if (!text) throw Error(`Missing ${axis} header text`);
      const range = document.createRange();
      range.selectNodeContents(text);
      const computed = getComputedStyle(text);
      return { label: text.textContent.trim(), cell: rect(cell), glyph: rect(range), fontSize: parseFloat(computed.fontSize), lineHeight: parseFloat(computed.lineHeight) };
    };
    const columnRow = element.children[0];
    const body = element.children[1];
    const rowColumn = body?.children[0];
    if (!columnRow || !rowColumn) throw Error('Unexpected Battleship header structure');
    return {
      columns: [...columnRow.children].slice(1).map(cell => entry(cell, 'column')),
      rows: [...rowColumn.children].map(cell => entry(cell, 'row')),
    };
  });
  for (const item of [...data.columns, ...data.rows]) {
    assert(item.glyph.x >= item.cell.x - 0.75 && item.glyph.right <= item.cell.right + 0.75
      && item.glyph.y >= item.cell.y - 0.75 && item.glyph.bottom <= item.cell.bottom + 0.75,
    `${label} ${item.label} glyph fits its header cell: ${JSON.stringify(item)}`);
    assert(item.lineHeight <= item.cell.height + 0.1, `${label} ${item.label} line height fits its header cell`);
  }
  const ten = data.rows.find(item => item.label === '10');
  assert(ten && ten.glyph.width <= ten.cell.width + 0.1, `${label} two-digit row 10 fits header width`);
  return data;
}

async function assertSetupSelection(page, placement, length, cellPrefix = 'battleship-cell') {
  const cells = cellsFor(placement, length);
  const result = await page.evaluate(({ expectedCells, prefix }) => {
    const rect = element => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    return expectedCells.map(cell => {
      const coordinate = `${String.fromCharCode(65 + cell.col)}${cell.row + 1}`;
      const selected = document.querySelector(`[data-testid="battleship-selection-${cell.row}-${cell.col}"]`);
      const boardCell = document.querySelector(`[data-testid="${prefix}-${coordinate}"]`);
      if (!selected || !boardCell) throw Error(`Missing selection or cell at ${coordinate}`);
      return { coordinate, selected: rect(selected), cell: rect(boardCell), label: boardCell.getAttribute('aria-label') };
    });
  }, { expectedCells: cells, prefix: cellPrefix });
  for (const item of result) {
    assert(close(item.selected.x, item.cell.x) && close(item.selected.y, item.cell.y)
      && close(item.selected.width, item.cell.width) && close(item.selected.height, item.cell.height),
    `selection overlay retains ${item.coordinate} geometry`);
    assert.match(item.label || '', /selected$/);
  }
  return result;
}

async function runCase(browser, url, testCase) {
  const context = await browser.newContext({
    viewport: { width: testCase.width, height: testCase.height },
    deviceScaleFactor: testCase.deviceScaleFactor,
    hasTouch: true,
  });
  const page = await context.newPage();
  await installRouteFallback(page);
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`); });
  page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`));
  const result = { ...testCase, setup: {}, resize: {}, live: {}, sunk: {}, screenshots: [], errors, failedRequests };

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Play Battleship', exact: true }).click();
    const setupBoard = page.getByTestId('battleship-board-setup');
    await setupBoard.waitFor();

    const setupAssets = {};
    for (const ship of [
      { id: 'carrier', length: 5 },
      { id: 'battleship', length: 4 },
      { id: 'cruiser', length: 3 },
      { id: 'submarine', length: 3 },
      { id: 'destroyer', length: 2 },
    ]) {
      await page.getByRole('radio', { name: `${ship.id}, length ${ship.length}, not saved`, exact: true }).click();
      await page.locator(`[data-testid="battleship-ship-art-${ship.id}"]`).waitFor();
      if (await artOrientation(page, 'battleship-board-setup', ship.id) !== assets[ship.id].viewBox) {
        await page.getByRole('button', { name: `Rotate ${ship.id}`, exact: true }).click();
      }
      await page.waitForFunction(({ id, viewBox }) => document.querySelector(`[data-testid="battleship-ship-art-${id}"] svg`)?.getAttribute('viewBox') === viewBox,
        { id: ship.id, viewBox: assets[ship.id].viewBox });
      const placement = { id: ship.id, row: 0, col: 0, orientation: 'horizontal' };
      const horizontal = await inspectArt(page, { ...ship, orientation: 'horizontal', placement, cellPrefix: 'battleship-cell', boardTestID: 'battleship-board-setup', panelTestID: 'battleship-setup-root' });
      const horizontalOverlay = await assertSetupSelection(page, placement, ship.length);
      await page.getByRole('button', { name: `Rotate ${ship.id}`, exact: true }).click();
      await page.waitForFunction(({ id, viewBox }) => document.querySelector(`[data-testid="battleship-ship-art-${id}"] svg`)?.getAttribute('viewBox') === viewBox,
        { id: ship.id, viewBox: `0 0 100 ${ship.length * 100}` });
      const verticalPlacement = { ...placement, orientation: 'vertical' };
      const vertical = await inspectArt(page, { ...ship, orientation: 'vertical', placement: verticalPlacement, cellPrefix: 'battleship-cell', boardTestID: 'battleship-board-setup', panelTestID: 'battleship-setup-root' });
      const verticalOverlay = await assertSetupSelection(page, verticalPlacement, ship.length);
      setupAssets[ship.id] = {
        pathCount: horizontal.paths.length,
        horizontal: { wrapper: horizontal.wrapper, svg: horizontal.svg, viewBox: horizontal.svgAttributes.viewBox, groupTransforms: horizontal.groupTransforms, overlayCells: horizontalOverlay.length },
        vertical: { wrapper: vertical.wrapper, svg: vertical.svg, viewBox: vertical.svgAttributes.viewBox, groupTransforms: vertical.groupTransforms, overlayCells: verticalOverlay.length },
      };
    }
    result.setup.assets = setupAssets;
    result.setup.noImageOrCanvas = await setupBoard.locator('img,canvas').count() === 0;
    assert(result.setup.noImageOrCanvas);
    result.setup.document = await assertNoDocumentScroll(page, `${testCase.name} setup`);
    result.setup.headerBounds = await assertHeaderBounds(setupBoard, `${testCase.name} setup`);
    result.screenshots.push(await screenshotPage(page, `setup-${testCase.name}-full.png`, testCase.width, testCase.deviceScaleFactor));
    result.screenshots.push(await screenshotComponent(setupBoard, `setup-${testCase.name}-board.png`, testCase.deviceScaleFactor));

    const resized = { width: testCase.height, height: testCase.width };
    const beforeResize = await setupBoard.boundingBox();
    await page.setViewportSize(resized);
    await page.waitForFunction(({ width, height }) => window.innerWidth === width && window.innerHeight === height, resized);
    await page.waitForTimeout(100);
    const afterResize = await setupBoard.boundingBox();
    assert(beforeResize && afterResize && afterResize.width > 0 && afterResize.height > 0);
    assert(!close(beforeResize.width, afterResize.width, 0.1), `orientation resize changes setup board geometry in ${testCase.name}`);
    const resizedDestroyer = await inspectArt(page, {
      id: 'destroyer', length: 2, orientation: 'vertical',
      placement: { id: 'destroyer', row: 0, col: 0, orientation: 'vertical' },
      cellPrefix: 'battleship-cell', boardTestID: 'battleship-board-setup', panelTestID: 'battleship-setup-root',
    });
    result.resize = { from: { width: testCase.width, height: testCase.height, board: beforeResize }, to: { ...resized, board: afterResize }, art: resizedDestroyer.wrapper };
    result.screenshots.push(await screenshotComponent(setupBoard, `setup-${testCase.name}-resized-board.png`, testCase.deviceScaleFactor));
    await page.setViewportSize({ width: testCase.width, height: testCase.height });
    await page.waitForFunction(({ width, height }) => window.innerWidth === width && window.innerHeight === height,
      { width: testCase.width, height: testCase.height });
    await page.waitForTimeout(100);

    await page.getByRole('button', { name: 'Randomize fleet', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="battleship-ship-art-"]').length === 5);
    await page.getByRole('button', { name: 'Ready Player 1', exact: true }).click();
    await page.getByText('Your turn', { exact: true }).waitFor({ timeout: 5000 });
    const targetBoard = page.getByTestId('battleship-board-target');
    const ownBoard = page.getByTestId('battleship-board-own');
    await Promise.all([targetBoard.waitFor(), ownBoard.waitFor()]);
    const liveBounds = await assertLiveBounds(page, `${testCase.name} live`);
    const targetBox = liveBounds.target;
    const ownBox = liveBounds.own;
    const liveHeaderBounds = await assertHeaderBounds(ownBoard, `${testCase.name} live own`);
    assert.equal(await targetBoard.locator('[data-testid^="battleship-ship-art-"]').count(), 0,
      'intact private target art is not mounted');
    assert.equal(await targetBoard.locator('img,canvas').count(), 0);
    assert.equal(await ownBoard.locator('img,canvas').count(), 0);

    const saved = await savedSession(page);
    const viewerIndex = saved.viewerIndex;
    const ownFleet = saved.state.players[viewerIndex].fleet;
    assert.equal(ownFleet.length, 5);
    const liveAssets = {};
    for (const placement of ownFleet) {
      const length = assets[placement.id].width / 100;
      const inspected = await inspectArt(page, {
        id: placement.id, length, orientation: placement.orientation, placement,
        cellPrefix: 'battleship-own-cell', boardTestID: 'battleship-board-own', panelTestID: 'battleship-match-root',
      });
      liveAssets[placement.id] = { placement, wrapper: inspected.wrapper, viewBox: inspected.svgAttributes.viewBox, pathCount: inspected.paths.length };
    }
    result.live = { target: targetBox, own: ownBox, intactTargetArtCount: 0, ownAssets: liveAssets, headerBounds: liveHeaderBounds, noImageOrCanvas: true };
    result.screenshots.push(await screenshotPage(page, `live-${testCase.name}-full.png`, testCase.width, testCase.deviceScaleFactor));
    result.screenshots.push(await screenshotComponent(targetBoard, `live-${testCase.name}-target-board.png`, testCase.deviceScaleFactor));
    result.screenshots.push(await screenshotComponent(ownBoard, `live-${testCase.name}-own-board.png`, testCase.deviceScaleFactor));

    await page.setViewportSize(resized);
    await page.waitForFunction(({ width, height }) => innerWidth === width && innerHeight === height, resized);
    await page.waitForTimeout(100);
    const liveResized = await assertLiveBounds(page, `${testCase.name} live resized`);
    assert(!close(liveBounds.target.width, liveResized.target.width, 0.1), `orientation resize changes live target geometry in ${testCase.name}`);
    result.live.resize = { from: liveBounds, to: liveResized, headerBounds: await assertHeaderBounds(ownBoard, `${testCase.name} live resized own`) };
    result.screenshots.push(await screenshotComponent(targetBoard, `live-${testCase.name}-resized-target-board.png`, testCase.deviceScaleFactor));
    result.screenshots.push(await screenshotComponent(ownBoard, `live-${testCase.name}-resized-own-board.png`, testCase.deviceScaleFactor));
    await page.setViewportSize({ width: testCase.width, height: testCase.height });
    await page.waitForFunction(({ width, height }) => innerWidth === width && innerHeight === height,
      { width: testCase.width, height: testCase.height });
    await page.waitForTimeout(100);
    await assertLiveBounds(page, `${testCase.name} live restored`);

    const opponentIndex = viewerIndex === 0 ? 1 : 0;
    const destroyer = saved.state.players[opponentIndex].fleet.find(ship => ship.id === 'destroyer');
    assert(destroyer, 'computer fleet contains a destroyer for authorized sunk-art proof');
    const destroyerCells = cellsFor(destroyer, 2);
    for (const cell of destroyerCells) {
      const label = coordinate(cell);
      await page.getByTestId(`battleship-cell-${label}`).click();
      await page.getByRole('button', { name: `Confirm ${label}`, exact: true }).click();
      await page.getByText('Your turn', { exact: true }).waitFor({ timeout: 5000 });
    }
    const targetDestroyer = targetBoard.locator('[data-testid="battleship-ship-art-destroyer"]');
    await targetDestroyer.waitFor();
    assert.equal(await targetBoard.locator('[data-testid^="battleship-ship-art-"]').count(), 1,
      'only the sanitized sunk target ship is mounted');
    const sunkArt = await inspectArt(page, {
      id: 'destroyer', length: 2, orientation: destroyer.orientation, placement: destroyer,
      cellPrefix: 'battleship-cell', boardTestID: 'battleship-board-target', panelTestID: 'battleship-match-root',
    });
    const sunkState = await targetBoard.evaluate((board, expected) => {
      const labels = expected.map(cell => {
        const coordinate = `${String.fromCharCode(65 + cell.col)}${cell.row + 1}`;
        return board.querySelector(`[data-testid="battleship-cell-${coordinate}"]`)?.getAttribute('aria-label');
      });
      const sunkSymbols = [...board.querySelectorAll('*')]
        .filter(element => element.children.length === 0 && element.textContent === '■').length;
      return { labels, sunkSymbols };
    }, destroyerCells);
    assert(sunkState.labels.every(label => /, sunk$/.test(label || '')));
    assert(sunkState.sunkSymbols >= 2, 'sunk markers remain above the authorized art');
    result.sunk = { placement: destroyer, cells: destroyerCells, art: sunkArt.wrapper, labels: sunkState.labels, markerCount: sunkState.sunkSymbols, targetArtCount: 1 };
    result.screenshots.push(await screenshotPage(page, `sunk-${testCase.name}-full.png`, testCase.width, testCase.deviceScaleFactor));
    result.screenshots.push(await screenshotComponent(targetBoard, `sunk-${testCase.name}-target-board.png`, testCase.deviceScaleFactor));

    assert.deepEqual(errors, [], `${testCase.name} browser errors`);
    assert.deepEqual(failedRequests, [], `${testCase.name} failed requests`);
    result.passed = true;
    return result;
  } catch (error) {
    try {
      result.failureScreenshot = await screenshotPage(page, `failure-${testCase.name}-full.png`, page.viewportSize().width, testCase.deviceScaleFactor);
    } catch { /* retain the original audit failure */ }
    throw Object.assign(error, { result });
  } finally {
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const results = [];
  writeResults(results);
  const { server, url } = await startServer();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
        : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    for (const testCase of cases) {
      results.push(await runCase(browser, url, testCase));
      writeResults(results);
    }
    writeResults(results, 'passed');
    process.stdout.write(`${JSON.stringify({ passed: results.length, output, resultsPath }, null, 2)}\n`);
  } catch (error) {
    if (error.result) results.push({ ...error.result, passed: false, failure: String(error.stack || error) });
    writeResults(results, 'failed', error);
    throw error;
  } finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
