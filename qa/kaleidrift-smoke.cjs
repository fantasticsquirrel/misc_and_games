const assert = require('node:assert/strict');
const path = require('node:path');

function assertInViewport(box, viewport, label) {
  assert(box, `${label} has bounds`);
  assert(box.x >= -1 && box.y >= -1 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
    `${label} fits viewport: ${JSON.stringify(box)}`);
}

async function assertVisibleActionsFit(page, viewport) {
  const actions = [...await page.getByRole('button').all(), ...await page.getByRole('radio').all()];
  for (const action of actions) {
    if (!await action.isVisible()) continue;
    await action.scrollIntoViewIfNeeded();
    assertInViewport(await action.boundingBox(), viewport, await action.getAttribute('aria-label') || await action.innerText());
  }
}

async function tapAt(page, point) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 41, ...point }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

async function exerciseDualStick(page, viewport, output) {
  const surface = await page.getByTestId('polygon-panic-touch-surface').boundingBox();
  assertInViewport(surface, viewport, 'Polygon Panic touch surface');
  const cdp = await page.context().newCDPSession(page);
  const point = (id, x, y) => ({ id, x, y });
  const leftStart = point(11, surface.x + surface.width * 0.22, surface.y + surface.height * 0.78);
  const leftMove = point(11, surface.x + surface.width * 0.34, surface.y + surface.height * 0.78);
  const rightStart = point(12, surface.x + surface.width * 0.78, surface.y + surface.height * 0.78);
  const rightMove = point(12, surface.x + surface.width * 0.78, surface.y + surface.height * 0.64);
  const scrollBefore = await page.evaluate(() => [window.scrollX, window.scrollY]);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [leftStart] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [leftStart, rightStart] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [leftMove, rightMove] });
    await page.waitForFunction(() => document.querySelector('[data-testid="polygon-panic-move-state"]')?.textContent === 'right'
      && document.querySelector('[data-testid="polygon-panic-aim-state"]')?.textContent === 'up');
    await page.waitForFunction(() => document.querySelector('[data-testid^="polygon-panic-shot-tail-"]'), undefined, { timeout: 3000 });
    assert.match(await page.getByTestId('polygon-panic-move-stick').getAttribute('aria-label'), /right/i, 'move stick announces active direction');
    assert.match(await page.getByTestId('polygon-panic-aim-stick').getAttribute('aria-label'), /up/i, 'aim stick announces active direction');
    await page.screenshot({ path: path.join(output, `polygon-panic-active-${viewport.name}.png`) });

    // CDP touchEnd lists the contacts ending; this releases only Move and keeps Aim live.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [leftMove] });
    await page.waitForFunction(() => document.querySelector('[data-testid="polygon-panic-move-state"]')?.textContent === 'Idle'
      && document.querySelector('[data-testid="polygon-panic-aim-state"]')?.textContent === 'up');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => document.querySelector('[data-testid="polygon-panic-move-state"]')?.textContent === 'Idle'
      && document.querySelector('[data-testid="polygon-panic-aim-state"]')?.textContent === 'Idle');

    const pinchLeft = point(21, surface.x + surface.width * 0.24, surface.y + surface.height * 0.72);
    const pinchRight = point(22, surface.x + surface.width * 0.76, surface.y + surface.height * 0.72);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pinchLeft] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pinchLeft, pinchRight] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
      point(21, surface.x + surface.width * 0.38, surface.y + surface.height * 0.58),
      point(22, surface.x + surface.width * 0.62, surface.y + surface.height * 0.58),
    ] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  assert.deepEqual(await page.evaluate(() => [window.scrollX, window.scrollY]), scrollBefore, 'multi-touch cannot scroll the immersive game');
  assert.equal(await page.evaluate(() => window.getSelection()?.toString() ?? ''), '', 'multi-touch does not select gameplay text');
}

async function proveReducedEffects(page) {
  const aim = await page.getByTestId('polygon-panic-aim-stick').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const start = { id: 31, x: aim.x + aim.width / 2, y: aim.y + aim.height / 2 };
  const moved = { id: 31, x: aim.x + aim.width * 0.82, y: aim.y + aim.height / 2 };
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [moved] });
    await page.waitForFunction(() => document.querySelector('[data-testid^="polygon-panic-shot-"]')
      && !document.querySelector('[data-testid^="polygon-panic-shot-tail-"]'), undefined, { timeout: 3000 });
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }
}

module.exports = async function polygonPanicSmoke(page, viewport, output) {
  await page.getByRole('button', { name: 'Play Polygon Panic', exact: true }).click();
  const screen = page.getByTestId('polygon-panic-screen');
  assertInViewport(await screen.boundingBox(), viewport, 'Polygon Panic immersive screen');
  assert.equal(await page.getByTestId('game-header').count(), 0, 'immersive game has no library header');
  assert.equal(await page.getByRole('button', { name: 'All games', exact: true }).count(), 0, 'immersive game has no library exit button');
  assert.equal(await page.getByRole('button', { name: 'Pause Polygon Panic', exact: true }).innerText(), 'Pause', 'compact Pause label keeps the top-right target unclipped');
  for (const label of ['Pause Polygon Panic', 'Start run']) assertInViewport(await page.getByRole('button', { name: label, exact: true }).boundingBox(), viewport, label);
  for (const id of ['polygon-panic-move-stick', 'polygon-panic-aim-stick']) assertInViewport(await page.getByTestId(id).boundingBox(), viewport, id);
  const gameplayScrollers = await screen.evaluate(root => [...root.querySelectorAll('*')]
    .filter(node => node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(node).overflowY))
    .map(node => node.getAttribute('data-testid') || node.tagName));
  assert.deepEqual(gameplayScrollers, [], 'Polygon Panic has no gameplay scrolling container');

  await page.getByRole('button', { name: 'Start run', exact: true }).click();
  await page.getByLabel(/Polygon Panic glassfield\. playing\./).waitFor();
  await exerciseDualStick(page, viewport, output);

  const pauseBox = await page.getByRole('button', { name: 'Pause Polygon Panic', exact: true }).boundingBox();
  await tapAt(page, { x: pauseBox.x + pauseBox.width / 2, y: pauseBox.y + pauseBox.height / 2 });
  await page.getByRole('heading', { name: 'Paused', exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, `polygon-panic-paused-${viewport.name}.png`) });
  await assertVisibleActionsFit(page, viewport);

  const moveBefore = await page.getByTestId('polygon-panic-move-stick').boundingBox();
  const aimBefore = await page.getByTestId('polygon-panic-aim-stick').boundingBox();
  const standardBorder = await page.getByTestId('polygon-panic-move-stick').evaluate(node => getComputedStyle(node).borderTopWidth);
  assert(moveBefore.x < aimBefore.x, 'default physical layout puts Move left of Aim');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('radio', { name: 'Aim stick on left', exact: true }).click();
  await page.getByRole('radio', { name: 'High contrast controls', exact: true }).click();
  await page.getByRole('radio', { name: 'Reduced effects', exact: true }).click();
  assert.equal(await page.getByRole('radio', { name: 'Aim stick on left', exact: true }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('radio', { name: 'High contrast controls', exact: true }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('radio', { name: 'Reduced effects', exact: true }).getAttribute('aria-checked'), 'true');
  const moveAfter = await page.getByTestId('polygon-panic-move-stick').boundingBox();
  const aimAfter = await page.getByTestId('polygon-panic-aim-stick').boundingBox();
  assert(moveAfter.x > aimAfter.x, 'left-handed setting swaps the physical controls');
  assert(parseFloat(await page.getByTestId('polygon-panic-move-stick').evaluate(node => getComputedStyle(node).borderTopWidth)) > parseFloat(standardBorder), 'high contrast increases control border contrast');
  await assertVisibleActionsFit(page, viewport);
  await page.getByRole('button', { name: 'Done', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(output, `polygon-panic-settings-${viewport.name}.png`) });

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'How to play', exact: true }).click();
  await page.getByText(/10 temporary weapons/i).waitFor();
  await page.getByText(/Spinning lasers/i).waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('heading', { name: 'Paused', exact: true }).waitFor({ state: 'hidden' });
  await page.getByLabel(/Polygon Panic glassfield\. playing\./).waitFor();
  await proveReducedEffects(page);
  await page.getByRole('button', { name: 'Pause Polygon Panic', exact: true }).click();
  await page.getByRole('button', { name: 'Exit to library', exact: true }).click();
  await page.getByRole('heading', { name: 'Exit to library?', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('heading', { name: 'Paused', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Exit to library', exact: true }).click();
  await page.getByRole('button', { name: 'Exit to library', exact: true }).click();
  await page.getByRole('button', { name: 'Play Polygon Panic', exact: true }).waitFor();

  await page.reload();
  await page.getByRole('button', { name: 'Play Polygon Panic', exact: true }).click();
  assert((await page.getByTestId('polygon-panic-move-stick').boundingBox()).x > (await page.getByTestId('polygon-panic-aim-stick').boundingBox()).x,
    'stick layout persists across reload');
  return { immersive: true, dualTouch: true, pauseJourney: true, settingsPersist: true };
};
