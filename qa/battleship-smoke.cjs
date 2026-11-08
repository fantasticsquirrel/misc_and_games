const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const output = path.resolve(process.env.BATTLESHIP_EVIDENCE || '/tmp/ui-captures/battleship/2026-11-08/interactive');
const url = process.env.GAME_HUB_URL || 'http://127.0.0.1:8129';
const storageKey = 'little-game-hub:v1';
const viewports = [
  { name: 'phone-320x640', width: 320, height: 640 },
  { name: 'phone-360x800', width: 360, height: 800 },
  { name: 'phone-390x844', width: 390, height: 844 },
  { name: 'phone-430x932', width: 430, height: 932 },
  { name: 'short-640x272', width: 640, height: 272 },
  { name: 'landscape-640x320', width: 640, height: 320 },
  { name: 'landscape-844x390', width: 844, height: 390 },
  { name: 'tablet-600x960', width: 600, height: 960 },
  { name: 'tablet-1024x768', width: 1024, height: 768 },
];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function startServer() {
  if (process.env.GAME_HUB_URL) return null;
  const child = spawn('python3', [
    '-m', 'http.server', '8129', '--bind', '127.0.0.1', '--directory', path.resolve('mobile/dist-web'),
  ], { stdio: 'ignore' });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null) throw Error('Battleship preview server exited before readiness');
    try { if ((await fetch(url)).ok) return child; } catch { /* readiness retry */ }
    await wait(100);
  }
  child.kill('SIGTERM');
  throw Error('Battleship preview server readiness timed out');
}

async function savedSession(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state ?? null, storageKey);
}

async function assertInside(locator, viewport, label) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert(box, `${label} has a rendered box`);
  assert(box.x >= -1 && box.y >= -1
    && box.x + box.width <= viewport.width + 1
    && box.y + box.height <= viewport.height + 1,
  `${label} fits ${viewport.name}: ${JSON.stringify(box)}`);
  return box;
}

async function assertTarget(locator, viewport, label) {
  const box = await assertInside(locator, viewport, label);
  assert(box.width >= 47.5 && box.height >= 47.5,
    `${label} keeps a 48 CSS pixel target: ${JSON.stringify(box)}`);
}

async function selectLocalSetup(page, { preset = 'quick-fleet', opponent = 'computer' } = {}) {
  // The native-style Modal can mount during Playwright's pointer stability
  // retry. Force a single activation so the newly mounted opaque overlay
  // cannot turn a successful activation into a false click timeout.
  await page.getByRole('button', { name: 'New game', exact: true }).click({ force: true });
  await page.getByRole('button', { name: 'Play locally', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Play locally', exact: true }).click();
  await page.getByRole('radio', {
    name: preset === 'classic' ? 'Classic · 10×10 · five ships' : 'Quick Fleet · 7×7 · three ships',
    exact: true,
  }).click();
  await page.getByRole('radio', {
    name: opponent === 'human' ? 'Two players on this device' : 'Play offline computer',
    exact: true,
  }).click();
  await page.getByRole('button', { name: 'Start new match', exact: true }).click();
  await page.getByTestId('battleship-board-setup').waitFor();
}

async function runViewport(browser, viewport) {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
  const page = await context.newPage();
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`); });
  page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`));
  try {
    await page.goto(url);
    await page.getByRole('button', { name: 'Play Battleship', exact: true }).click();
    const classicBoard = page.getByTestId('battleship-board-setup');
    await classicBoard.waitFor();
    await assertInside(classicBoard, viewport, 'Classic setup board');
    assert.equal(await page.locator('[data-testid^="battleship-cell-"]').count(), 100,
      'Classic renders exactly 100 board cells');
    await page.screenshot({ path: path.join(output, `setup-classic-${viewport.name}.png`) });

    const beforeNetwork = await savedSession(page);
    await page.getByRole('button', { name: 'New game', exact: true }).click({ force: true });
    await page.getByRole('button', { name: 'Join a game', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Join a game', exact: true }).click();
    const networkSetup = page.getByTestId('lan-setup');
    await networkSetup.waitFor();
    await assertInside(networkSetup, viewport, 'Network setup');
    assert.equal(await page.locator('[data-testid^="battleship-cell-"]').count(), 0,
      'network setup unmounts the offline private board');
    await page.getByText('Battleship · Network play', { exact: true }).waitFor();
    await page.getByText('1 · Connect to the host', { exact: true }).waitFor();
    await assertTarget(page.getByRole('button', { name: 'Back to play options', exact: true }), viewport, 'Back from network setup');
    await page.screenshot({ path: path.join(output, `network-join-${viewport.name}.png`) });
    await page.getByRole('button', { name: 'Back to play options', exact: true }).click();
    await page.getByTestId('battleship-privacy-cover').waitFor();
    assert.equal(await page.locator('[data-testid^="battleship-cell-"]').count(), 0,
      'returning from network setup conceals the preserved offline match');
    await page.getByRole('button', { name: /Reveal Player 1|Reveal Player 2/ }).click();
    await classicBoard.waitFor();
    assert.deepEqual(await savedSession(page), beforeNetwork,
      'entering and leaving network setup does not rewrite the offline private save');

    await page.getByRole('button', { name: 'Randomize fleet', exact: true }).scrollIntoViewIfNeeded();
    await assertTarget(page.getByRole('button', { name: 'Randomize fleet', exact: true }), viewport, 'Randomize fleet');
    await assertTarget(page.getByRole('radio', { name: 'Setup row 1', exact: true }), viewport, 'Setup row choice');
    await assertTarget(page.getByRole('radio', { name: 'Setup column A', exact: true }), viewport, 'Setup column choice');

    await selectLocalSetup(page);
    const quickBoard = page.getByTestId('battleship-board-setup');
    await assertInside(quickBoard, viewport, 'Quick Fleet setup board');
    assert.equal(await page.locator('[data-testid^="battleship-cell-"]').count(), 49,
      'Quick Fleet renders exactly 49 board cells');
    await page.getByRole('button', { name: 'Randomize fleet', exact: true }).click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state?.drafts?.[0]?.length === 3, storageKey);
    await page.getByRole('button', { name: 'Ready Player 1', exact: true }).click();
    await page.getByText('Your turn · select a target', { exact: true }).waitFor({ timeout: 5000 });

    const beforeSelection = await savedSession(page);
    await page.getByTestId('battleship-cell-A1').click();
    await page.getByRole('button', { name: 'Confirm A1', exact: true }).waitFor();
    assert.deepEqual(await savedSession(page), beforeSelection,
      'target selection is UI-only until explicit confirmation');
    await assertTarget(page.getByRole('radio', { name: 'Target row 1', exact: true }), viewport, 'Target row choice');
    await assertTarget(page.getByRole('radio', { name: 'Target column A', exact: true }), viewport, 'Target column choice');
    await assertTarget(page.getByRole('button', { name: 'Confirm A1', exact: true }), viewport, 'Confirm shot');
    await page.screenshot({ path: path.join(output, `target-selected-${viewport.name}.png`) });
    await page.getByRole('button', { name: 'Confirm A1', exact: true }).click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state?.state?.turnNumber >= 1, storageKey);
    assert.notDeepEqual(await savedSession(page), beforeSelection,
      'confirmed target advances durable state');
    await page.getByText('Your turn · select a target', { exact: true }).waitFor({ timeout: 5000 });
    await page.getByTestId('battleship-cell-A1').click();
    await page.getByText('A1 already has a confirmed result. Change either row or column.', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, `combat-${viewport.name}.png`) });

    const stateBeforeReload = (await savedSession(page)).state;
    await page.reload();
    await page.getByRole('button', { name: 'Continue Battleship', exact: true }).click();
    await page.getByTestId('battleship-privacy-cover').waitFor();
    assert.equal(await page.locator('[data-testid^="battleship-cell-"]').count(), 0,
      'reload returns to an opaque privacy cover without a private board tree');
    assert.deepEqual((await savedSession(page)).state, stateBeforeReload,
      'reload does not advance canonical game state');
    await page.screenshot({ path: path.join(output, `reload-cover-${viewport.name}.png`) });
    await page.getByRole('button', { name: /Reveal Player 1|Reveal Player 2/ }).click();

    await selectLocalSetup(page, { opponent: 'human' });
    await page.getByRole('button', { name: 'Randomize fleet', exact: true }).click();
    await page.getByRole('button', { name: 'Ready Player 1', exact: true }).click();
    const cover = page.getByTestId('battleship-privacy-cover');
    await cover.waitFor();
    assert.equal(await page.locator('[data-testid^="battleship-cell-"]').count(), 0,
      'pass-and-play cover unmounts every private cell');
    const coverText = await cover.innerText();
    assert.doesNotMatch(coverText, /carrier|battleship|cruiser|submarine|destroyer|patrol boat|scout/i,
      'pass-and-play cover contains no fleet identity or coordinates');
    await assertTarget(page.getByRole('button', { name: 'Reveal Player 2', exact: true }), viewport, 'Reveal next player');
    await page.screenshot({ path: path.join(output, `privacy-cover-${viewport.name}.png`) });

    assert.deepEqual(errors, [], `${viewport.name} has no browser console, page, or HTTP errors`);
    assert.deepEqual(failedRequests, [], `${viewport.name} has no failed requests`);
    return { viewport, screenshots: 6, errors, failedRequests, passed: true };
  } catch (error) {
    const failurePath = path.join(output, `failure-${viewport.name}.png`);
    try { await page.screenshot({ path: failurePath }); } catch { /* preserve original failure */ }
    throw Object.assign(error, { viewport, errors, failedRequests, failurePath });
  } finally {
    await context.close();
  }
}

async function runZoomedShortLandscape(browser) {
  const viewport = { name: 'short-640x272-zoom200', width: 640, height: 272 };
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
  const page = await context.newPage();
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`); });
  page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`));
  try {
    await page.goto(url);
    await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
    await page.getByRole('button', { name: 'Play Battleship', exact: true }).click();
    const board = page.getByTestId('battleship-board-setup');
    await board.waitFor();
    await assertInside(board, viewport, '200% zoom setup board');
    const geometry = await page.evaluate(() => Object.fromEntries(['battleship-setup-root', 'battleship-setup-controls', 'battleship-board-setup'].map(id => {
      const element = document.querySelector(`[data-testid="${id}"]`);
      const rect = element?.getBoundingClientRect();
      return [id, { rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        clientHeight: element?.clientHeight ?? null, scrollHeight: element?.scrollHeight ?? null }];
    })));
    console.log(JSON.stringify({ zoomGeometry: geometry }));
    const randomize = page.getByRole('button', { name: 'Randomize fleet', exact: true });
    const randomizeBox = await assertInside(randomize, viewport, '200% zoom Randomize fleet');
    assert(randomizeBox.width >= 95 && randomizeBox.height >= 95,
      `200% zoom keeps the 48 CSS pixel control visibly doubled: ${JSON.stringify(randomizeBox)}`);
    await page.screenshot({ path: path.join(output, 'zoom200-local-short-640x272.png') });
    await page.getByTestId('battleship-setup-root').screenshot({ path: path.join(output, 'zoom200-local-component-short-640x272.png') });

    await page.getByRole('button', { name: 'New game', exact: true }).click();
    await page.getByRole('button', { name: 'Join a game', exact: true }).click();
    await page.getByTestId('lan-setup').waitFor();
    const scrollTop = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="lan-setup"]');
      if (scroller) scroller.scrollTop += 40;
      return scroller?.scrollTop ?? 0;
    });
    assert(scrollTop > 0, '200% zoom network shell remains vertically scrollable');
    await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="lan-setup"]');
      if (scroller) scroller.scrollTop = 0;
    });
    const networkTitle = page.getByRole('heading', { name: 'Battleship · Network play', exact: true });
    await assertInside(networkTitle, viewport, '200% zoom network title');
    await page.screenshot({ path: path.join(output, 'zoom200-network-title-short-640x272.png') });
    await page.getByTestId('lan-heading').screenshot({ path: path.join(output, 'zoom200-network-title-component-short-640x272.png') });
    const networkGeometry = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="lan-setup"]');
      const heading = document.querySelector('[data-testid="lan-heading"]');
      const title = heading?.querySelector('[role="heading"]');
      const box = element => {
        const rect = element?.getBoundingClientRect();
        return rect ? { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height } : null;
      };
      return { scroller: box(scroller), heading: box(heading), title: box(title), scrollTop: scroller?.scrollTop ?? null };
    });
    console.log(JSON.stringify({ zoomNetworkGeometry: networkGeometry }));
    assert(networkGeometry.scroller && networkGeometry.title,
      `200% zoom network shell and title geometry are available: ${JSON.stringify(networkGeometry)}`);
    assert(networkGeometry.title.top >= networkGeometry.scroller.top,
      `200% zoom network title glyph box clears the fixed scroll shell top: ${JSON.stringify(networkGeometry)}`);
    assert(networkGeometry.title.bottom <= networkGeometry.scroller.bottom,
      `200% zoom network title glyph box clears the fixed scroll shell bottom: ${JSON.stringify(networkGeometry)}`);
    const back = page.getByRole('button', { name: 'Back to play options', exact: true });
    const backBox = await assertInside(back, viewport, '200% zoom network Back');
    assert(backBox.width >= 95 && backBox.height >= 95,
      `200% zoom keeps the network Back control visibly doubled: ${JSON.stringify(backBox)}`);
    await page.screenshot({ path: path.join(output, 'zoom200-network-short-640x272.png') });
    assert.deepEqual(errors, [], '200% short landscape has no browser console, page, or HTTP errors');
    assert.deepEqual(failedRequests, [], '200% short landscape has no failed requests');
    return { viewport, zoom: 2, screenshots: 5, errors, failedRequests, passed: true };
  } catch (error) {
    const failurePath = path.join(output, 'failure-short-640x272-zoom200.png');
    try { await page.screenshot({ path: failurePath }); } catch { /* preserve original failure */ }
    throw Object.assign(error, { viewport, errors, failedRequests, failurePath });
  } finally {
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = await startServer();
  let browser;
  const results = [];
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    if (process.env.BATTLESHIP_ONLY_ZOOM !== '1') {
      for (const viewport of viewports) {
        results.push(await runViewport(browser, viewport));
        fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
      }
    }
    results.push(await runZoomedShortLandscape(browser));
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify({ passed: results.length, evidence: output, results }, null, 2));
  } catch (error) {
    fs.writeFileSync(path.join(output, 'failure.json'), JSON.stringify({
      failure: String(error?.stack || error),
      viewport: error.viewport,
      errors: error.errors,
      failedRequests: error.failedRequests,
      failurePath: error.failurePath,
      completed: results,
    }, null, 2));
    throw error;
  } finally {
    if (browser) await browser.close();
    if (server) server.kill('SIGTERM');
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
