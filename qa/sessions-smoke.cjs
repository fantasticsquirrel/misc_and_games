const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {clickCaptureControl,dismissCaptureTurnNotice}=require('./capture-control-helpers.cjs');
const KEY='little-game-hub:v1';
const territorySelector='[role="button"][data-testid^="territory-"]';
const variants=[['2048','2048','default'],...['Classic','Power Run','Survival','Rival'].map(mode=>['snake','Snake',mode]),...['Classic','Arcade'].map(mode=>['breakout','Breakout',mode]),['kaleidrift','Polygon Panic','Arcade'],['kaleidrift','Polygon Panic','Campaign'],['chess','Chess','Two players'],['checkers','Checkers','Two players'],['capture-globe','Capture the Globe','Same device'],['battleship','Battleship','Quick Fleet']];

// Real-clock isolated contexts: earlier mode QA installs a fake context clock.
module.exports=async function sessionsSmoke(parent,viewport,output){
 const seed=await parent.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
 const results=[];
 for(const [id,title,mode] of variants){
  const context=await parent.context().browser().newContext({viewport:{width:viewport.width,height:viewport.height}});
  const errors=[];
  context.on('page',p=>{p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});});
  try{
   const initial=structuredClone(seed);initial.version=5;initial.sessions={...initial.sessions};delete initial.sessions[id];
   if(id==='2048')initial.progress2048={board:[2,2,...Array(14).fill(0)],score:0,continued:false};
   await context.addInitScript(({key,data,origin})=>{if(location.origin!==origin)return;if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(data));},{key:KEY,data:initial,origin:new URL(parent.url()).origin});
   let page=await context.newPage();await page.goto(parent.url());
   const button=name=>page.getByRole('button',{name,exact:true});
   let resume=id==='2048'; // The 2048 fixture seeds a valid legacy save; other sessions were removed.
   const open=async()=>{await button(`${resume?'Continue':'Play'} ${title}`).click();};
   const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
   const session=async()=>(await read()).sessions[id];
   const ui=async()=>{
    if(id==='chess'||id==='checkers')return page.locator(`[data-testid^="${id}-square-"]`).evaluateAll(nodes=>nodes.map(n=>[n.dataset.testid,n.getAttribute('aria-label')]));
    if(id==='capture-globe')return page.locator(territorySelector).evaluateAll(nodes=>nodes.map(n=>[n.dataset.testid,n.getAttribute('aria-label')]));
    if(id==='battleship')return page.getByTestId('battleship-privacy-cover').innerText();
    if(id==='2048')return page.locator('[data-testid^="tile-"]').evaluateAll(nodes=>nodes.map(n=>[n.dataset.testid,n.getAttribute('aria-label')]));
    return page.getByTestId(id==='kaleidrift'?'polygon-panic-glassfield':`${id}-board`).getAttribute('aria-label');
   };
   const exit=async()=>{
    if(id==='kaleidrift'){
     if(!await button('Exit to library').isVisible())await button('Pause Polygon Panic').click();
     await button('Exit to library').click();await button('Exit to library').click();
    }else if(id==='capture-globe')await clickCaptureControl(page,'All games');
    else await button('All games').click();
    resume=true;
    await button(`Continue ${title}`).waitFor();
   };
   await open();
   if(id==='snake'||id==='breakout'){
    await button('Modes').click();await page.getByRole('radio',{name:mode,exact:true}).click();
    if(id==='snake')await page.getByRole('radio',{name:'Normal pace',exact:true}).click();
    await button('Start new game').click();await page.getByTestId('game-modes').waitFor({state:'hidden'});
    await button(id==='snake'?'Start':'Launch').click();await page.waitForTimeout(360);await button('Pause').click();
   }else if(id==='kaleidrift'){
    if(mode==='Arcade')await button('Start Arcade').click();
    else await page.getByRole('button',{name:/^Start Campaign level /}).click();
    await page.waitForTimeout(360);await button('Pause Polygon Panic').click();
   }else if(id==='2048'){
    await button('Move left').click();await page.waitForFunction(()=>document.querySelector('[data-testid="tile-0"]')?.getAttribute('aria-label')?.endsWith(': 4'));
   }else if(id==='capture-globe'){
    // Empty-hand trade advances automatically. A sole legal Deploy opens the
    // amount picker; selection must not mutate the durable game until Confirm.
    await page.waitForFunction(({key,id})=>JSON.parse(localStorage.getItem(key))?.sessions?.[id]?.state?.state?.phase==='deploy',{key:KEY,id});
    await dismissCaptureTurnNotice(page);
    const beforeSelection=await session(),owned=page.locator(`${territorySelector}[aria-label*="player 1"]`).first();
    await owned.press('Enter');await page.getByRole('heading',{name:'Deploy troops',exact:true}).waitFor();
    const confirm=page.getByRole('button',{name:/^Confirm \d+ troops$/});
    assert(await confirm.isEnabled(),'Capture selection opens a confirmable deployment');
    assert.deepEqual(await session(),beforeSelection,'Capture territory selection is UI-only');
    await confirm.click();await page.waitForFunction(({key,id})=>JSON.parse(localStorage.getItem(key))?.sessions?.[id]?.state?.state?.reinforcements===0,{key:KEY,id});
   }else if(id==='battleship'){
    await button('New game').click();await button('Play locally').click();
    await page.getByRole('radio',{name:'Quick Fleet · 7×7 · three ships',exact:true}).click();
    await button('Start new match').click();await button('Randomize fleet').click();
    await page.waitForFunction(({key,id})=>JSON.parse(localStorage.getItem(key))?.sessions?.[id]?.state?.drafts?.[0]?.length===3,{key:KEY,id});
    await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));});
    await page.getByTestId('battleship-privacy-cover').waitFor();
    await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
   }else{
    const [from,to]=id==='chess'?['d2','d3']:['c3','d4'];
    await page.getByTestId(`${id}-square-${from}`).click();await page.getByTestId(`${id}-square-${to}`).click();await button('Flip board').click();
   }
   await page.waitForFunction(({key,id})=>Boolean(JSON.parse(localStorage.getItem(key))?.sessions?.[id]),{key:KEY,id});
   await page.waitForTimeout(550);
   const saved=await session(),rendered=await ui(),baseline=await read();
   assert(saved?.version===1,`${id} owns a versioned slot`);
   async function verify(boundary){
    assert.deepEqual(await session(),saved,`${id}/${mode}: exact snapshot after ${boundary}`);
    assert.deepEqual(await ui(),rendered,`${id}/${mode}: rendered state after ${boundary}`);
    if(['snake','breakout','kaleidrift'].includes(id))assert(await button('Resume').isVisible(),`${id} requires explicit Resume`);
    await page.waitForTimeout(600);
    assert.deepEqual(await session(),saved,`${id}/${mode}: no automatic simulation after ${boundary}`);
    assert.deepEqual(await read(),baseline,`${id}/${mode}: unrelated saved data preserved`);
    results.push({game:id,mode,viewport:viewport.name,boundary,passed:true});
    fs.writeFileSync(path.join(output,`sessions-${viewport.name}.json`),JSON.stringify(results,null,2));
   }
   await exit();await open();await verify('All games');
   await page.reload();await open();await verify('mounted reload');
   await page.close();page=await context.newPage();await page.goto(parent.url());await open();await verify('page close/new page');
   await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));});
   await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
   await verify('browser visibility');
   if(['landscape','phone','short-with-insets'].includes(viewport.name))await page.screenshot({path:path.join(output,`resume-${id}-${mode.replaceAll(' ','-')}-${viewport.name}.png`)});
   assert.deepEqual(errors,[],`${id}/${mode}: no browser errors`);
  }finally{await context.close();}
 }
 assert.equal(results.length,variants.length*4);
 assert.equal(new Set(results.map(r=>r.game)).size,8);
 return results;
};
