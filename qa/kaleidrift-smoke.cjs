const assert = require('node:assert/strict');
const path = require('node:path');

function assertInViewport(box, viewport, label) {
  assert(box, `${label} has bounds`);
  assert(box.x >= -1 && box.y >= -1 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
    `${label} fits viewport: ${JSON.stringify(box)}`);
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function assertLandscapeLayout(page, viewport) {
  const board = await page.getByTestId('polygon-panic-board').boundingBox();
  const hud = await page.getByTestId('polygon-panic-hud').boundingBox();
  const pause = await page.getByRole('button', { name: 'Pause Polygon Panic', exact: true }).boundingBox();
  const move = await page.getByTestId('polygon-panic-move-stick').boundingBox();
  const aim = await page.getByTestId('polygon-panic-aim-stick').boundingBox();
  for (const [box, label] of [[board, 'Polygon Panic board'], [hud, 'Polygon Panic HUD'], [pause, 'Polygon Panic Pause'], [move, 'Polygon Panic Move stick'], [aim, 'Polygon Panic Aim stick']]) assertInViewport(box, viewport, label);
  if (viewport.width > viewport.height) {
    assert(Math.abs(board.width / board.height - 783 / 540) < 0.02, `wide Glassfield keeps the 1.45 landscape ratio: ${JSON.stringify(board)}`);
    assert(hud.x + hud.width <= board.x + 1, `compact HUD grid stays clear of the centered board: ${JSON.stringify({hud, board})}`);
    assert(board.x + board.width <= pause.x - 1, `Pause stays clear of the centered board: ${JSON.stringify({pause, board})}`);
    assert(Math.abs(board.x + board.width / 2 - viewport.width / 2) <= 2, `board stays horizontally centered: ${JSON.stringify(board)}`);
    assert(hud.height >= 60, `HUD uses a compact multi-row grid in landscape: ${JSON.stringify(hud)}`);
    const leftClearance = hud.x + hud.width + 8;
    const rightClearance = viewport.width - (pause.x - 8);
    const centeredBoardWidth = viewport.width - Math.max(leftClearance, rightClearance) * 2;
    const heightLimitedBoardWidth = (viewport.height - 16) * 783 / 540;
    assert(board.width >= Math.min(centeredBoardWidth, heightLimitedBoardWidth) - 2, `board uses the largest centered arena dimension: ${JSON.stringify({hud, pause, board})}`);
    if (heightLimitedBoardWidth <= centeredBoardWidth + 2) {
      assert(board.y <= 10 && board.y + board.height >= viewport.height - 10, `height-limited landscape board reaches the top and bottom arena edges: ${JSON.stringify(board)}`);
    } else {
      assert(Math.abs(board.y + board.height / 2 - viewport.height / 2) <= 2, `width-limited centered board stays vertically centered: ${JSON.stringify(board)}`);
    }
    assert(!overlaps(hud, pause), 'HUD does not collide with Pause');
    assert(!overlaps(move, aim), 'Move and Aim controls stay separate');
    const minimumBottomInset = viewport.width < 1150 ? 32 : 48;
    for (const [box, label] of [[move, 'Move stick'], [aim, 'Aim stick']]) {
      assert(viewport.height - (box.y + box.height) >= minimumBottomInset, `${label} is raised above the bottom edge`);
    }
    for (const [box, label] of [[pause, 'Pause'], [move, 'Move stick'], [aim, 'Aim stick']]) {
      assert(box.width >= 47.5 && box.height >= 47.5, `${label} keeps a 48px touch target`);
    }
  }
}

async function assertVisibleActionsFit(page, viewport) {
  const actions = [...await page.getByRole('button').all(), ...await page.getByRole('radio').all()];
  for (const action of actions) {
    if (!await action.isVisible()) continue;
    await action.scrollIntoViewIfNeeded();
    const label = await action.getAttribute('aria-label') || await action.innerText();
    const box = await action.boundingBox();
    assertInViewport(box, viewport, label);
    assert(box.width >= 47.5 && box.height >= 47.5, `${label} keeps a 48px touch target`);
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
  await page.evaluate(() => {
    const current = JSON.parse(localStorage.getItem('little-game-hub:v1') || '{}');
    localStorage.setItem('little-game-hub:v1', JSON.stringify({
      ...current,
      version: 5,
      best: { ...(current.best || {}), kaleidrift:5, 'kaleidrift:arcade':40, 'kaleidrift:campaign':90 },
      kaleidrift: { stickLayout:'move-left', effects:'full', controlOpacity:'standard' },
      kaleidriftCampaign: { credits:90, highestUnlocked:12, unlockedAttacks:['pulse','trident'], equippedAttack:'pulse', techRanks:{'trident-unlock':1} },
    }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Play Polygon Panic', exact: true }).click();
  let screen = page.getByTestId('polygon-panic-screen');
  assertInViewport(await screen.boundingBox(), viewport, 'Polygon Panic immersive screen');
  assert.equal(await page.getByTestId('game-header').count(), 0, 'immersive game has no library header');
  assert.equal(await page.getByRole('button', { name: 'All games', exact: true }).count(), 0, 'immersive game has no library exit button');
  assert.equal(await page.getByRole('button', { name: 'Pause Polygon Panic', exact: true }).innerText(), 'Pause', 'Pause keeps a whole-word top-right target');
  for (const label of ['Pause Polygon Panic', 'Start Arcade', 'Start Campaign level 12', 'Open campaign armory']) assertInViewport(await page.getByRole('button', { name: label, exact: true }).boundingBox(), viewport, label);
  await assertLandscapeLayout(page, viewport);
  if (viewport.name === 'landscape') {
    assert.equal(Number(await page.getByTestId('best').innerText()),40,'Arcade uses its own best');
    await page.getByRole('button', { name: 'Start Campaign level 12', exact: true }).click();
    await page.getByLabel(/Polygon Panic glassfield\. playing\./).waitFor();
    assert.equal(Number(await page.getByTestId('best').innerText()),90,'Campaign uses its own best');
    await page.screenshot({ path: path.join(output, 'polygon-panic-campaign-best-landscape.png') });
    await page.reload();
    await page.getByRole('button', { name: 'Continue Polygon Panic', exact: true }).click();
    screen = page.getByTestId('polygon-panic-screen');
    await page.getByRole('button',{name:'Restart run',exact:true}).click();
    await page.getByRole('button',{name:'Start fresh run',exact:true}).click();
  }
  await page.getByRole('button', { name: 'Open campaign armory', exact: true }).click();
  await page.getByRole('heading', { name: 'Campaign armory', exact: true }).waitFor();
  await assertVisibleActionsFit(page, viewport);
  assert.equal(await page.getByText('Credits: 90', { exact: true }).count(), 1, 'campaign credits render in the armory');
  await page.getByRole('button', {name:'Select Trident — Owned',exact:true}).click();
  await page.getByRole('button', { name: 'Upgrade · 44 credits — Trident projectile count', exact: true }).click();
  await page.getByText('Credits: 46', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', {name:'Upgrade · 88 credits — Trident projectile count',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button', { name: 'Equip Trident', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Upgrade · 33 credits — Trident fire rate', exact: true }).click();
  await page.getByText('Credits: 13', { exact: true }).waitFor();
  await page.waitForFunction(() => {const p=JSON.parse(localStorage.getItem('little-game-hub:v1')).kaleidriftCampaign;return p.techRanks['trident-count']===1&&p.techRanks['trident-speed']===1;});
  await page.screenshot({ path:path.join(output, `polygon-panic-upgrades-${viewport.name}.png`) });
  await page.getByRole('button', { name: 'Done — close campaign armory', exact: true }).click();
  await page.getByRole('heading', { name: 'Campaign armory', exact: true }).waitFor({ state:'hidden' });
  for (const id of ['polygon-panic-move-stick', 'polygon-panic-aim-stick']) assertInViewport(await page.getByTestId(id).boundingBox(), viewport, id);
  const gameplayScrollers = await screen.evaluate(root => [...root.querySelectorAll('*')]
    .filter(node => node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(node).overflowY))
    .map(node => node.getAttribute('data-testid') || node.tagName));
  assert.deepEqual(gameplayScrollers, [], 'Polygon Panic has no gameplay scrolling container');

  await page.getByRole('button', { name: 'Start Arcade', exact: true }).click();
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
  await page.getByRole('button', { name: 'Continue Polygon Panic', exact: true }).waitFor();

  await page.reload();
  await page.getByRole('button', { name: 'Continue Polygon Panic', exact: true }).click();
  assert((await page.getByTestId('polygon-panic-move-stick').boundingBox()).x > (await page.getByTestId('polygon-panic-aim-stick').boundingBox()).x,
    'stick layout persists across reload');
  const savedBeforeReset = await page.evaluate(() => JSON.parse(localStorage.getItem('little-game-hub:v1')));
  assert.equal(savedBeforeReset.kaleidriftCampaign.techRanks['trident-count'],1);
  assert.equal(savedBeforeReset.kaleidriftCampaign.techRanks['trident-speed'],1);
  // A restored run is paused, not discarded. Deliberately replace it via the existing confirmation.
  await page.getByRole('button', {name:'Restart run',exact:true}).click();
  await page.getByRole('button', {name:'Start fresh run',exact:true}).click();
  await page.getByRole('button', {name:'Open campaign armory',exact:true}).click();
  await page.getByRole('button', {name:'Campaign options',exact:true}).click();
  await page.getByRole('button', {name:'Reset campaign progress',exact:true}).click();
  await page.getByRole('button', {name:'Continue to final confirmation',exact:true}).click();
  await page.getByRole('button', {name:'Cancel reset',exact:true}).click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('little-game-hub:v1')).kaleidriftCampaign.credits),13);
  await page.getByRole('button', {name:'Reset campaign progress',exact:true}).click();
  await page.getByRole('button', {name:'Continue to final confirmation',exact:true}).click();
  await page.screenshot({path:path.join(output,`polygon-panic-reset-${viewport.name}.png`)});
  await page.getByRole('button', {name:'Erase campaign and start at level 1',exact:true}).click();
  await page.getByRole('button', {name:'Start Campaign level 1',exact:true}).waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('little-game-hub:v1')).kaleidriftCampaign.credits === 0);
  await page.reload();
  const savedAfterReset = await page.evaluate(() => JSON.parse(localStorage.getItem('little-game-hub:v1')));
  assert.deepEqual(savedAfterReset.kaleidriftCampaign,{credits:0,highestUnlocked:1,unlockedAttacks:['pulse'],equippedAttack:'pulse',techRanks:{}});
  for(const field of ['best','progress2048','kaleidrift']) assert.deepEqual(savedAfterReset[field],savedBeforeReset[field],`${field} survives Campaign reset`);
  await page.getByRole('button', {name:'Continue Polygon Panic',exact:true}).click();
  return { immersive: true, dualTouch: true, pauseJourney: true, settingsPersist: true, additiveUpgrades:true, campaignResetPersists:true, modeBests:true };
};
