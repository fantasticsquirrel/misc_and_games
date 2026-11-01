const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const breakoutSmoke = require('./breakout-smoke.cjs');
const modesSmoke = require('./modes-smoke.cjs');
const polygonPanicSmoke = require('./kaleidrift-smoke.cjs');
const armorySmoke = require('./armory-smoke.cjs');
const boardGamesSmoke = require('./board-games-smoke.cjs');
const boardAiSmoke = require('./board-ai-smoke.cjs');
const sessionsSmoke = require('./sessions-smoke.cjs');
const captureGlobeSmoke = require('./capture-globe-smoke.cjs');

const output = path.resolve(process.env.GAME_HUB_EVIDENCE || 'evidence/tablet');
const url = process.env.GAME_HUB_URL || 'http://127.0.0.1:8127';
const sizes = [
  {name:'landscape',width:1280,height:800},
  {name:'portrait',width:800,height:1280},
  {name:'small-tablet',width:1024,height:768},
  {name:'phone',width:320,height:640},
  {name:'short-tablet',width:960,height:600},
  {name:'compact-portrait',width:600,height:960},
  {name:'phone-landscape',width:640,height:320},
  {name:'short-with-insets',width:640,height:272},
];
const seed = {version:1,best:{'2048':0,snake:0},progress2048:{board:[2,2,...Array(14).fill(0)],score:0,continued:false}};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Best-effort evidence must never replace the original smoke-test failure.
async function recordFailureEvidence({page, viewport, errors, requestFailures, error}) {
  const evidence = {viewport, failure: String(error?.stack || error), errors, requestFailures, diagnostics: []};
  const attempt = async (name, read) => {
    try { return await read(); }
    catch (diagnosticError) { evidence.diagnostics.push(`${name}: ${String(diagnosticError)}`); return null; }
  };
  if (page) {
    evidence.url = await attempt('url', () => page.url());
    evidence.body = await attempt('body', () => page.locator('body').innerText({timeout:5000}).then(text => text.slice(0,100000)));
    evidence.screenshot = await attempt('screenshot', async () => {
      const filename = `failure-${viewport?.name || 'startup'}.png`;
      await page.screenshot({path:path.join(output,filename),timeout:5000});
      return filename;
    });
  }
  await attempt('write failure.json', () => fs.writeFileSync(path.join(output,'failure.json'),JSON.stringify(evidence,null,2)));
  console.error(`Tablet smoke failed at ${viewport?.name || 'startup'} (${evidence.url || url}); ` +
    `${errors.length} browser errors, ${requestFailures.length} failed requests. Evidence: ${output}`);
  if (errors.length || requestFailures.length || evidence.diagnostics.length) {
    console.error(JSON.stringify({errors,requestFailures,diagnostics:evidence.diagnostics}));
  }
}

async function move2048(page, direction) {
  await page.getByRole('button',{name:`Move ${direction}`,exact:true}).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="board-2048"]').getAttribute('aria-busy') === 'false');
}
async function recordSlide(page) {
  await page.evaluate(() => {
    window.__slideFrames = [];
    window.__slideRecording = true;
    const until = performance.now() + 1500;
    function frame() {
      const tile = document.querySelector('[data-testid="moving-tile-1-to-0"]');
      if (tile) window.__slideFrames.push({t:performance.now(),x:tile.getBoundingClientRect().x,value:tile.textContent,staticValues:[...document.querySelectorAll('[data-testid^="tile-"]')].map(n=>n.textContent)});
      if (performance.now() < until && (tile || !window.__slideFrames.length)) requestAnimationFrame(frame);
      else window.__slideRecording = false;
    }
    requestAnimationFrame(frame);
  });
  await move2048(page,'left');
  await page.waitForFunction(()=>!window.__slideRecording);
  const frames = await page.evaluate(()=>window.__slideFrames);
  const positions = [...new Set(frames.map(f=>Math.round(f.x * 10) / 10))];
  assert(positions.length >= 3, `visible intermediate sliding positions, got ${JSON.stringify(frames)}`);
  assert(positions[0] > positions.at(-1), 'tile moves left instead of merely fading');
  assert(frames.every(f=>f.value === '2'), 'original values slide before merging');
  assert(frames.every(f=>f.staticValues.length===16 && f.staticValues.every(v=>v==='')),'stationary grid contains no duplicate number content during sliding');
  return frames;
}

async function touchUp(page, board) {
  const cdp = await page.context().newCDPSession(page);
  const x = board.x + board.width / 2;
  const start = board.y + board.height * 0.75;
  await cdp.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y:start}]});
  for (let i=1; i<=6; i++) await cdp.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x,y:start - board.height * 0.5 * i / 6}]});
  await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  await cdp.detach();
}

async function assertPad(page){
 // All rectangles belong to one layout snapshot, not different awaited frames.
 const arms=await page.evaluate(()=>{
  const result={};for(const d of ['up','left','right','down']){
   const node=document.querySelector(`[role="button"][aria-label="Move ${d}"]`);
   if(node){const {x,y,width,height}=node.getBoundingClientRect();result[d]={x,y,width,height};}
  }return result;
 });
 if(!arms.left)return;
 for(const b of Object.values(arms))assert(b.width>=47.5 && b.height>=47.5,'D-pad keeps48px targets');
 const center=b=>({x:b.x+b.width/2,y:b.y+b.height/2});const l=center(arms.left),r=center(arms.right);assert(Math.abs(l.y-r.y)<1 && r.x-l.x>arms.left.width*1.5,'opposite D-pad arms with center gap');
 if(arms.up){const u=center(arms.up),d=center(arms.down);assert(Math.abs(u.x-d.x)<1 && u.y<l.y && d.y>l.y && l.x<u.x && r.x>u.x,'four directions form a spatial cross');}
}

async function gameFits(page, boardId, viewport) {
  await assertPad(page);
  const board = await page.getByTestId(boardId).boundingBox();
  assert(board && board.width > 100 && Math.abs(board.width - board.height) < 1, 'visible square board');
  const nodes = [page.getByTestId(boardId), ...await page.getByRole('button').all(), ...await page.getByRole('radio').all()];
  for (const node of nodes) {
    if (!await node.isVisible()) continue;
    const b = await node.boundingBox();
    assert(b && b.x >= -1 && b.y >= -1 && b.x + b.width <= viewport.width + 1 && b.y + b.height <= viewport.height + 1, `${await node.getAttribute('aria-label') || boardId} fits viewport: ${JSON.stringify(b)}`);
  }
  const brand = await page.getByRole('heading', {name:'Little Game Hub',exact:true}).boundingBox();
  const back = await page.getByRole('button', {name:'All games',exact:true}).boundingBox();
  assert(back.x >= brand.x + brand.width - 1 && back.y < brand.y + brand.height && back.y + back.height > brand.y, 'All games is beside the brand');
  const scrollables = await page.evaluate(() => [...document.querySelectorAll('*')].filter(el => el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(el).overflowY)).map(el => el.getAttribute('data-testid') || el.tagName));
  assert.deepEqual(scrollables, [], 'no gameplay scrolling containers');
  const before = await page.evaluate(() => [window.scrollX,window.scrollY]);
  await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2);
  await page.mouse.wheel(0, 500);
  await pause(80);
  assert.deepEqual(await page.evaluate(() => [window.scrollX,window.scrollY]), before, 'wheel cannot scroll game');
  return board;
}

async function assertLibraryFits(page, viewport) {
  const scroll = page.getByTestId('library-scroll');
  const grid = page.getByTestId('library-grid');
  const metrics = await scroll.evaluate(node => ({clientWidth:node.clientWidth,scrollWidth:node.scrollWidth,scrollLeft:node.scrollLeft}));
  assert(metrics.scrollWidth <= metrics.clientWidth + 2, `library has no hidden horizontal card strip: ${JSON.stringify(metrics)}`);
  assert.equal(metrics.scrollLeft, 0, 'library begins at the only required horizontal position');
  const gridBox = await grid.boundingBox();
  assert(gridBox && gridBox.x >= -1 && gridBox.x + gridBox.width <= viewport.width + 1, `library grid stays horizontally visible: ${JSON.stringify(gridBox)}`);
  for (const card of await page.locator('[data-testid^="game-card-"]').all()) {
    const box = await card.boundingBox();
    assert(box && box.x >= -1 && box.x + box.width <= viewport.width + 1, `library game card stays horizontally visible: ${JSON.stringify(box)}`);
  }
}

(async () => {
  fs.mkdirSync(output,{recursive:true});
  let server, browser, activePage, activeViewport, failure;
  let activeErrors=[], activeRequestFailures=[];
  const results=[];
  try {
    if (!process.env.GAME_HUB_URL) {
      server=spawn('python3',['-m','http.server','8127','--bind','127.0.0.1','--directory',path.resolve('mobile/dist-web')],{stdio:'ignore'});
      let ready=false;
      for(let i=0;i<50;i++) {
        if(server.exitCode!==null) throw Error('Preview server exited before readiness');
        try { if((await fetch(url)).ok){ready=true;break;} } catch {}
        await pause(100);
      }
      assert(ready,'Preview server readiness failed');
    }
    browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}),args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    for (const viewport of sizes) {
      activeViewport=viewport; activePage=undefined; activeErrors=[]; activeRequestFailures=[];
      const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height}});
      const page=await context.newPage();
      activePage=page;
      const errors=activeErrors;
      page.on('requestfailed',request=>{
        if(activeRequestFailures.length<256) activeRequestFailures.push({url:request.url(),method:request.method(),failure:request.failure()?.errorText});
      });
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
      page.on('response',r=>{if(r.status()>=400) errors.push(`HTTP ${r.status()} ${r.url()}`);});
      await page.goto(url);
      await page.getByRole('button',{name:'Play 2048',exact:true}).waitFor();
      await page.evaluate(data=>localStorage.setItem('little-game-hub:v1',JSON.stringify(data)),seed);
      await page.reload();
      await page.getByRole('button',{name:'Continue 2048',exact:true}).waitFor();
      await assertLibraryFits(page, viewport);
      assert.doesNotMatch(await page.locator('body').innerText(),/pocket of play|let.s play|pick a classic|no ads|little numbers|longer little friend|progress stays/i);
      await page.screenshot({path:path.join(output,`hub-${viewport.name}.png`),fullPage:viewport.width<500});
      await page.getByRole('button',{name:'Continue 2048',exact:true}).click();
      const slideFrames=await recordSlide(page);
      assert.equal(await page.getByTestId('score').innerText(),'4');
      assert.equal(await page.getByTestId('tile-0').innerText(),'4');
      for(let i=0;i<20;i++) await move2048(page,['up','left','down','right'][i%4]);
      const score=Number(await page.getByTestId('score').innerText());
      assert(score>=4);
      await page.getByRole('button',{name:'New game',exact:true}).click();
      await page.getByRole('button',{name:'Keep playing',exact:true}).click();
      await page.getByTestId('restart-dialog').waitFor({state:'hidden'});
      assert.equal(Number(await page.getByTestId('score').innerText()),score);
      const board=page.getByTestId('board-2048');
      const box=await gameFits(page,'board-2048',viewport);
      assert(box && box.x>=0 && box.x+box.width<=viewport.width+1,'2048 fits width');
      assert(Math.abs(box.width-box.height)<1,'2048 square board');
      if(viewport.width>=900) assert(box.y>=0 && box.y+box.height<=viewport.height+1,'landscape 2048 board fits height');
      await page.screenshot({path:path.join(output,`2048-${viewport.name}.png`)});
      await page.waitForFunction(expected=>JSON.parse(localStorage.getItem('little-game-hub:v1')).progress2048.score===expected,score);
      await page.reload();
      await page.getByRole('button',{name:'Continue 2048',exact:true}).click();
      assert.equal(Number(await page.getByTestId('score').innerText()),score,'2048 survives reload');
      // Leave and flush before seeding; pagehide must not overwrite the fixture.
      await page.getByRole('button',{name:'All games',exact:true}).click();
      await page.getByRole('button',{name:'Continue 2048',exact:true}).waitFor();
      // Actual pointer gesture through the production PanResponder, not a direct engine call.
      await page.evaluate(data=>localStorage.setItem('little-game-hub:v1',JSON.stringify(data)),seed);
      await page.reload();
      await page.getByRole('button',{name:'Continue 2048',exact:true}).click();
      const dragBox=await board.boundingBox();
      await page.mouse.move(dragBox.x+dragBox.width*0.2,dragBox.y+dragBox.height*0.5);
      await page.mouse.down();
      await page.mouse.move(dragBox.x+dragBox.width*0.8,dragBox.y+dragBox.height*0.5,{steps:8});
      await page.mouse.up();
      await page.waitForFunction(()=>document.querySelector('[data-testid="score"]').textContent==='4');
      // Simulated large browser text in a short viewport, not Android font-scale proof.
      if (viewport.name === 'phone') {
        await page.setViewportSize({width:320,height:320});
        await page.getByRole('button',{name:'New game',exact:true}).click();
        await page.getByTestId('restart-dialog').waitFor();
        await page.getByTestId('restart-dialog').evaluate(dialog => {
          dialog.querySelectorAll('div').forEach(node => {
            if(node.childElementCount===0 && node.textContent.trim()) {
              node.style.fontSize = '32px'; node.style.lineHeight = '44px';
            }
          });
        });
        for (const name of ['Keep playing','Start new game']) {
          const action=page.getByRole('button',{name,exact:true});
          await action.scrollIntoViewIfNeeded();
          const bounds=await action.boundingBox();
          assert(bounds && bounds.y>=0 && bounds.y+bounds.height<=320,'large-text modal action fits after scroll');
        }
        await page.screenshot({path:path.join(output,'restart-large-text.png')});
        await page.getByRole('button',{name:'Start new game',exact:true}).click();
        await page.getByTestId('restart-dialog').waitFor({state:'hidden'});
        assert.equal(await page.getByTestId('score').innerText(),'0','large-text restart works');
        await page.setViewportSize({width:viewport.width,height:viewport.height});
      }
      await page.getByRole('button',{name:'All games',exact:true}).click();
      await page.getByRole('button',{name:'Play Snake',exact:true}).click();
      const snake=page.getByTestId('snake-board');
      const snakeBox=await gameFits(page,'snake-board',viewport);
      assert.equal(await page.getByTestId('snake-cell').count(),18 * 18,'Snake grid expanded on both axes');
      assert(snakeBox && snakeBox.x>=0 && snakeBox.x+snakeBox.width<=viewport.width+1,'Snake fits width');
      if(viewport.width>=900) assert(snakeBox.y>=0 && snakeBox.y+snakeBox.height<=viewport.height+1,'landscape Snake board fits height');
      await page.screenshot({path:path.join(output,`snake-${viewport.name}.png`)});
      const before=await snake.getAttribute('aria-label');
      await touchUp(page,snakeBox);
      assert.deepEqual(await page.evaluate(()=>[window.scrollX,window.scrollY]),[0,0],'vertical touch swipe cannot scroll');
      await page.getByRole('button',{name:'Start',exact:true}).click();
      await page.waitForFunction(old=>document.querySelector('[data-testid="snake-board"]').getAttribute('aria-label')!==old,before);
      await page.getByRole('button',{name:'Pause',exact:true}).click();
      const paused=await snake.getAttribute('aria-label');
      assert.match(paused,/Head column 10, row [1-9]\./,'vertical touch swipe turns Snake upward');
      await pause(550);
      assert.equal(await snake.getAttribute('aria-label'),paused,'Snake pause is stable');
      await page.getByRole('button',{name:'Modes',exact:true}).click();
      await page.getByRole('radio',{name:'Quick pace',exact:true}).click();
      assert.equal(await page.getByRole('radio',{name:'Quick pace',exact:true}).getAttribute('aria-checked'),'true');
      await page.getByRole('button',{name:'Start new game',exact:true}).click();
      await page.getByRole('button',{name:'Start',exact:true}).click();
      await page.getByRole('button',{name:'Play again',exact:true}).waitFor({timeout:5000});
      await gameFits(page,'snake-board',viewport);
      await page.getByRole('button',{name:'Play again',exact:true}).click();
      await page.getByRole('button',{name:'Pause',exact:true}).click();
      await page.getByRole('button',{name:'All games',exact:true}).click();
      await page.getByRole('button',{name:'Continue 2048',exact:true}).waitFor();
      for (const cells of [[2048,2,...Array(14).fill(0)], [2,4,2,4,4,2,4,2,2,4,2,4,4,2,4,2]]) {
        await page.evaluate(data=>localStorage.setItem('little-game-hub:v1',JSON.stringify(data)),{...seed,progress2048:{...seed.progress2048,board:cells}});
        await page.reload();
        await page.getByRole('button',{name:'Continue 2048',exact:true}).click();
        await gameFits(page,'board-2048',viewport);
        await page.getByRole('button',{name:'All games',exact:true}).click();
      }
      const breakout=await breakoutSmoke(page,viewport,output,gameFits);
      const polygonPanic = ['landscape', 'small-tablet', 'phone', 'phone-landscape', 'short-with-insets'].includes(viewport.name)
        ? await polygonPanicSmoke(page, viewport, output)
        : null;
      const modes=await modesSmoke(page,viewport,output,gameFits);
      const armory=await armorySmoke(page,viewport,output);
      const boardGames=await boardGamesSmoke(page,viewport,output,gameFits);
      const boardAi=await boardAiSmoke(page,viewport,output,gameFits);
      const captureGlobe=await captureGlobeSmoke(page,viewport,output);
      const sessions=await sessionsSmoke(page,viewport,output);
      assert.deepEqual(errors,[],'no browser errors');
      results.push({viewport,passed:true,slideFrames,score2048:score,board:box,snakeBoard:snakeBox,breakout,modes,polygonPanic,armory,boardGames,boardAi,captureGlobe,sessions,errors});
      fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2));
      await context.close();
      activePage=undefined;
    }
    assert.equal(results.length,sizes.length);
    console.log(JSON.stringify({passed:results.length,results,evidence:output},null,2));
  } catch (error) {
    failure=error;
    try { await recordFailureEvidence({page:activePage,viewport:activeViewport,errors:activeErrors,requestFailures:activeRequestFailures,error}); }
    catch (diagnosticError) { console.error('Unable to collect failure evidence:',diagnosticError); }
    throw error;
  } finally {
    if(browser) {
      try { await browser.close(); }
      catch (closeError) { if(failure) console.error('Browser cleanup after failure:',closeError); else throw closeError; }
    }
    if(server) server.kill('SIGTERM');
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
