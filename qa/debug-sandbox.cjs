const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname,'..');
const out = path.resolve(process.env.GAME_HUB_DEBUG_EVIDENCE || path.join(root,'evidence/debug'));
const url = process.env.GAME_HUB_URL || 'http://127.0.0.1:8138';
const layouts = [
  {name:'phone',width:320,height:640},
  {name:'tablet-landscape',width:1280,height:800},
  {name:'tablet-portrait',width:800,height:1280},
  {name:'short-landscape',width:640,height:272},
];
async function touch(cdp,points,type='touchMove') {await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});}
async function aimRight(page,cdp) {
  const r=await page.getByTestId('polygon-panic-aim-stick').boundingBox();
  await touch(cdp,[{id:2,x:r.x+r.width/2,y:r.y+r.height/2}],'touchStart');
  await touch(cdp,[{id:2,x:r.x+r.width*.85,y:r.y+r.height/2}]);
}
async function checkGeometry(page,viewport) {
  return page.evaluate(({width,height})=>{
    const box=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
    const get=id=>box(document.querySelector(`[data-testid="${id}"]`));
    const controls=[...document.querySelectorAll('[role="button"]')].filter(el=>['Pause Polygon Panic','Exit to debug menu'].includes(el.getAttribute('aria-label'))).map(el=>({label:el.getAttribute('aria-label'),...box(el)}));
    const board=get('polygon-panic-board'),hud=get('polygon-panic-debug-hud'),aim=get('polygon-panic-aim-stick'),move=get('polygon-panic-move-stick');
    const overlaps=(a,b)=>Math.min(a.right,b.right)>Math.max(a.x,b.x)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.y,b.y)+1;
    return{board,hud,aim,move,controls,inViewport:[board,hud,aim,move,...controls].every(b=>b.x>=-1&&b.y>=-1&&b.right<=width+1&&b.bottom<=height+1),targets:controls.every(c=>c.height>=48),buttonStickOverlap:controls.some(c=>overlaps(c,aim)||overlaps(c,move)),scroll:document.documentElement.scrollHeight>height+1};
  },viewport);
}
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const server=process.env.GAME_HUB_URL?null:spawn('python3',['-m','http.server','8138','--bind','127.0.0.1','--directory',path.join(root,'mobile/dist-web')],{stdio:'ignore'});
  let browser;const results=[];
  try {
    let ready=false;
    for(let n=0;n<50;n++){if(server&&server.exitCode!==null)throw Error('Preview exited');try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
    assert(ready,'Preview ready');
    browser=await chromium.launch({headless:true,args:['--no-sandbox']});
    for(const viewport of layouts) {
      const context=await browser.newContext({viewport,hasTouch:true});const page=await context.newPage();
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      await page.getByRole('button',{name:'Play Polygon Panic',exact:true}).click();
      const savedBefore=await page.evaluate(()=>localStorage.getItem('little-game-hub:v1'));
      await page.getByRole('button',{name:'Pause Polygon Panic',exact:true}).click();
      await page.getByRole('button',{name:'Debug mode',exact:true}).click();
      await page.getByLabel('Debug PIN',{exact:true}).fill('1234');
      await page.getByRole('button',{name:'Unlock debug menu',exact:true}).click();
      assert.equal(await page.getByLabel('Projectile slot limit',{exact:true}).count(),0);
      assert.equal(await page.getByRole('alert').count(),1);
      await page.getByLabel('Debug PIN',{exact:true}).fill('1337');
      await page.getByRole('button',{name:'Unlock debug menu',exact:true}).click();
      await page.getByLabel('Projectile slot limit',{exact:true}).fill('4097');
      await page.getByRole('button',{name:'Start debug game',exact:true}).click();
      assert.equal(await page.getByRole('alert').count(),1);
      await page.getByRole('button',{name:'Use 384 slots',exact:true}).click();
      await page.getByLabel('Projectile slot limit',{exact:true}).scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(out,`${viewport.name}-menu.png`)});
      await page.getByRole('button',{name:'Start debug game',exact:true}).click();
      await page.getByTestId('polygon-panic-debug-hud').waitFor();
      const cdp=await context.newCDPSession(page);await aimRight(page,cdp);
      await page.waitForFunction(()=>Number(document.querySelector('[data-testid="polygon-panic-debug-shots"]')?.textContent.split('/')[0])>96);
      await page.waitForFunction(()=>Number(document.querySelector('[data-testid="polygon-panic-debug-spawned"]')?.textContent)>=4);
      assert.equal(await page.getByTestId('score').count(),0);
      assert.equal(await page.getByTestId('polygon-panic-orbital-7').count(),1);
      const geometry=await checkGeometry(page,viewport);
      assert(geometry.inViewport,'All game controls/HUD in viewport');assert(geometry.targets,'48px targets');assert(!geometry.buttonStickOverlap,'Buttons do not overlap either stick');assert(!geometry.scroll,'Game does not scroll');
      const live=await page.getByTestId('polygon-panic-debug-hud').innerText();
      await page.screenshot({path:path.join(out,`${viewport.name}-game.png`)});
      await touch(cdp,[],'touchEnd');
      await page.getByRole('button',{name:'Pause Polygon Panic',exact:true}).click();
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      for(const name of ['Reduced effects','High contrast controls','Aim stick on left']) await page.getByRole('radio',{name,exact:true}).click();
      assert.equal(await page.evaluate(()=>localStorage.getItem('little-game-hub:v1')),savedBefore,'Debug settings must not write the real save');
      await page.getByRole('button',{name:'Done',exact:true}).click();
      await page.getByRole('button',{name:'Exit to debug menu',exact:true}).click();
      assert.equal(await page.getByLabel('Projectile slot limit',{exact:true}).inputValue(),'384');
      assert.equal(await page.getByLabel('Debug PIN',{exact:true}).count(),0);
      await page.getByRole('button',{name:'Use 96 slots',exact:true}).click();
      await page.getByRole('button',{name:'Start debug game',exact:true}).click();
      await aimRight(page,cdp);
      await page.waitForFunction(()=>Number(document.querySelector('[data-testid="polygon-panic-debug-spawned"]')?.textContent)>=2);
      const low=await page.getByTestId('polygon-panic-debug-shots').innerText();assert(Number(low.split('/')[0])<=96);assert(low.endsWith('/ 96'));
      await touch(cdp,[],'touchEnd');
      await page.getByRole('button',{name:'Exit to debug menu',exact:true}).click();
      await page.getByRole('button',{name:'Back to game',exact:true}).click();
      await page.getByRole('button',{name:'Start Campaign level 1',exact:true}).waitFor();
      const savedAfter=await page.evaluate(()=>localStorage.getItem('little-game-hub:v1'));
      assert.equal(savedAfter,savedBefore,'Debug play leaves the real save unchanged');
      await page.getByRole('button',{name:'Pause Polygon Panic',exact:true}).click();
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      for(const name of ['Full effects','Standard translucent controls','Move stick on left']) assert.equal(await page.getByRole('radio',{name,exact:true}).getAttribute('aria-checked'),'true');
      await page.getByRole('button',{name:'Done',exact:true}).click();
      await page.getByRole('button',{name:'Debug mode',exact:true}).click();
      await page.getByLabel('Debug PIN',{exact:true}).waitFor();
      assert.equal(await page.getByLabel('Projectile slot limit',{exact:true}).count(),0);
      assert.equal(errors.length,0);
      results.push({viewport,geometry,live,low,savedUnchanged:true,settingsIsolated:true,relocked:true,errors});
      fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));
      console.log(JSON.stringify({layout:viewport.name,live,low,pass:true}));
      await context.close();
    }
    assert.equal(results.length,layouts.length);
  } finally {if(browser)await browser.close();if(server)server.kill('SIGTERM');}
})().catch(error=>{console.error(error);process.exitCode=1;});
