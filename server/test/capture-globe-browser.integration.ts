import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { once } from 'node:events';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Locator, type Page } from 'playwright';
import { createProductionRegistry, LobbyService, LoopbackTlsTransport, MatchCoordinator } from '../src/index.js';
import { createServices, resetDatabase, tlsMaterial } from './helpers.js';
import { cleanupResources, closeHttp, combineTestAndCleanupErrors, type CleanupStage } from './resource-cleanup.js';

type Fixture = {
  canonicalEnvelope(): unknown;
  offlineSave(): unknown;
  offlineAiSave(): unknown;
  privateCards: { seat1: string[]; seat2: string[] };
  actions: { deploy:string;fortifyFrom:string;fortifyTo:string;attackFrom:string;attackTo:string };
};

const root=resolve(process.cwd(),'..'),webRoot=join(root,'mobile','dist-web');
const evidence=process.env.LGH_CAPTURE_EVIDENCE_DIR??join(tmpdir(),'capture-globe-evidence');
const require=createRequire(import.meta.url),fixture=require(join(root,'qa','fixtures','capture-globe-lifecycle.cjs')) as Fixture;
const {clickCaptureControl,captureControl,closeCaptureReadingControls}=require(join(root,'qa','capture-control-helpers.cjs')) as {clickCaptureControl:(page:Page,name:string|RegExp)=>Promise<void>;captureControl:(page:Page,name:string|RegExp)=>Promise<Locator>;closeCaptureReadingControls:(page:Page)=>Promise<void>};
const territorySelector='[role="button"][data-testid^="territory-"]';
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const browserLogs=new WeakMap<Page,string[]>();
const diagnosticSecrets=/(?:\b(?:dev|pair|sess)_[A-Za-z0-9_-]{43}\b|sha256\/[A-Za-z0-9+/]{43}=|\b[A-HJ-NP-Z2-9]{10}\b)/g;
const redactDiagnostic=(value:string)=>value.replace(diagnosticSecrets,'<REDACTED>');

const delay=(ms:number)=>new Promise(resolveDelay=>setTimeout(resolveDelay,ms));
const button=(page:Page,name:string|RegExp)=>page.getByRole('button',{name,exact:typeof name==='string'});
async function click(page:Page,name:string|RegExp){await clickCaptureControl(page,name);}
async function serveExport():Promise<{server:HttpServer;origin:string}>{
  assert(existsSync(join(webRoot,'index.html')),'mobile/dist-web must be exported before the lifecycle test');
  const server=createHttpServer((request,response)=>{const pathname=decodeURIComponent(new URL(request.url??'/', 'http://127.0.0.1').pathname),relative=pathname==='/'?'index.html':pathname.replace(/^\/+/,''),file=normalize(resolve(webRoot,relative));
    if(!file.startsWith(`${webRoot}${sep}`)||!existsSync(file)||!statSync(file).isFile()){response.writeHead(404);response.end('not found');return;}
    response.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});createReadStream(file).pipe(response);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert(address&&typeof address==='object');return{server,origin:`http://127.0.0.1:${address.port}`};
}
async function openApp(page:Page,origin:string){await page.goto(origin);await button(page,'Play Capture the Globe').waitFor();}
async function openOffline(page:Page,entry:'fresh'|'saved'='fresh'){
  await click(page,entry==='fresh'?'Play Capture the Globe':'Continue Capture the Globe');
  await page.getByTestId('capture-map').waitFor();
  assert.equal(await page.locator(territorySelector).count(),entry==='fresh'?42:48);
}
async function territoryHit(page:Page,id:string){
  // Map badges can overlap. Hit resolution uses the nearest badge, not the topmost pressable.
  return page.getByTestId(`capture-marker-${id}`).evaluate(node=>{
    const box=node.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
    const hit=document.elementFromPoint(x,y);
    return hit?.closest('[data-testid^="territory-"], [data-testid="capture-map-hit-surface"]')?{x,y}:null;
  });
}
async function realPan(page:Page,x:number,y:number,dx:number,dy:number){await closeCaptureReadingControls(page);const before=await matrix(page);await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();await delay(20);
  const mouseResult=await matrix(page);if(Math.hypot(mouseResult.e-before.e,mouseResult.f-before.f)>=1)return;
  const cdp=await page.context().newCDPSession(page);try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:91,x,y}]});for(let step=1;step<=8;step+=1)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:91,x:x+dx*step/8,y:y+dy*step/8}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}finally{await cdp.detach();}await delay(20);
}
async function captureTargetFailure(page:Page,id:string,mapTestId:string){const boxes=await page.evaluate(({targetId,viewportId})=>{const target=document.querySelector(`[data-testid="territory-${targetId}"]`),viewport=document.querySelector(`[data-testid="${viewportId}"]`),canvas=document.querySelector('[data-testid="capture-map-canvas"]');
    const rectangle=(node:Element|null)=>{if(!node)return null;const box=node.getBoundingClientRect();return{x:box.x,y:box.y,width:box.width,height:box.height,right:box.right,bottom:box.bottom};},fractions=[.5,.25,.75,.125,.875],probes:unknown[]=[];
    if(target){const box=target.getBoundingClientRect();for(const yFraction of fractions)for(const xFraction of fractions){const x=box.x+box.width*xFraction,y=box.y+box.height*yFraction,top=document.elementFromPoint(x,y);probes.push({x,y,testId:top?.getAttribute('data-testid'),label:top?.getAttribute('aria-label'),tag:top?.tagName});}}
    for(const [label,node,color] of [['target',target,'#ff3158'],['map',viewport,'#00e5ff'],['canvas',canvas,'#ffe14f']] as const){if(!node)continue;const box=node.getBoundingClientRect(),overlay=document.createElement('div');overlay.setAttribute('data-capture-debug-box',label);overlay.textContent=label;Object.assign(overlay.style,{position:'fixed',left:`${box.x}px`,top:`${box.y}px`,width:`${box.width}px`,height:`${box.height}px`,boxSizing:'border-box',border:`3px solid ${color}`,color,background:'transparent',font:'bold 12px monospace',zIndex:'2147483647',pointerEvents:'none'});document.body.appendChild(overlay);}
    return{target:rectangle(target),map:rectangle(viewport),canvas:rectangle(canvas),transform:canvas?getComputedStyle(canvas).transform:null,viewport:{width:innerWidth,height:innerHeight,scrollX,scrollY,devicePixelRatio},probes};
  },{targetId:id,viewportId:mapTestId});
  process.stderr.write(`Capture target failure ${id}: ${JSON.stringify(boxes)}\n`);try{await page.screenshot({path:join(evidence,'debug-target.png')});}finally{await page.evaluate(()=>document.querySelectorAll('[data-capture-debug-box]').forEach(node=>node.remove()));}
}
async function clickTerritory(page:Page,id:string){await closeCaptureReadingControls(page);let hit=await territoryHit(page,id),mapTestId:string|null=null;
  if(!hit){const target=page.getByTestId(`territory-${id}`);mapTestId=await target.evaluate(node=>{let parent=node.parentElement;while(parent){const testId=parent.getAttribute('data-testid');if(testId==='capture-map'||testId==='remote-capture-map')return testId;parent=parent.parentElement;}return null;});
    assert(mapTestId,`${id} must belong to a rendered Capture map`);const viewport=page.getByTestId(mapTestId);
    for(let pass=0;pass<8&&!hit;pass+=1){const canZoom=(await matrix(page)).a<3.15;if(canZoom){await click(page,'Zoom in');await closeCaptureReadingControls(page);hit=await territoryHit(page,id);if(hit)break;}
      const mapBox=await viewport.boundingBox(),targetBox=await target.boundingBox();assert(mapBox&&targetBox,`${id} and its map must have rendered bounds`);
      const targetX=targetBox.x+targetBox.width/2,targetY=targetBox.y+targetBox.height/2,centerX=mapBox.x+mapBox.width/2,centerY=mapBox.y+mapBox.height/2;
      const dx=Math.max(-mapBox.width*.3,Math.min(mapBox.width*.3,centerX-targetX)),dy=Math.max(-mapBox.height*.3,Math.min(mapBox.height*.3,centerY-targetY));if(Math.max(Math.abs(dx),Math.abs(dy))<=8){if(!canZoom)break;continue;}
      await realPan(page,centerX,centerY,dx,dy);const moved=await target.boundingBox();assert(moved,`${id} must remain rendered while panning`);hit=await territoryHit(page,id);if(!hit&&Math.hypot(moved.x-targetBox.x,moved.y-targetBox.y)<1&&!canZoom)break;
    }
    hit??=await territoryHit(page,id);
  }
  if(!hit&&mapTestId)await captureTargetFailure(page,id,mapTestId);
  assert(hit,`${id} must be exposed by real map zoom and pan`);await page.mouse.click(hit.x,hit.y);
}
const { normalizeCaptureCamera } = require(join(root,'qa','capture-map-camera.cjs')) as {normalizeCaptureCamera:(input:Record<string,number>)=>{a:number;e:number;f:number}};
async function matrix(page:Page){
  const projection=await page.getByTestId('capture-map-camera').evaluate(node=>{
    const group=node as SVGGElement,m=group.transform.baseVal.consolidate()?.matrix,bounds=group.ownerSVGElement?.viewBox.baseVal,frame=document.querySelector('[data-testid="capture-map-geography"]');
    if(!m||!bounds||!frame)throw Error('Missing SVG camera or geography');
    const style=getComputedStyle(frame);
    return {a:m.a,d:m.d,e:m.e,f:m.f,viewportWidth:bounds.width,viewportHeight:bounds.height,projectedWidth:parseFloat(style.width),projectedHeight:parseFloat(style.height)};
  });
  return normalizeCaptureCamera(projection);
}
async function gestures(page:Page,mapTestId:string){await closeCaptureReadingControls(page);const cdp=await page.context().newCDPSession(page);try{const box=await page.getByTestId(mapTestId).boundingBox();assert(box);const x=box.x+box.width*.5,y=box.y+box.height*.5,span=Math.min(45,box.width*.15);
    const touch=(type:'touchStart'|'touchMove'|'touchEnd',touchPoints:Array<{id:number;x:number;y:number}>)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    await touch('touchStart',[{id:1,x:x-span,y},{id:2,x:x+span,y}]);for(let step=1;step<=4;step+=1)await touch('touchMove',[{id:1,x:x-span-step*9,y},{id:2,x:x+span+step*9,y}]);await touch('touchEnd',[]);await delay(40);
    const zoomed=await matrix(page);assert(zoomed.a>1&&zoomed.a<=3.2,'pinch changes bounded rendered scale');
    await touch('touchStart',[{id:3,x,y}]);for(let step=1;step<=4;step+=1)await touch('touchMove',[{id:3,x:x+step*18,y:y+step*6}]);await touch('touchEnd',[]);await delay(40);
    const panned=await matrix(page);assert(Math.hypot(panned.e-zoomed.e,panned.f-zoomed.f)>4,'single-touch pan changes rendered translation');await click(page,'Fit map');await closeCaptureReadingControls(page);
  }finally{await cdp.detach();}}
async function errorsFor(page:Page){const errors:string[]=[],logs:string[]=[];browserLogs.set(page,logs);page.on('pageerror',error=>{errors.push(error.message);logs.push(`[pageerror] ${error.stack??error.message}`);});page.on('console',message=>{logs.push(`[console:${message.type()}] ${message.text()}`);if(message.type()==='error')errors.push(message.text());});return errors;}
async function screenshotPage(page:Page,file:string){await page.screenshot({path:join(evidence,file),animations:'disabled',timeout:120_000});}
async function screenshotElement(element:Locator,file:string){await element.screenshot({path:join(evidence,file),animations:'disabled',timeout:120_000});}
async function captureBrowserFailure(browser:Browser|undefined,error:unknown){
  const stamp=new Date().toISOString().replaceAll(':','-').replaceAll('.','-'),prefix=join(evidence,`failure-${stamp}`),failure=redactDiagnostic(error instanceof Error?error.stack??error.message:String(error));
  mkdirSync(evidence,{recursive:true});writeFileSync(`${prefix}-error.txt`,`${failure}\n`);process.stderr.write(`Capture lifecycle failure diagnostics: ${prefix}\n${failure}\n`);
  const pages=browser?.contexts().flatMap(context=>context.pages())??[];
  for(const [index,page] of pages.entries()){
    const pagePrefix=`${prefix}-page-${index+1}`,url=page.url(),logs=browserLogs.get(page)??[];let body='';
    try{body=redactDiagnostic(await page.locator('body').innerText({timeout:5_000}));}catch(bodyError){body=redactDiagnostic(`<body innerText unavailable: ${bodyError instanceof Error?bodyError.stack??bodyError.message:String(bodyError)}>`);}
    const safeUrl=redactDiagnostic(url),safeLogs=logs.map(redactDiagnostic);
    writeFileSync(`${pagePrefix}-body.txt`,`${safeUrl}\n\n${body}\n`);writeFileSync(`${pagePrefix}-console.txt`,`${safeLogs.join('\n')}\n`);
    process.stderr.write(`Capture lifecycle page ${index+1}: ${safeUrl}\nbody innerText:\n${body}\nbrowser console/errors:\n${safeLogs.join('\n')||'<none>'}\n`);
    try{await page.evaluate(()=>{const replacePattern=/(?:\b(?:dev|pair|sess)_[A-Za-z0-9_-]{43}\b|sha256\/[A-Za-z0-9+/]{43}=|\b[A-HJ-NP-Z2-9]{10}\b)/g,testPattern=/(?:\b(?:dev|pair|sess)_[A-Za-z0-9_-]{43}\b|sha256\/[A-Za-z0-9+/]{43}=|\b[A-HJ-NP-Z2-9]{10}\b)/,walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let node:Node|null;while((node=walker.nextNode()))node.textContent=(node.textContent??'').replace(replacePattern,'<REDACTED>');for(const input of document.querySelectorAll('input'))if(testPattern.test(input.value)||/pairing|certificate identity|room code/i.test(input.getAttribute('aria-label')??''))input.value='<REDACTED>';});await page.screenshot({path:`${pagePrefix}-full.png`,fullPage:true});}catch(screenshotError){writeFileSync(`${pagePrefix}-screenshot-error.txt`,`${redactDiagnostic(screenshotError instanceof Error?screenshotError.stack??screenshotError.message:String(screenshotError))}\n`);}
  }
}
function lanSeatStage(seats:number,stage:string){process.stdout.write(`[capture lifecycle] LAN ${seats} players · ${stage}\n`);}
async function privateCards(page:Page,count:number,visible:string[],hidden:string[],screenshot?:string){await click(page,`Cards · ${count}`);const dialog=page.getByTestId('capture-action-sheet');await dialog.waitFor();const text=await dialog.innerText();for(const name of visible)assert.match(text,new RegExp(name));for(const name of hidden)assert.doesNotMatch(text,new RegExp(name));if(screenshot)await screenshotElement(dialog,screenshot);await click(page,'Close');}
async function tradeOffline(page:Page){await click(page,'Cards');const dialog=page.getByTestId('capture-action-sheet');await dialog.waitFor();await screenshotElement(dialog,'offline-private-cards-dialog-phone320.png');for(const name of fixture.privateCards.seat1)await page.getByRole('radio',{name:`chevron · ${name}`,exact:true}).click();await page.getByRole('radio',{name:'Prairie North',exact:true}).click();await click(page,'Trade selected cards');}
async function tradeLan(page:Page){await click(page,'Cards');for(const name of fixture.privateCards.seat1){const card=page.getByRole('radio',{name:`chevron · ${name}`,exact:true});await card.waitFor({state:'visible'});await card.click();}await click(page,'Prairie North');await click(page,'Trade selected');}
async function deployAll(page:Page,territoryId:string){await clickTerritory(page,territoryId);const deploy=button(page,/^Confirm \d+ troops$/);await deploy.waitFor();assert(await deploy.isEnabled());await deploy.click();
  await captureControl(page,'Finish attacks');
}
async function finishAndFortify(page:Page){await click(page,'Finish attacks');await button(page,'End turn').waitFor();await clickTerritory(page,fixture.actions.fortifyFrom);await page.getByTestId(`capture-target-marker-${fixture.actions.fortifyTo}`).waitFor();await clickTerritory(page,fixture.actions.fortifyTo);await button(page,/Confirm \d+ troops/).waitFor();await click(page,/Confirm \d+ troops/);}
async function simpleTurn(page:Page){await page.getByText(/^Deploy: \d+ left$/).waitFor();await deployAll(page,fixture.actions.attackTo);await click(page,'Finish attacks');await click(page,'End turn');}
async function conquerLastTerritory(page:Page,mapTestId:'capture-map'|'remote-capture-map',screenshotPrefix:string){await page.getByText(/^Deploy: \d+ left$/).waitFor();await deployAll(page,fixture.actions.attackFrom);
  const {attackFrom,attackTo}=fixture.actions;
  const source=page.getByTestId(`territory-${attackFrom}`),dialog=page.getByTestId('capture-action-sheet');
  const occupation=page.getByText('Occupy required',{exact:true});
  for(let round=0;round<10;round+=1){
    // Repeat attacks keep the source selected. Tapping it again would deselect it.
    if(!(await source.getAttribute('aria-label'))?.includes('selected territory'))await clickTerritory(page,attackFrom);
    await page.getByTestId(`capture-target-marker-${attackTo}`).waitFor();
    await clickTerritory(page,attackTo);
    await click(page,/^Confirm \d+ dice$/);
    // The LAN confirmation closes before the response; wait for a playable phase.
    await button(page,'Finish attacks').or(occupation).first().waitFor();
    if(await occupation.isVisible())break;
  }
  await occupation.waitFor();await dialog.waitFor();
  await screenshotElement(dialog,`${screenshotPrefix}-occupation-dialog.png`);
  await click(page,'Close');
  await screenshotElement(page.getByTestId(mapTestId),`${screenshotPrefix}-occupation-map.png`);
  await click(page,/^Choose occupation/);await dialog.waitFor();
  await click(page,/^Confirm \d+ troops$/);
  await page.getByText(/Victory · Player 1/).waitFor();
}
async function verifyFreshTurn(page:Page,seats:number){
  await page.getByTestId('capture-landscape-hud').getByText('P1 · Rust',{exact:true}).waitFor();
  await page.waitForFunction(count=>{const state=JSON.parse(localStorage.getItem('little-game-hub:v1')??'{}').sessions?.['capture-globe']?.state?.state;return state?.turnNumber===1&&state.turnIndex===0&&state.players.length===count;},seats);
}
async function offlineMixes(browser:Browser,origin:string){const context=await browser.newContext({viewport:{width:320,height:640},hasTouch:true,isMobile:true,reducedMotion:'reduce'}),page=await context.newPage(),errors=await errorsFor(page);let complete=false;try{await openApp(page,origin);await openOffline(page);
    for(let seats=2;seats<=8;seats+=1){await click(page,'New');await click(page,'Play locally');await click(page,`${seats} players`);assert.equal(await page.getByText(/^Player [1-8]$/).count(),seats);await click(page,'Start new match');await verifyFreshTurn(page,seats);assert.equal(await page.locator(territorySelector).count(),42);}
    assert.deepEqual(errors,[]);complete=true;return[2,3,4,5,6,7,8];
  }finally{if(complete)await context.close();}}
async function offlineLifecycle(browser:Browser,origin:string){const context=await browser.newContext({viewport:{width:320,height:640},hasTouch:true,isMobile:true,reducedMotion:'reduce'}),page=await context.newPage(),errors=await errorsFor(page);let complete=false;try{await openApp(page,origin);await page.evaluate(save=>localStorage.setItem('little-game-hub:v1',JSON.stringify(save)),fixture.offlineSave());await page.reload();await openOffline(page,'saved');
    await page.getByRole('heading',{name:'Pass to Player 1'}).waitFor();assert.equal(await button(page,/^Cards(?: · \d+)?$/).count(),0,'no accessible hand behind privacy cover');assert.doesNotMatch(await page.getByTestId('board-game-dialog').innerText(),/chevron|diamond|circle|Wild/);await screenshotPage(page,'offline-handoff-phone320.png');await click(page,'Reveal Player 1 turn');
    await gestures(page,'capture-map');
    await tradeOffline(page);
    await page.getByText('Deploy: 10 left',{exact:true}).waitFor();
    await deployAll(page,fixture.actions.deploy);
    await finishAndFortify(page);
    await page.getByRole('heading',{name:'Pass to Player 2'}).waitFor();
    await screenshotPage(page,'offline-turn-handoff-phone320.png');
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('little-game-hub:v1')??'{}').sessions?.['capture-globe']?.state?.state?.turnIndex===1);await page.reload();await openOffline(page,'saved');await page.getByRole('heading',{name:'Pass to Player 2'}).waitFor();assert.equal(await button(page,/^Cards(?: · \d+)?$/).count(),0,'no accessible hand behind privacy cover');await click(page,'Reveal Player 2 turn');
    await click(page,'Cards');let dialog=page.getByTestId('capture-action-sheet'),text=await dialog.innerText();for(const name of fixture.privateCards.seat2)assert.match(text,new RegExp(name));for(const name of fixture.privateCards.seat1)assert.doesNotMatch(text,new RegExp(name));await click(page,'Close');await simpleTurn(page);await page.getByRole('heading',{name:'Pass to Player 1'}).waitFor();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('little-game-hub:v1')??'{}').sessions?.['capture-globe']?.state?.state?.turnIndex===0);await page.reload();await openOffline(page,'saved');await page.getByRole('heading',{name:'Pass to Player 1'}).waitFor();await click(page,'Reveal Player 1 turn');await click(page,'Cards');dialog=page.getByTestId('capture-action-sheet');text=await dialog.innerText();assert.match(text,/0 cards/);for(const name of fixture.privateCards.seat2)assert.doesNotMatch(text,new RegExp(name));await click(page,'Close');
    await conquerLastTerritory(page,'capture-map','offline-phone320');
    await screenshotPage(page,'offline-victory-phone320.png');
    await click(page,'New');
    await click(page,'Play locally');
    await click(page,'2 players');
    await click(page,'Start new match');
    await page.getByRole('heading',{name:'Pass to Player 1'}).waitFor();
    await click(page,'Reveal Player 1 turn');
    await verifyFreshTurn(page,2);
    await screenshotPage(page,'offline-rematch-phone320.png');assert.deepEqual(errors,[]);
    complete=true;return{trade:true,deploy:true,fortify:true,handoff:true,privateCards:true,reloads:2,attack:true,occupy:true,eliminate:true,victory:true,rematch:true,gestures:true};
  }finally{if(complete)await context.close();}}

type SavedOfflineCapture={held:boolean;state:{turnIndex:number;players:Array<{actorId:string}>};seats:Array<{kind:'human'|'computer';level:number}>};
async function savedOfflineCapture(page:Page):Promise<SavedOfflineCapture>{return page.evaluate(()=>JSON.parse(localStorage.getItem('little-game-hub:v1')??'{}').sessions?.['capture-globe']?.state) as Promise<SavedOfflineCapture>;}
async function offlineAiLifecycle(browser:Browser,origin:string){const context=await browser.newContext({viewport:{width:320,height:640},hasTouch:true,isMobile:true,reducedMotion:'reduce'}),page=await context.newPage(),errors=await errorsFor(page);let complete=false;try{
    await openApp(page,origin);await page.evaluate(save=>localStorage.setItem('little-game-hub:v1',JSON.stringify(save)),fixture.offlineAiSave());await page.reload();await openOffline(page,'saved');await captureControl(page,'Resume computer');
    const restored=await savedOfflineCapture(page),before=JSON.stringify(restored.state);assert.equal(restored.held,true);assert.equal(restored.seats[restored.state.turnIndex]?.kind,'computer');await delay(250);assert.equal(JSON.stringify((await savedOfflineCapture(page)).state),before,'restored computer state waits unchanged for Resume');
    await click(page,'Resume computer');await closeCaptureReadingControls(page);
    // Use the persistent tablet header to leave while the computer is still moving.
    await page.setViewportSize({width:800,height:1280});await page.waitForFunction(previous=>JSON.stringify(JSON.parse(localStorage.getItem('little-game-hub:v1')??'{}').sessions?.['capture-globe']?.state?.state)!==previous,before);const changed=JSON.stringify((await savedOfflineCapture(page)).state);assert.notEqual(changed,before,'Resume advances the rendered saved computer state');
    await click(page,'All games');await button(page,'Continue Capture the Globe').waitFor();const paused=await savedOfflineCapture(page);assert.equal(paused.held,true);assert.equal(paused.seats[paused.state.turnIndex]?.kind,'computer','All games pauses while the computer remains current');
    await openOffline(page,'saved');await captureControl(page,'Resume computer');const reopened=JSON.stringify((await savedOfflineCapture(page)).state);await delay(250);assert.equal(JSON.stringify((await savedOfflineCapture(page)).state),reopened,'reopened computer state remains unchanged until Resume');assert.deepEqual(errors,[]);
    complete=true;return{restoredHeld:true,waitedBeforeResume:true,resumeAdvanced:true,allGamesPaused:true,reopenWaited:true};
  }finally{if(complete)await context.close();}}

async function enterLan(page:Page,origin:string,port:number,pin:string,pairingCode:string,label:string){await openApp(page,origin);await openOffline(page);await click(page,'New');await click(page,'Join a game');await page.getByLabel('Private IPv4 address').fill('127.0.0.1');await page.getByLabel('HTTPS port').fill(String(port));await page.getByLabel('Certificate identity (SHA-256 PIN)').fill(pin);await page.getByLabel('Device name').fill(label);await page.getByLabel('One-time pairing code (optional)').fill(pairingCode);await click(page,'Connect securely');await page.getByRole('tab',{name:'Create room',exact:true}).waitFor();}
async function waitAiCount(page:Page,count:number){await page.waitForFunction(expected=>[...document.querySelectorAll('[role="button"]')].filter(node=>/^Remove Player [2-8] computer$/.test(node.getAttribute('aria-label')??'')).length===expected,count);}
async function waitReady(page:Page){await button(page,'Not ready').waitFor();}
async function waitStartEnabled(page:Page){await page.waitForFunction(()=>{const node=[...document.querySelectorAll('[role="button"]')].find(item=>item.getAttribute('aria-label')==='Start match') as HTMLButtonElement|undefined;return node&&!node.disabled&&node.getAttribute('aria-disabled')!=='true';});}
async function lanMixes(browser:Browser,origin:string,port:number,pin:string,pairingCode:string){const context=await browser.newContext({viewport:{width:1024,height:768},ignoreHTTPSErrors:true,hasTouch:true,reducedMotion:'reduce'}),page=await context.newPage(),errors=await errorsFor(page);let complete=false;try{await enterLan(page,origin,port,pin,pairingCode,'Mix matrix');
    for(let seats=2;seats<=8;seats+=1){lanSeatStage(seats,'create room');await page.getByRole('tab',{name:'Create room',exact:true}).click();await click(page,'Create Capture the Globe room');await button(page,'Play as Player 1').waitFor();lanSeatStage(seats,'claim human seat');await click(page,'Play as Player 1');await button(page,'I’m ready').waitFor();
      for(let ai=1;ai<seats;ai+=1){lanSeatStage(seats,`add AI ${ai}/${seats-1}`);await click(page,`Add Player ${ai+1} computer · Tactical`);
        await waitAiCount(page,ai);
      }
      lanSeatStage(seats,'mark ready');await click(page,'I’m ready');await waitReady(page);await waitStartEnabled(page);lanSeatStage(seats,'start match');await click(page,'Start match');lanSeatStage(seats,'wait for remote screen');await page.getByTestId('remote-capture-match').waitFor();lanSeatStage(seats,'remote screen visible');assert.equal(await page.locator(territorySelector).count(),42);
      const owners=await page.locator(territorySelector).evaluateAll(nodes=>[...new Set(nodes.map(node=>node.getAttribute('aria-label')?.match(/player (\d+)/)?.[1]).filter(Boolean))]);assert.equal(owners.length,seats);if(seats===8){await gestures(page,'remote-capture-map');await screenshotPage(page,'lan-eight-seat-tablet.png');}lanSeatStage(seats,'leave match');await click(page,'Leave match screen');await click(page,'New');await click(page,'Join a game');await page.getByRole('tab',{name:'Create room',exact:true}).waitFor();lanSeatStage(seats,'complete');}
    assert.deepEqual(errors,[]);complete=true;return[2,3,4,5,6,7,8];
  }finally{if(complete)await context.close();}}
async function roomCode(page:Page){const values=await page.locator('div').evaluateAll(nodes=>nodes.map(node=>node.textContent?.trim()??'').filter(text=>/^(?:[A-HJ-NP-Z2-9]{4}|[A-HJ-NP-Z2-9]{10})$/.test(text)));assert(values.length);return values[0]!;}
async function waitForStatus(page:Page,pattern:RegExp){await page.getByTestId('remote-match-status').getByText(pattern).waitFor();}
async function reopenNetworkMatch(page:Page,matchId:string,pattern:RegExp){await click(page,'New');await click(page,'Join a game');await page.getByRole('tab',{name:'Resume',exact:true}).click();await click(page,'Refresh rooms and matches');await click(page,`Open match · Capture the Globe · Match ${matchId}`);await page.getByTestId('remote-capture-match').waitFor();await waitForStatus(page,pattern);}
async function lanLifecycle(browser:Browser,origin:string,port:number,pin:string,pairings:{host:string;guest:string},pool:Awaited<ReturnType<typeof createServices>>['pool']){
  const hostContext=await browser.newContext({viewport:{width:1024,height:768},ignoreHTTPSErrors:true,hasTouch:true,reducedMotion:'reduce'}),guestContext=await browser.newContext({viewport:{width:1024,height:768},ignoreHTTPSErrors:true,hasTouch:true,reducedMotion:'reduce'});
  const host=await hostContext.newPage(),guest=await guestContext.newPage(),hostErrors=await errorsFor(host),guestErrors=await errorsFor(guest);
  let complete=false;try{await Promise.all([enterLan(host,origin,port,pin,pairings.host,'Host tablet'),enterLan(guest,origin,port,pin,pairings.guest,'Guest tablet')]);await host.getByRole('tab',{name:'Create room',exact:true}).click();await click(host,'Create Capture the Globe room');await click(host,'Play as Player 1');const code=await roomCode(host);await guest.getByLabel('Room code').fill(code);await click(guest,'Join room');await click(guest,'Play as Player 2');await click(host,'I’m ready');await waitReady(host);await click(guest,'I’m ready');await waitReady(guest);await waitStartEnabled(host);await click(host,'Start match');await Promise.all([host.getByTestId('remote-capture-match').waitFor(),guest.getByTestId('remote-capture-match').waitFor()]);
    // Let the first automatic deployment finish before installing the historical fixture.
    await waitForStatus(host,/Your turn · Deploy/);
    const row=await pool.query<{id:string}>('SELECT id FROM matches ORDER BY created_at DESC LIMIT 1'),matchId=row.rows[0]!.id;
    // This explicit historical fixture and its rematch must retain the legacy map,
    // even though fresh rooms now start on Earth.
    await pool.query(`UPDATE rooms SET settings=jsonb_set(settings,'{mapId}','"globe"'::jsonb) WHERE id=(SELECT room_id FROM matches WHERE id=$1)`,[matchId]);
    await pool.query(`UPDATE matches SET canonical_state=$2::jsonb,revision=revision+1,lifecycle='active',outcome=$3::jsonb,completed_at=NULL,draw_offered_by=NULL,rematch_offered_by=NULL,rematch_swap_seats=false WHERE id=$1`,[matchId,JSON.stringify(fixture.canonicalEnvelope()),JSON.stringify({status:'ongoing',eliminatedActors:[]})]);await pool.query(`INSERT INTO match_events(match_id,revision,ordinal,event_kind,canonical_event) SELECT id,revision,0,'system',$2::jsonb FROM matches WHERE id=$1`,[matchId,JSON.stringify({type:'qa.fixture.loaded'})]);
    // Both devices reconcile via the production poller. The injected turn advance raises a notice.
    await waitForStatus(host,/Your turn · Cards/);
    await button(host,'Okay').click();
    await waitForStatus(guest,/Player 1’s turn/);
    await guest.getByTestId(`territory-${fixture.actions.fortifyFrom}`).waitFor();
    await privateCards(host,3,fixture.privateCards.seat1,fixture.privateCards.seat2,'lan-private-cards-dialog-tablet.png');
    await privateCards(guest,2,fixture.privateCards.seat2,fixture.privateCards.seat1);
    await screenshotPage(host,'lan-authoritative-tablet.png');
    await click(guest,'Leave match screen');
    await guest.getByTestId('capture-map').waitFor();
    await tradeLan(host);
    await host.getByText('Deploy: 10 left',{exact:true}).waitFor();
    await deployAll(host,fixture.actions.deploy);
    await finishAndFortify(host);
    await reopenNetworkMatch(guest,matchId,/Your turn · Deploy/);
    await privateCards(guest,2,fixture.privateCards.seat2,fixture.privateCards.seat1);
    await simpleTurn(guest);
    await waitForStatus(host,/Your turn · Deploy/);
    await button(host,'Okay').click();
    await privateCards(host,0,[],fixture.privateCards.seat2);
    await conquerLastTerritory(host,'remote-capture-map','lan-tablet');
    await waitForStatus(guest,/Victory · Player 1/);
    await screenshotPage(host,'lan-victory-tablet.png');
    await click(host,'Offer rematch · swap players');
    await waitForStatus(guest,/Victory · Player 1/);
    await captureControl(guest,'Accept rematch');
    await click(guest,'Accept rematch');
    await captureControl(guest,'Open rematch');
    // Opening the new match arms automatic deployment. Check creation before either client opens it.
    const created=await pool.query(`SELECT rm.revision,rm.canonical_state->'data'->>'mapId' AS map_id,rm.canonical_state->'data'->>'phase' AS phase FROM rematch_links rl JOIN matches rm ON rm.id=rl.rematch_match_id WHERE rl.original_match_id=$1`,[matchId]);
    assert.deepEqual(created.rows,[{revision:0,map_id:'globe',phase:'trade'}]);
    await click(guest,'Open rematch');
    await waitForStatus(host,/Victory · Player 1/);
    await captureControl(host,'Open rematch');
    await click(host,'Open rematch');
    await waitForStatus(host,/Player 1’s turn/);
    await waitForStatus(guest,/Your turn · Deploy/);
    await screenshotPage(guest,'lan-rematch-tablet.png');
    const durable=await pool.query<{links:string;original_lifecycle:string;rematch_revision:number;winner:string}>(`SELECT count(rl.*)::text AS links,m.lifecycle AS original_lifecycle,rm.revision AS rematch_revision,m.canonical_state->'data'->>'winner' AS winner FROM matches m JOIN rematch_links rl ON rl.original_match_id=m.id JOIN matches rm ON rm.id=rl.rematch_match_id WHERE m.id=$1 GROUP BY m.lifecycle,rm.revision,m.canonical_state`,[matchId]);assert.deepEqual(durable.rows[0],{links:'1',original_lifecycle:'completed',rematch_revision:1,winner:'seat_1'});assert.deepEqual(hostErrors,[]);assert.deepEqual(guestErrors,[]);
    complete=true;return{postgresql:true,tls:true,privateCards:true,acrossTurnReopen:true,trade:true,deploy:true,fortify:true,attack:true,occupy:true,eliminate:true,victory:true,rematch:true};
  }finally{if(complete)await Promise.all([hostContext.close(),guestContext.close()]);}}

test('rendered Capture lifecycle uses only test fixtures and authoritative PostgreSQL/TLS UI actions',{timeout:1_200_000},async()=>{
  mkdirSync(evidence,{recursive:true});
  const cleanupStages:CleanupStage[]=[];
  let browser:Browser|undefined,testError:unknown;
  try{const staticSite=await serveExport();cleanupStages.unshift({name:'static HTTP server',run:()=>closeHttp(staticSite.server)});
    const services=await createServices();cleanupStages.unshift({name:'PostgreSQL pool',run:()=>services.pool.end()});await resetDatabase(services.pool);const registry=createProductionRegistry(),tls=await tlsMaterial();
    const transport=new LoopbackTlsTransport({tls,allowedOrigin:staticSite.origin,serverName:'Capture browser QA',identities:services.identities,lobby:new LobbyService(services.pool,services.identities,registry,services.identities.hasher),coordinator:new MatchCoordinator(services.pool,services.identities,registry,services.identities.hasher),limits:{rateLimitPerMinute:10_000}});cleanupStages.unshift({name:'TLS transport',run:()=>transport.close()});
    const listener=await transport.listen(),leaf=new X509Certificate(tls.cert),pin=`sha256/${createHash('sha256').update(leaf.publicKey.export({type:'spki',format:'der'})).digest('base64')}`;
    // Capture renders SVG. CPU rasterization avoids SwiftShader stalls when snapshotting action sheets.
    browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-gpu']});cleanupStages.unshift({name:'Playwright browser',run:()=>browser!.close()});const offlineSeats=await offlineMixes(browser,staticSite.origin),offline=await offlineLifecycle(browser,staticSite.origin),offlineAi=await offlineAiLifecycle(browser,staticSite.origin);const mixPair=await services.identities.issuePairingCode('Mix matrix'),lanSeats=await lanMixes(browser,staticSite.origin,listener.port,pin,mixPair.pairingCode);const hostPair=await services.identities.issuePairingCode('Lifecycle host'),guestPair=await services.identities.issuePairingCode('Lifecycle guest'),lan=await lanLifecycle(browser,staticSite.origin,listener.port,pin,{host:hostPair.pairingCode,guest:guestPair.pairingCode},services.pool);
    process.stdout.write(`${JSON.stringify({offlineSeats,lanSeats,offline,offlineAi,lan,evidence},null,2)}\n`);
  }catch(error){testError=error;try{await captureBrowserFailure(browser,error);}catch(diagnosticError){testError=new AggregateError([error,diagnosticError],'Capture lifecycle assertion and failure diagnostics both failed');}}
  try{await cleanupResources(cleanupStages,15_000);}catch(cleanupError){testError=combineTestAndCleanupErrors(testError,cleanupError);}
  if(testError!==undefined)throw testError;
});
