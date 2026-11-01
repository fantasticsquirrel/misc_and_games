const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PNG}=require('pngjs');
const {normalizeCaptureCamera}=require('./capture-map-camera.cjs');
const {captureControl,clickCaptureControl,closeCaptureReadingControls,dismissCaptureTurnNotice}=require('./capture-control-helpers.cjs');

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const territorySelector='[role="button"][data-testid^="territory-"]';
async function matrix(page){return normalizeCaptureCamera(await page.getByTestId('capture-map-camera').evaluate(node=>{
  const m=node.transform.baseVal.consolidate()?.matrix,svg=node.ownerSVGElement,frame=document.querySelector('[data-testid="capture-map-geography"]');
  if(!m||!svg||!frame)throw new Error('SVG camera and geography frame must be mounted');
  const bounds=svg.viewBox.baseVal,style=getComputedStyle(frame);
  return{a:m.a,d:m.d,e:m.e,f:m.f,viewportWidth:bounds.width,viewportHeight:bounds.height,projectedWidth:parseFloat(style.width),projectedHeight:parseFloat(style.height)};
}));}
async function visiblySelectedTerritories(page){return page.locator(territorySelector).evaluateAll(nodes=>nodes.filter(node=>node.querySelector('[data-testid="capture-selected-marker-halo"]')).map(node=>node.getAttribute('data-testid')));}
const troopCount=label=>Number(label.match(/, (\d+) troops?(?:,|$)/)?.[1]);
async function touch(cdp,type,touchPoints){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});}
async function exposedTerritoryHit(page,selector){return page.locator(selector).evaluateAll(nodes=>{
  // Aim at actual visible counters, not an enlarged hit box whose corner may
  // correctly resolve to a neighboring territory under the overlap resolver.
  for(const node of nodes){const box=node.getBoundingClientRect(),marker=node.querySelector('[data-testid^="capture-marker-"]');
    if(!marker)continue;const badge=marker.getBoundingClientRect(),x=badge.x+badge.width/2,y=badge.y+badge.height/2,top=document.elementFromPoint(x,y);
    if(top?.closest('[role="button"][data-testid^="territory-"]')===node)return{testId:node.getAttribute('data-testid'),label:node.getAttribute('aria-label'),x,y,width:box.width,height:box.height};}
  return null;
});}
function cropPng(source,target,box){const image=PNG.sync.read(fs.readFileSync(source)),left=Math.max(0,Math.floor(box.x)),top=Math.max(0,Math.floor(box.y)),right=Math.min(image.width,Math.ceil(box.x+box.width)),bottom=Math.min(image.height,Math.ceil(box.y+box.height)),result=new PNG({width:right-left,height:bottom-top});
  PNG.bitblt(image,result,left,top,result.width,result.height,0,0);fs.writeFileSync(target,PNG.sync.write(result));}

async function captureGlobeJourney(page,viewport,output){
  const cdp=await page.context().newCDPSession(page);
  try{
    const button=name=>page.getByRole('button',{name,exact:true});
    const screenshotAndCrop=async(locator,fullFile,componentFile)=>{const box=await locator.boundingBox();assert(box,`screenshot target is visible: ${componentFile}`);await page.screenshot({path:fullFile,timeout:180000});cropPng(fullFile,componentFile,box);};
    await button('Play Capture the Globe').waitFor();
    const beforeDir=path.join(output,'capture-globe');fs.mkdirSync(beforeDir,{recursive:true});
    await page.screenshot({path:path.join(beforeDir,`before-full-${viewport.name}.png`)});
    await page.getByTestId('game-card-capture-globe').screenshot({path:path.join(beforeDir,`before-component-${viewport.name}.png`)});
    await button('Play Capture the Globe').click();await page.getByTestId('capture-map').waitFor();
    await page.waitForFunction(()=>{const svg=document.querySelector('[data-testid="capture-map-vectors"]');return svg?.viewBox.baseVal.width>200&&svg.viewBox.baseVal.height>100;});
    assert.equal(await page.locator(territorySelector).count(),42,'all classic Earth territory controls render');
    const mapBox=await page.getByTestId('capture-map').boundingBox();assert(mapBox&&mapBox.width>200&&mapBox.height>100,'map receives bounded play space');
    await captureControl(page,'Zoom in');
    for(const name of ['Zoom in','Zoom out','Fit map','Reset map and selection']){const control=page.getByRole('button',{name,exact:true}),box=await control.boundingBox();assert(box&&box.width>=48&&box.height>=48,`${name} keeps a 48px target`);}
    for(const node of await page.getByRole('button').all()){if(!await node.isVisible())continue;const box=await node.boundingBox();assert(box&&box.x>=-1&&box.y>=-1&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,`${await node.getAttribute('aria-label')} fits ${viewport.name}`);}
    await closeCaptureReadingControls(page);
    const scrollables=await page.evaluate(()=>[...document.querySelectorAll('*')].filter(el=>el.clientHeight>0&&el.scrollHeight>el.clientHeight+2&&/auto|scroll/.test(getComputedStyle(el).overflowY)).map(el=>el.getAttribute('data-testid')||el.tagName));
    assert.deepEqual(scrollables,[],'Capture gameplay has no nested scrolling surface');

    // Empty-hand trade is skipped automatically; tapping the only legal Deploy
    // action opens its amount picker, but must not commit troops.
    const ownedHit=await exposedTerritoryHit(page,`${territorySelector}[aria-label*="player 1"]`);
    assert(ownedHit&&ownedHit.testId&&ownedHit.label,'an owned territory has a peer-unobscured coordinate target');
    assert(ownedHit.width>=48&&ownedHit.height>=48,'territory keeps a 48px target');
    const owned=page.getByTestId(ownedHit.testId),beforeTap=troopCount(ownedHit.label);
    assert(Number.isInteger(beforeTap),'owned territory exposes its exact troop count');
    await touch(cdp,'touchStart',[{id:41,x:ownedHit.x,y:ownedHit.y}]);await touch(cdp,'touchEnd',[]);
    await page.getByRole('heading',{name:'Deploy troops',exact:true}).waitFor();
    assert.deepEqual(await visiblySelectedTerritories(page),[ownedHit.testId],'touch visibly selects the exact targeted territory');
    assert.equal(troopCount(await owned.getAttribute('aria-label')),beforeTap,'selection does not deploy before confirmation');
    const deployControl=page.getByRole('button',{name:/^Confirm \d+ troops$/});
    const deploying=Number((await deployControl.getAttribute('aria-label')).match(/\d+/)[0]);
    assert(deploying>0&&await deployControl.isEnabled());await deployControl.click();
    await page.waitForFunction(({id,expected})=>Number(document.querySelector(`[role="button"][data-testid="${id}"]`)?.getAttribute('aria-label')?.match(/, (\d+) troops?(?:,|$)/)?.[1])===expected,{id:ownedHit.testId,expected:beforeTap+deploying});
    const labelsAfterTap=await page.locator(territorySelector).evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')));

    await closeCaptureReadingControls(page);
    const x=mapBox.x+mapBox.width*.48,y=mapBox.y+mapBox.height*.5,span=Math.min(55,mapBox.width*.18);
    await touch(cdp,'touchStart',[{id:51,x:x-span,y},{id:52,x:x+span,y}]);
    for(let step=1;step<=5;step+=1)await touch(cdp,'touchMove',[{id:51,x:x-span-step*12,y},{id:52,x:x+span+step*12,y}]);
    await touch(cdp,'touchEnd',[]);await pause(40);
    const pinched=await matrix(page);assert(pinched.a>1&&pinched.a<=3.2,'distinct touch contacts produce bounded pinch zoom');
    assert.deepEqual(await page.locator(territorySelector).evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label'))),labelsAfterTap,'pinch never accepts a territory tap');
    assert.deepEqual(await visiblySelectedTerritories(page),[],'pinch release leaves every territory unselected');
    const scrollBefore=await page.evaluate(()=>[window.scrollX,window.scrollY]);
    await touch(cdp,'touchStart',[{id:61,x,y}]);for(let step=1;step<=5;step+=1)await touch(cdp,'touchMove',[{id:61,x:x+step*20,y:y+step*8}]);await touch(cdp,'touchEnd',[]);await pause(40);
    const panned=await matrix(page);assert(Number.isFinite(panned.e)&&Number.isFinite(panned.f));assert(Math.hypot(panned.e-pinched.e,panned.f-pinched.f)>5,'single-contact drag changes the map translation');assert(Math.abs(panned.e)<=mapBox.width*(panned.a-1)/2+2);assert(Math.abs(panned.f)<=mapBox.height*(panned.a-1)/2+2);
    assert.deepEqual(await visiblySelectedTerritories(page),[],'pan release leaves every territory unselected');
    assert.deepEqual(await page.evaluate(()=>[window.scrollX,window.scrollY]),scrollBefore,'pan does not move the page');
    await page.mouse.move(x,y);await page.mouse.wheel(0,-300);await pause(40);assert.deepEqual(await page.evaluate(()=>[window.scrollX,window.scrollY]),scrollBefore,'wheel zoom does not scroll the page');
    await clickCaptureControl(page,'Fit map');const fitted=await matrix(page);assert(Math.abs(fitted.a-1)<.01&&Math.abs(fitted.e)<.01&&Math.abs(fitted.f)<.01,'Fit restores the bounded map transform');
    await clickCaptureControl(page,'Reset map and selection');await closeCaptureReadingControls(page);

    await closeCaptureReadingControls(page);await clickCaptureControl(page,'New');await page.getByRole('heading',{name:'New match',exact:true}).waitFor();await button('Play locally').click();await page.getByRole('heading',{name:'Single device setup',exact:true}).waitFor();for(let count=2;count<=8;count+=1)assert(await button(`${count} players`).isVisible());
    await page.getByRole('radio',{name:'Earth (Classic)',exact:true}).click();await page.getByRole('radio',{name:'Shattered Reaches',exact:true}).click();for(const name of ['Far Archipelagos','Meridian Reach','Ringlands Continents'])assert.equal(await page.getByRole('radio',{name,exact:true}).count(),0,`${name} is restore-only`);await clickCaptureControl(page,'8 players');assert.equal(await page.getByText(/^Player [1-8]$/).count(),8);
    await clickCaptureControl(page,'Cancel');
    const globeFull=path.join(beforeDir,`after-full-${viewport.name}.png`),globeComponent=path.join(beforeDir,`after-component-${viewport.name}.png`);await screenshotAndCrop(page.getByTestId('capture-map'),globeFull,globeComponent);
    fs.copyFileSync(globeFull,path.join(beforeDir,`after-earth-classic-v1-full-${viewport.name}.png`));fs.copyFileSync(globeComponent,path.join(beforeDir,`after-earth-classic-v1-component-${viewport.name}.png`));
    for(const [mapId,mapName,mapLabel,territoryCount] of [['earth-classic-v1','Earth (Classic)','Earth · Classic 42',42],['shattered-reaches-v2','Shattered Reaches','Shattered Reaches',59]]){
      await closeCaptureReadingControls(page);await clickCaptureControl(page,'New');await page.getByRole('heading',{name:'New match',exact:true}).waitFor();await button('Play locally').click();await page.getByRole('heading',{name:'Single device setup',exact:true}).waitFor();await page.getByRole('radio',{name:mapName,exact:true}).click();await clickCaptureControl(page,'Start new match');await dismissCaptureTurnNotice(page);
      await page.waitForFunction(({mapLabel,territoryCount})=>document.querySelector('[data-testid="capture-map"]')?.getAttribute('aria-label')?.includes(mapLabel)&&document.querySelectorAll('[role="button"][data-testid^="territory-"]').length===territoryCount,{mapLabel,territoryCount});assert((await page.getByTestId('capture-map').getAttribute('aria-label')).includes(mapLabel));
      assert.equal(await page.locator(territorySelector).count(),territoryCount,`${mapName} renders all controls`);for(const control of await page.locator(territorySelector).all()){const box=await control.boundingBox();assert(box&&box.width>=48&&box.height>=48,`${mapName} territory keeps a 48px target`);}
      await screenshotAndCrop(page.getByTestId('capture-map'),path.join(beforeDir,`after-${mapId}-full-${viewport.name}.png`),path.join(beforeDir,`after-${mapId}-component-${viewport.name}.png`));
      {
        await captureControl(page,'Choose amount');await closeCaptureReadingControls(page);const continentalHit=await exposedTerritoryHit(page,`${territorySelector}[aria-label*="player 1"]`);assert(continentalHit?.testId,'continental territory exposes a touch point');
        await touch(cdp,'touchStart',[{id:71,x:continentalHit.x,y:continentalHit.y}]);await touch(cdp,'touchEnd',[]);await page.getByRole('heading',{name:'Deploy troops',exact:true}).waitFor();await button('Close').click();await page.waitForFunction(id=>!!document.querySelector(`[data-testid="${id}"] [data-testid="capture-selected-marker-halo"]`),continentalHit.testId);
        const selectedBeforeGesture=await visiblySelectedTerritories(page);assert.deepEqual(selectedBeforeGesture,[continentalHit.testId]);await screenshotAndCrop(page.getByTestId('capture-map'),path.join(beforeDir,`selected-${mapId}-full-${viewport.name}.png`),path.join(beforeDir,`selected-${mapId}-component-${viewport.name}.png`));
        const continentalBox=await page.getByTestId('capture-map').boundingBox();assert(continentalBox);const cx=continentalBox.x+continentalBox.width*.5,cy=continentalBox.y+continentalBox.height*.5,cspan=Math.min(52,continentalBox.width*.17);
        await touch(cdp,'touchStart',[{id:72,x:cx-cspan,y:cy},{id:73,x:cx+cspan,y:cy}]);for(let step=1;step<=4;step+=1)await touch(cdp,'touchMove',[{id:72,x:cx-cspan-step*11,y:cy},{id:73,x:cx+cspan+step*11,y:cy}]);await touch(cdp,'touchEnd',[]);await pause(40);const continentalPinch=await matrix(page);assert(continentalPinch.a>1,'continental two-contact pinch zooms');assert.deepEqual(await visiblySelectedTerritories(page),selectedBeforeGesture,'continental pinch preserves the existing selection without accepting another tap');
        await touch(cdp,'touchStart',[{id:74,x:cx,y:cy}]);for(let step=1;step<=4;step+=1)await touch(cdp,'touchMove',[{id:74,x:cx+step*18,y:cy+step*7}]);await touch(cdp,'touchEnd',[]);await pause(40);const continentalPan=await matrix(page);assert(Math.hypot(continentalPan.e-continentalPinch.e,continentalPan.f-continentalPinch.f)>5,'continental one-contact pan translates');assert.deepEqual(await visiblySelectedTerritories(page),selectedBeforeGesture,'continental pan preserves selection without accepting another tap');
        await clickCaptureControl(page,'Fit map');const continentalFit=await matrix(page);assert(Math.abs(continentalFit.a-1)<.01&&Math.abs(continentalFit.e)<.01&&Math.abs(continentalFit.f)<.01,'continental Fit restores the fitted transform');await clickCaptureControl(page,'Reset map and selection');await closeCaptureReadingControls(page);assert.deepEqual(await visiblySelectedTerritories(page),[]);
      }
      await clickCaptureControl(page,'Zoom in');await clickCaptureControl(page,'Zoom in');await pause(40);const detail=await matrix(page);assert(detail.a>1.4&&detail.a<1.45,`${mapName} detail evidence uses the expected 1.44x zoom`);
      await closeCaptureReadingControls(page);await screenshotAndCrop(page.getByTestId('capture-map'),path.join(beforeDir,`zoom-${mapId}-full-${viewport.name}.png`),path.join(beforeDir,`zoom-${mapId}-component-${viewport.name}.png`));await clickCaptureControl(page,'Fit map');
    }
    await clickCaptureControl(page,'All games');await button('Continue Capture the Globe').waitFor();
    return{viewport:viewport.name,territories:42,touch:true,pinch:true,pan:true,wheel:true,fit:true,continentalSelection:true,continentalTouchPinchPanFit:true,setupSeats:[2,8],renderer:'chromium-headless-software',screenshots:{before:true,after:true,component:true,fictionalZoomDetail:true,maps:['earth-classic-v1','shattered-reaches-v2']}};
  }finally{await cdp.detach();}
};


module.exports=async function captureGlobeSmoke(parent,viewport,output){
  // Mode journeys pause their context-wide clock. RN web's onLayout measurement
  // uses setTimeout(0), so inheriting that clock strands the map at its 1px seed.
  // Copy durable saves only; do not resume or alter the parent journey's clock.
  const url=parent.url();
  const context=await parent.context().browser().newContext({viewport:parent.viewportSize(),storageState:await parent.context().storageState()});
  let page;
  const errors=[];
  try{
    page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    page.on('response',response=>{if(response.status()>=400)errors.push(`HTTP ${response.status()} ${response.url()}`);});
    await page.goto(url);
    const result=await captureGlobeJourney(page,viewport,output);
    assert.deepEqual(errors,[],'no browser errors in the independent Capture context');
    return {...result,clock:'isolated-real-time',errors};
  }catch(error){
    if(page){
      try{await page.screenshot({path:path.join(output,`failure-capture-${viewport.name}.png`),timeout:30000});}catch{}
      try{fs.writeFileSync(path.join(output,`failure-capture-${viewport.name}.json`),JSON.stringify({error:String(error),errors},null,2));}catch{}
    }
    throw error;
  }finally{await context.close();}
};
