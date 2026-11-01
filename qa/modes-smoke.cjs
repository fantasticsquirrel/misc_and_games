const assert=require('node:assert/strict');
const path=require('node:path');
async function choose(page,name,pace){
 await page.getByRole('button',{name:'Modes',exact:true}).click();
 await page.getByRole('radio',{name,exact:true}).click();
 if(pace)await page.getByRole('radio',{name:`${pace} pace`,exact:true}).click();
 await page.getByRole('button',{name:'Start new game',exact:true}).click();
 await page.getByTestId('game-modes').waitFor({state:'hidden'});
}
module.exports=async function modesSmoke(page,viewport,output,gameFits){
 if(await page.getByTestId('polygon-panic-screen').count()){
  if(!await page.getByRole('button',{name:'Exit to library',exact:true}).isVisible())await page.getByRole('button',{name:'Pause Polygon Panic',exact:true}).click();
  await page.getByRole('button',{name:'Exit to library',exact:true}).click();
  await page.getByRole('button',{name:'Exit to library',exact:true}).click();
 }
 await page.getByRole('button',{name:'Continue 2048',exact:true}).waitFor();
 await page.evaluate(()=>{const data=JSON.parse(localStorage.getItem('little-game-hub:v1'));Object.assign(data.best,{snake:11,'snake:classic:easy':11,'snake:classic:normal':12,'snake:classic:quick':13,'snake:power':21,'snake:survival':31,'snake:rival':7,breakout:17,'breakout:arcade':123});localStorage.setItem('little-game-hub:v1',JSON.stringify(data));});
 await page.reload();
 if(viewport.name!=='short-with-insets')await page.clock.install();
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+100));
 // Test-only deterministic RNG, not a production game-state backdoor.
 await page.evaluate(()=>{Math.random=()=>0;});
 const seen=[];
 // The preceding legacy 2048 fixtures intentionally retired other sessions.
 await page.getByRole('button',{name:'Play Snake',exact:true}).click();
 for(const [mode,best] of [['Classic',11],['Power Run',21],['Survival',31],['Rival',7]]){
  await choose(page,mode,'Easy');
  assert.equal(Number(await page.getByTestId('best').innerText()),best,`${mode} independent best`);
  assert.equal(Number(await page.getByTestId('score').innerText()),0);
  assert.equal(await page.getByTestId('snake-mode').innerText(),`${mode} · Easy`);
  if(mode==='Survival'||mode==='Rival')await page.getByRole('button',{name:'Move up',exact:true}).click();
  const before=await page.getByTestId('snake-body-0').boundingBox();
  const rivalBefore=mode==='Rival'?await page.getByTestId('snake-rival-0').boundingBox():null;
  await page.getByRole('button',{name:'Start',exact:true}).click();
  await page.clock.runFor(mode==='Survival'?2081:mode==='Rival'?521:261);
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  assert.notDeepEqual(await page.getByTestId('snake-body-0').boundingBox(),before,`${mode} actual movement`);
  if(mode==='Power Run')assert.equal(await page.getByTestId('snake-effect-slow').count(),1,'pickup activates real slow effect');
  if(mode==='Rival')assert.notDeepEqual(await page.getByTestId('snake-rival-0').boundingBox(),rivalBefore,'AI moves independently');
  if(mode==='Survival'){
   assert((await page.locator('[data-testid^="snake-warning-"]').count())>0,'obstacle has advance warning');
   await page.screenshot({path:path.join(output,`survival-warning-${viewport.name}.png`)});
   await page.getByRole('button',{name:'Move left',exact:true}).click();
   await page.getByRole('button',{name:'Resume',exact:true}).click();await page.clock.runFor(1041);
   await page.getByRole('button',{name:'Pause',exact:true}).click();
   assert((await page.locator('[data-testid^="snake-obstacle-"]').count())>0,'warned obstacle becomes solid');
  }
  const stable=await page.getByTestId('snake-board').getAttribute('aria-label');
  await page.clock.runFor(1000);assert.equal(await page.getByTestId('snake-board').getAttribute('aria-label'),stable,'paused timers and hazards freeze');
  await gameFits(page,'snake-board',viewport);
  await page.screenshot({path:path.join(output,`snake-mode-${mode.toLowerCase().replaceAll(' ','-')}-${viewport.name}.png`)});
  seen.push(`Snake:${mode}`);
 }
 await choose(page,'Classic','Normal');
 assert.equal(Number(await page.getByTestId('best').innerText()),12,'Classic Normal has its own best');
 assert.equal(await page.getByTestId('snake-mode').innerText(),'Classic · Normal');
 await choose(page,'Classic','Quick');
 assert.equal(Number(await page.getByTestId('best').innerText()),13,'Classic Quick has its own best');
 assert.equal(await page.getByTestId('snake-mode').innerText(),'Classic · Quick');
 await page.getByRole('button',{name:'Modes',exact:true}).click();
 await page.getByRole('radio',{name:'Classic',exact:true}).click();
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 assert.equal(await page.getByTestId('snake-mode').innerText(),'Classic · Quick','cancel preserves run');
 await page.getByRole('button',{name:'All games',exact:true}).click();
 await page.getByRole('button',{name:'Continue Breakout',exact:true}).click();
 for(const [mode,best] of [['Classic',17],['Arcade',123]]){
  await choose(page,mode);
  assert.equal(Number(await page.getByTestId('best').innerText()),best,`${mode} independent best`);
  assert.equal(await page.getByTestId('breakout-mode').innerText(),mode);
  assert.equal(await page.locator('[data-testid^="launch-guide-"]').count(),6);
  if(mode==='Arcade'){
   assert((await page.getByTestId('armored-brick').count())>0);
   assert((await page.getByTestId('blast-brick').count())>0);
   assert.equal(await page.locator('[data-testid^="special-brick-"]').count(),0,'Arcade intact bricks conceal powers');
   assert.equal(await page.getByTestId('breakout-combo').innerText(),'×1');
  }
  const ball=page.locator('[data-testid^="breakout-ball-"]').first(),before=await ball.boundingBox();
  await page.getByRole('button',{name:'Launch',exact:true}).click();await page.clock.runFor(600);
  await page.getByRole('button',{name:'Pause',exact:true}).click();assert.notDeepEqual(await ball.boundingBox(),before);
  assert.equal(await page.locator('[data-testid^="launch-guide-"]').count(),0);
  await gameFits(page,'breakout-board',viewport);
  await page.screenshot({path:path.join(output,`breakout-mode-${mode.toLowerCase()}-${viewport.name}.png`)});
  seen.push(`Breakout:${mode}`);
 }
 assert.equal(new Set(seen).size,6);
 await page.getByRole('button',{name:'All games',exact:true}).click();
 assert.match(await page.getByTestId('game-card-breakout').innerText(),/123/,'Breakout card uses the best across Classic and Arcade');
 return {modes:seen,warningActivation:true,rivalMovement:true,slowPickup:true,independentBests:true,difficultyBests:true};
};
