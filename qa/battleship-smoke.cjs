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

async function assertNoDocumentScroll(page, viewport, label) {
  const geometry = await page.evaluate(() => ({
    body: { clientHeight: document.body.clientHeight, scrollHeight: document.body.scrollHeight },
    html: { clientHeight: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight },
  }));
  assert(geometry.body.scrollHeight <= geometry.body.clientHeight + 1,
    `${label} has no body scroll in ${viewport.name}: ${JSON.stringify(geometry)}`);
  assert(geometry.html.scrollHeight <= geometry.html.clientHeight + 1,
    `${label} has no document scroll in ${viewport.name}: ${JSON.stringify(geometry)}`);
  return geometry;
}

async function assertCompleteBattleshipTitle(page, viewport, label) {
  const metrics = await page.getByTestId('app-brand-title').evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const glyph = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return {
      text: element.textContent,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      box: { left: box.left, right: box.right, width: box.width },
      glyph: { left: glyph.left, right: glyph.right, width: glyph.width },
    };
  });
  assert.equal(metrics.text, 'Battleship', `${label} retains the complete title text in ${viewport.name}`);
  assert(metrics.scrollWidth <= metrics.clientWidth + 0.5,
    `${label} title has no horizontal glyph overflow in ${viewport.name}: ${JSON.stringify(metrics)}`);
  assert(metrics.glyph.right <= metrics.box.right + 0.5 && metrics.glyph.left >= metrics.box.left - 0.5,
    `${label} title glyphs fit their visible box in ${viewport.name}: ${JSON.stringify(metrics)}`);
  return metrics;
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
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, hasTouch: true });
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
    assert.equal(await page.getByText('Battleship', { exact: true }).count(), 1,
      'the compact shell owns the only Battleship title');
    await assertCompleteBattleshipTitle(page, viewport, 'Setup');
    assert.equal(await page.getByRole('radio', { name: /^Setup (?:row|column)/ }).count(), 0,
      'setup row and column pickers are removed');
    // The setup board renders before the computer places its fleet and checkpoints.
    // Read a real persisted baseline before testing that preview taps do not change it.
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state != null, storageKey);
    const initialDraft = await savedSession(page);
    assert.deepEqual(initialDraft.drafts[0], [], 'the first checkpoint has no human placements');
    await page.getByTestId('battleship-cell-B2').tap();
    await page.getByText('Draft · B2 · horizontal', { exact: true }).waitFor();
    assert.deepEqual((await savedSession(page)).drafts[0], initialDraft.drafts[0],
      'a board tap only previews and does not auto-commit a placement');
    await page.getByTestId('battleship-cell-B2').tap();
    await page.getByText('Draft · B2 · vertical', { exact: true }).waitFor();
    assert.deepEqual((await savedSession(page)).drafts[0], initialDraft.drafts[0],
      'a same-target double tap rotates the draft without saving it');
    await page.getByTestId('battleship-cell-C2').tap();
    await page.getByText('Draft · C2 · vertical', { exact: true }).waitFor();
    assert.deepEqual((await savedSession(page)).drafts[0], initialDraft.drafts[0],
      'a fast different-target tap moves the draft without rotation or commit');
    await page.getByRole('button', { name: 'Confirm carrier', exact: true }).click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state?.drafts?.[0]?.length === 1, storageKey);
    assert.deepEqual((await savedSession(page)).drafts[0], [{ id: 'carrier', row: 1, col: 2, orientation: 'vertical' }],
      'Confirm ship is the only placement interaction that saves the draft');
    await assertNoDocumentScroll(page, viewport, 'Classic setup');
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

    await selectLocalSetup(page);
    const quickBoard = page.getByTestId('battleship-board-setup');
    await assertInside(quickBoard, viewport, 'Quick Fleet setup board');
    assert.equal(await page.locator('[data-testid^="battleship-cell-"]').count(), 49,
      'Quick Fleet renders exactly 49 board cells');
    await page.getByRole('button', { name: 'Randomize fleet', exact: true }).click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state?.drafts?.[0]?.length === 3, storageKey);
    await page.getByRole('button', { name: 'Ready Player 1', exact: true }).click();
    await page.getByText('Your turn', { exact: true }).waitFor({ timeout: 5000 });
    const targetBoard = page.getByTestId('battleship-board-target');
    const ownBoard = page.getByTestId('battleship-board-own');
    const confirmRow = page.getByTestId('battleship-confirm-row');
    const [targetBox, confirmBox, ownBox] = await Promise.all([
      assertInside(targetBoard, viewport, 'Opponent target board'),
      assertInside(confirmRow, viewport, 'Shot confirmation row'),
      assertInside(ownBoard, viewport, 'Smaller own board'),
    ]);
    assert(targetBox.width > ownBox.width, `opponent board is larger than own board: ${JSON.stringify({ targetBox, ownBox })}`);
    assert(targetBox.y + targetBox.height <= confirmBox.y + 1 && confirmBox.y + confirmBox.height <= ownBox.y + 1,
      `opponent board, Confirm, and own board render in that order: ${JSON.stringify({ targetBox, confirmBox, ownBox })}`);
    assert.equal(await page.getByRole('tab').count(), 0, 'combat has no board tabs');
    assert.equal(await page.getByRole('radio', { name: /^Target (?:row|column)/ }).count(), 0,
      'shot row and column pickers are removed');
    await assertNoDocumentScroll(page, viewport, 'Quick Fleet combat');
    await assertCompleteBattleshipTitle(page, viewport, 'Combat');

    const beforeSelection = await savedSession(page);
    await page.getByTestId('battleship-cell-A1').tap();
    await page.getByRole('button', { name: 'Confirm A1', exact: true }).waitFor();
    assert.deepEqual(await savedSession(page), beforeSelection,
      'target selection is UI-only until explicit confirmation');
    await assertTarget(page.getByRole('button', { name: 'Confirm A1', exact: true }), viewport, 'Confirm shot');
    await page.screenshot({ path: path.join(output, `target-selected-${viewport.name}.png`) });
    await page.getByRole('button', { name: 'Confirm A1', exact: true }).click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.sessions?.battleship?.state?.state?.turnNumber >= 1, storageKey);
    assert.notDeepEqual(await savedSession(page), beforeSelection,
      'confirmed target advances durable state');
    await page.getByText('Your turn', { exact: true }).waitFor({ timeout: 5000 });
    const historyTrigger = page.getByRole('button', { name: 'Shot history', exact: true });
    await historyTrigger.click();
    await page.getByRole('heading', { name: 'Shot history', exact: true }).waitFor();
    await page.getByText('Your confirmed shots · 1', { exact: true }).waitFor();
    assert.equal(await page.getByText(/^A1 · (?:miss|hit|sunk)/).count(), 1,
      'history exposes the actor\'s sanitized confirmed result');
    await page.screenshot({ path: path.join(output, `history-menu-${viewport.name}.png`) });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Shot history');
    await page.getByTestId('battleship-cell-A1').tap();
    await page.getByText('Already confirmed · choose another cell', { exact: true }).waitFor();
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
    return { viewport, screenshots: 7, errors, failedRequests, passed: true };
  } catch (error) {
    const failurePath = path.join(output, `failure-${viewport.name}.png`);
    try { await page.screenshot({ path: failurePath }); } catch { /* preserve original failure */ }
    throw Object.assign(error, { viewport, errors, failedRequests, failurePath });
  } finally {
    await context.close();
  }
}

async function runLargeTextShortLandscape(browser, viewport) {
  const zoom = 1.25;
  const artifact = `${viewport.width}x${viewport.height}`;
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`); });
  page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`));
  try {
    await page.goto(url);
    await page.evaluate(value => { document.documentElement.style.zoom = String(value); }, zoom);
    await page.getByRole('button', { name: 'Play Battleship', exact: true }).click();
    const board = page.getByTestId('battleship-board-setup');
    await board.waitFor();
    const boardBox = await assertInside(board, viewport, '125% large-text setup board');
    assert(boardBox.width > 0 && boardBox.height > 0, `125% large-text setup keeps a positive board: ${JSON.stringify(boardBox)}`);
    const geometry = await page.evaluate(() => Object.fromEntries(['battleship-setup-root', 'battleship-setup-controls', 'battleship-board-setup'].map(id => {
      const element = document.querySelector(`[data-testid="${id}"]`);
      const rect = element?.getBoundingClientRect();
      return [id, { rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        clientHeight: element?.clientHeight ?? null, scrollHeight: element?.scrollHeight ?? null }];
    })));
    console.log(JSON.stringify({ zoomGeometry: geometry }));
    assert((geometry['battleship-setup-controls'].rect?.height ?? 0) > 0,
      `125% large-text setup keeps controls visible: ${JSON.stringify(geometry)}`);
    await assertNoDocumentScroll(page, viewport, '125% large-text setup');
    const randomize = page.getByRole('button', { name: 'Randomize fleet', exact: true });
    const randomizeBox = await assertInside(randomize, viewport, '125% large-text Randomize fleet');
    assert(randomizeBox.width >= 47.5 && randomizeBox.height >= 47.5,
      `125% large-text keeps a physical 48 pixel compact control target: ${JSON.stringify(randomizeBox)}`);
    await page.screenshot({ path: path.join(output, `large-text-125-local-${artifact}.png`) });
    await page.getByTestId('battleship-setup-root').screenshot({ path: path.join(output, `large-text-125-local-component-${artifact}.png`) });

    await page.getByRole('button', { name: 'New game', exact: true }).click();
    await page.getByRole('button', { name: 'Join a game', exact: true }).click();
    await page.getByTestId('lan-setup').waitFor();
    const scrollTop = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="lan-setup"]');
      if (scroller) scroller.scrollTop += 40;
      return scroller?.scrollTop ?? 0;
    });
    assert(scrollTop > 0, '125% large-text network connection shell retains its bounded internal scroll region');
    await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="lan-setup"]');
      if (scroller) scroller.scrollTop = 0;
    });
    const networkTitle = page.getByRole('heading', { name: 'Battleship · Network play', exact: true });
    await assertInside(networkTitle, viewport, '125% large-text network title');
    await page.screenshot({ path: path.join(output, `large-text-125-network-title-${artifact}.png`) });
    await page.getByTestId('lan-heading').screenshot({ path: path.join(output, `large-text-125-network-title-component-${artifact}.png`) });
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
      `125% large-text network shell and title geometry are available: ${JSON.stringify(networkGeometry)}`);
    assert(networkGeometry.title.top >= networkGeometry.scroller.top,
      `125% large-text network title glyph box clears the fixed scroll shell top: ${JSON.stringify(networkGeometry)}`);
    assert(networkGeometry.title.bottom <= networkGeometry.scroller.bottom,
      `125% large-text network title glyph box clears the fixed scroll shell bottom: ${JSON.stringify(networkGeometry)}`);
    const back = page.getByRole('button', { name: 'Back to play options', exact: true });
    const backBox = await assertInside(back, viewport, '125% large-text network Back');
    assert(backBox.width >= 59.5 && backBox.height >= 59.5,
      `125% large-text keeps the network Back control visibly scaled: ${JSON.stringify(backBox)}`);
    await page.screenshot({ path: path.join(output, `large-text-125-network-${artifact}.png`) });
    assert.deepEqual(errors, [], '125% large-text short landscape has no browser console, page, or HTTP errors');
    assert.deepEqual(failedRequests, [], '125% large-text short landscape has no failed requests');
    return { viewport, zoom, screenshots: 5, errors, failedRequests, passed: true };
  } catch (error) {
    const failurePath = path.join(output, `failure-large-text-125-${artifact}.png`);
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
    for (const viewport of [
      { name: 'large-text-125-original-short-640x272', width: 640, height: 272 },
      { name: 'large-text-125-roomy-800x340', width: 800, height: 340 },
    ]) {
      results.push(await runLargeTextShortLandscape(browser, viewport));
      fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
    }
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
