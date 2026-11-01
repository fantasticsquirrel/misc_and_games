const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function boardGamesSmoke(page, viewport, output, gameFits) {
  const button = name => page.getByRole('button', {name, exact:true});
  const square = (game,id) => page.getByTestId(`${game}-square-${id}`);
  const status = () => page.getByTestId('board-game-status').innerText();
  const move = async (game,from,to) => { await square(game,from).click(); await square(game,to).click(); };
  const labels = game => page.locator(`[data-testid^="${game}-square-"]`).evaluateAll(nodes => Object.fromEntries(nodes.map(n=>[n.dataset.testid,n.getAttribute('aria-label')])));
  const unrelated = raw => {const {sessions={},...data}=JSON.parse(raw);const {chess,checkers,...others}=sessions;return {...data,sessions:others};};
  const savedBefore = unrelated(await page.evaluate(()=>localStorage.getItem('little-game-hub:v1')));
  const results=[];

  for (const [game,title] of [['chess','Chess'],['checkers','Checkers']]) {
    await button(`Play ${title}`).click();
    await button('New game').click();await button('Play locally').click();await page.getByRole('radio',{name:'Two players',exact:true}).click();await button('Start new game').click();
    await page.getByTestId('board-game-dialog').waitFor({state:'hidden'});
    if(await page.locator(`[data-testid^="${game}-square-"]`).first().getAttribute('data-testid')!==`${game}-square-a8`)await button('Flip board').click();
    assert.match(await status(), game==='chess'?/White.*move/i:/Black.*move/i);
    const initial=await labels(game);
    assert.equal(Object.keys(initial).length,64);
    assert.equal(await button('Undo').count(),0,'turn undo is unavailable');
    await gameFits(page,`${game}-board`,viewport);
    for(const name of ['Flip board','New game','How to play']) {
      const b=await button(name).boundingBox();
      assert(b && b.height>=47.5 && b.width>=47.5,`${name} has a full-size target`);
    }
    // Native pressables also expose keyboard activation in the browser preview.
    const from=game==='chess'?'e2':'c3', to=game==='chess'?'e4':'d4';
    await square(game,from).focus(); await page.keyboard.press('Enter');
    await page.waitForFunction(({game,from})=>document.querySelector(`[data-testid="${game}-square-${from}"]`).getAttribute('aria-pressed')==='true',{game,from});
    assert(await page.getByTestId(`${game}-hint-${to}`).count()>0,'legal destination has a visible dot');
    // Actual coordinate-based touch path, not a direct event or engine injection.
    const box=await square(game,to).boundingBox();
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await cdp.detach();
    await page.waitForFunction(({game,from})=>/empty/i.test(document.querySelector(`[data-testid="${game}-square-${from}"]`).getAttribute('aria-label')),{game,from});
    assert.match(await status(),game==='chess'?/Black.*move/i:/Red.*move/i);
    const afterMove=await labels(game);
    assert.equal(await page.getByTestId(`${game}-last-move-${from}`).count(),1,'last origin is highlighted');
    assert.equal(await page.getByTestId(`${game}-last-move-${to}`).count(),1,'last destination is highlighted');
    await button('Flip board').click();
    assert.deepEqual(await labels(game),afterMove,'flip changes no board state');
    const order=await page.locator(`[data-testid^="${game}-square-"]`).evaluateAll(nodes=>nodes.map(n=>n.dataset.testid));
    assert.equal(order[0],`${game}-square-h1`);
    assert.equal(await button('Undo').count(),0,'accepted moves cannot be undone');
    await button('Flip board').click();
    await button('New game').click();
    await button('Cancel').click();
    assert.deepEqual(await labels(game),afterMove,'cancel reset preserves the game');
    await button('How to play').click();
    assert.match(await page.getByTestId('board-game-dialog').innerText(),/same device/i);
    assert.match(await page.getByTestId('board-game-dialog').innerText(),/library/i);
    if(game==='checkers') assert.match(await page.getByTestId('board-game-dialog').innerText(),/American/i);
    await button('Close').click();
    await button('New game').click(); await button('Play locally').click(); await button('Start new game').click();
    assert.deepEqual(await labels(game),initial);

    if(game==='chess') {
      for(const [a,b] of [['f2','f3'],['e7','e5'],['g2','g4'],['d8','h4']]) await move(game,a,b);
      assert.match(await status(),/checkmate.*Black.*wins/i);
      assert.match(await page.getByTestId('chess-winner-banner').innerText(),/Black wins/);
      const winBox=await page.getByTestId('chess-winner-banner').boundingBox(),boardBox=await page.getByTestId('chess-board').boundingBox();
      assert(winBox&&boardBox&&Math.abs(winBox.width-boardBox.width)<2,'winner banner spans the board');
      assert.equal(await square(game,'e1').isDisabled(),true);
      await gameFits(page,'chess-board',viewport);
      await page.screenshot({path:path.join(output,`chess-result-${viewport.name}.png`)});
      assert.equal(await button('Undo').count(),0,'terminal results cannot be undone');
      assert.equal(await square(game,'d8').isDisabled(),true);
    } else {
      for(const [a,b] of [['c3','d4'],['b6','a5'],['e3','f4'],['d6','c5']]) await move(game,a,b);
      assert.match(await status(),/capture/i);
      assert.equal(await page.getByTestId('checkers-forced-origin-d4').count(),1,'forced capturer visible before selection');
      assert.equal(await page.getByTestId('checkers-forced-destination-b6').count(),1,'forced landing visible before selection');
      await page.screenshot({path:path.join(output,`checkers-forced-jump-${viewport.name}.png`)});
      const beforeCapture=await labels(game);
      await move(game,'f4','e5');
      assert.deepEqual(await labels(game),beforeCapture,'cannot bypass a mandatory jump');
      await move(game,'d4','b6');
      assert.match(await square(game,'c5').getAttribute('aria-label'),/empty/i);
      assert.match(await square(game,'b6').getAttribute('aria-label'),/Black/i);
      assert.match(await status(),/Red.*move/i);
      await gameFits(page,'checkers-board',viewport);
      await page.screenshot({path:path.join(output,`checkers-capture-${viewport.name}.png`)});
      assert.equal(await button('Undo').count(),0,'captures cannot be undone');
      assert.notDeepEqual(await labels(game),beforeCapture,'accepted capture remains committed');
    }
    await button('New game').click(); await button('Play locally').click(); await button('Start new game').click();
    await gameFits(page,`${game}-board`,viewport);
    await page.screenshot({path:path.join(output,`${game}-${viewport.name}.png`)});
    await move(game,from,to);
    const savedBoard=await labels(game);
    await button('All games').click();
    const card=page.getByTestId(`game-card-${game}`);
    assert.doesNotMatch(await card.innerText(),/Best/,'local board games do not invent high scores');
    await button(`Continue ${title}`).click();
    assert.deepEqual(await labels(game),savedBoard,'All games preserves the complete board and last-move highlights');
    await button('All games').click();await page.reload();await button(`Continue ${title}`).click();
    assert.deepEqual(await labels(game),savedBoard,'cold reload restores the board and last-move highlights');
    await button('All games').click();
    results.push({game,viewport:viewport.name,passed:true,touch:true,keyboard:true,noUndo:true,flip:true,restart:true,saveResume:true,coldRestore:true,lastMove:true});
  }
  assert.deepEqual(unrelated(await page.evaluate(()=>localStorage.getItem('little-game-hub:v1'))),savedBefore,'board saves preserve all unrelated data');
  return results;
};
