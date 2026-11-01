const assert = require('node:assert/strict');
const path = require('node:path');

async function touchDrag(page, box, from, to) {
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + box.height * 0.75;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x + box.width * from,y}]});
  for(let i=1;i<=6;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x + box.width * (from + (to-from)*i/6),y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.detach();
}

module.exports = async function breakoutSmoke(page, viewport, output, gameFits) {
  await page.getByRole('button',{name:'Play Breakout',exact:true}).click({timeout:5000});
  const board = page.getByTestId('breakout-board');
  const paddle = page.getByTestId('breakout-paddle');
  const ball = page.locator('[data-testid^="breakout-ball-"]').first();
  const box = await gameFits(page,'breakout-board',viewport);
  assert((await page.locator('[data-testid^="breakout-brick-"]').count()) >= 5,'real brick field');
  assert.equal(await page.locator('[data-testid^="special-brick-"]').count(),0,'intact bricks conceal power identity');
  assert((await page.locator('[data-testid^="breakout-brick-"]').allTextContents()).every(t=>t===''),'Classic intact bricks have no power glyphs');
  const original = await paddle.boundingBox();
  await page.getByRole('button',{name:'Move left',exact:true}).click();
  assert((await paddle.boundingBox()).x < original.x,'left button moves paddle');
  await page.getByRole('button',{name:'Move right',exact:true}).click();
  assert((await paddle.boundingBox()).x > original.x - 1,'right button moves paddle');
  await touchDrag(page,box,0.3,0.8);
  const right = await paddle.boundingBox();
  await touchDrag(page,box,0.8,0.2);
  const left = await paddle.boundingBox();
  assert(left.x < right.x - box.width * 0.25,'native PanResponder responds to horizontal touch drag');
  assert.deepEqual(await page.evaluate(()=>[window.scrollX,window.scrollY]),[0,0],'touch does not scroll gameplay');
  // Mouse drag through the same production responder; children must not change its coordinate origin.
  await page.mouse.move(box.x + box.width * 0.2,box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5,box.y + box.height * 0.8,{steps:8});
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>window.getSelection()?.toString() ?? ''),'','paddle drag does not select brick text');
  const start = await ball.boundingBox();
  await page.getByRole('button',{name:'Launch',exact:true}).click();
  await page.waitForFunction(old => {
    const b=document.querySelector('[data-testid^="breakout-ball-"]')?.getBoundingClientRect();
    return b && Math.abs(b.y-old)>3;
  },start.y);
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  const paused = await ball.boundingBox();
  await page.waitForTimeout(180);
  assert.deepEqual(await ball.boundingBox(),paused,'pause freezes real ball position');
  await gameFits(page,'breakout-board',viewport);
  await page.screenshot({path:path.join(output,`breakout-${viewport.name}.png`)});
  await page.getByRole('button',{name:'Power-ups',exact:true}).click();
  for(const name of ['Wide paddle','Multiball','Slow ball','Fireball','Safety shield']) assert.equal(await page.getByText(name,{exact:true}).count(),1);
  const close=page.getByRole('button',{name:'Close',exact:true});
  await close.scrollIntoViewIfNeeded();
  const closeBox=await close.boundingBox();
  assert(closeBox.y>=0 && closeBox.y+closeBox.height<=viewport.height+1,'legend Close reachable');
  if(viewport.name==='landscape') await page.screenshot({path:path.join(output,'breakout-power-ups.png')});
  await close.click();
  await page.getByTestId('power-legend').waitFor({state:'hidden'});
  assert.deepEqual(await ball.boundingBox(),paused,'legend closes without auto-resuming');
  await page.getByRole('button',{name:'Resume',exact:true}).click();
  await page.waitForFunction(()=>Number(document.querySelector('[data-testid="score"]')?.textContent)>0,{},{timeout:10000});
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  const score=Number(await page.getByTestId('score').innerText());
  await page.waitForFunction(expected=>JSON.parse(localStorage.getItem('little-game-hub:v1')).best.breakout===expected,score);
  await page.getByRole('button',{name:'All games',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'Continue Breakout',exact:true}).click();
  assert.equal(Number(await page.getByTestId('best').innerText()),score,'best survives reload');
  assert.equal(Number(await page.getByTestId('score').innerText()),score,'current run survives reload');
  await page.getByRole('button',{name:'Resume',exact:true}).waitFor();
  if(viewport.name==='short-with-insets') {
    // Start a confirmed new run for the separate life-loss journey.
    await page.getByRole('button',{name:'Modes',exact:true}).click();
    await page.getByRole('radio',{name:'Classic',exact:true}).click();
    await page.getByRole('button',{name:'Start new game',exact:true}).click();
    await page.getByTestId('game-modes').waitFor({state:'hidden'});
    await page.clock.install();
    for(let life=0;life<3;life++) {
      for(let i=0;i<15;i++) await page.getByRole('button',{name:'Move left',exact:true}).click();
      await page.getByRole('button',{name:'Launch',exact:true}).click();
      await page.clock.runFor(15000);
    }
    await page.getByRole('button',{name:'Play again',exact:true}).waitFor();
    await gameFits(page,'breakout-board',viewport);
    await page.screenshot({path:path.join(output,'breakout-game-over-short.png')});
    await page.getByRole('button',{name:'Play again',exact:true}).click();
    await page.getByRole('button',{name:'Launch',exact:true}).waitFor();
  }
  await page.getByRole('button',{name:'All games',exact:true}).click();
  return {board:box,touchPaddle:{left:left.x,right:right.x},ballMotion:{start:start.y,paused:paused.y},score,persistence:true};
};
