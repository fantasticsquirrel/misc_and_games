const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'evidence/controls-review');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}),headless:true,chromiumSandbox:true,args:['--disable-dev-shm-usage']});
 try{
  for(const [name,width,height] of [['small-phone',320,640],['phone',360,800],['tablet',1024,768],['short',640,320],['short-insets',640,272]]){
   const context=await browser.newContext({viewport:{width,height},hasTouch:true});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('http://capture.local/**',async route=>{const pathname=new URL(route.request().url()).pathname;const p=path.join(root,'mobile/dist-web',pathname==='/'?'index.html':pathname);if(!fs.existsSync(p))return route.fulfill({status:404,body:''});await route.fulfill({body:fs.readFileSync(p),contentType:p.endsWith('.js')?'text/javascript':p.endsWith('.html')?'text/html':'application/octet-stream'});});
   await page.goto('http://capture.local/');await page.getByRole('button',{name:'Play Capture the Globe',exact:true}).click();await page.getByTestId('capture-map').waitFor();await page.waitForTimeout(150);await page.screenshot({path:path.join(out,`${name}-initial.png`)});
   const matrix=()=>page.getByTestId('capture-map-canvas').evaluate(n=>{const m=new DOMMatrix(getComputedStyle(n).transform);return {scale:m.a,x:m.e,y:m.f};});
   const map=await page.getByTestId('capture-map').boundingBox();const x=map.x+map.width*.6,y=map.y+map.height*.5;
   const cdp=await context.newCDPSession(page);const touch=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
   await touch('touchStart',[{id:1,x:x-20,y},{id:2,x:x+20,y}]);for(let i=1;i<=5;i++)await touch('touchMove',[{id:1,x:x-20-i*12,y},{id:2,x:x+20+i*12,y}]);await touch('touchEnd',[]);
   const labelWidth=await page.locator('[data-testid^="territory-label-"]').first().evaluate(n=>n.getBoundingClientRect().width);assert(labelWidth>94&&labelWidth<98,'map labels are not squeezed by the hit target');const pinched=await matrix();assert(pinched.scale>1.5,`${name} pinch zoom ${JSON.stringify(pinched)}`);
   const beforeLabels=await page.locator('[data-testid^="territory-"][role="button"]').evaluateAll(ns=>ns.map(n=>n.getAttribute('aria-label')));
   await touch('touchStart',[{id:3,x,y}]);for(let i=1;i<=5;i++)await touch('touchMove',[{id:3,x:x+i*12,y:y+i*3}]);await touch('touchEnd',[]);
   const panned=await matrix();console.log({name,map,pinched,panned});assert(Math.abs(panned.x-pinched.x)>20,`${name} touch pan`);
   assert.deepEqual(await page.locator('[data-testid^="territory-"][role="button"]').evaluateAll(ns=>ns.map(n=>n.getAttribute('aria-label'))),beforeLabels,'pan does not mutate game');
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-60,y,{steps:8});await page.mouse.up();const mouse=await matrix();assert(Math.abs(mouse.x-panned.x)>20,`${name} mouse drag`);
   await page.mouse.move(x,y);await page.mouse.wheel(0,-100);const wheeled=await matrix();assert(wheeled.scale>mouse.scale,`${name} wheel zoom`);
   assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),[0,0]);
   // Crossing the boundary on the first move must still claim the drag.
   await page.mouse.move(map.x+2,y);await page.mouse.down();await page.mouse.move(map.x-35,y);await page.mouse.up();const boundary=await matrix();assert(Math.abs(boundary.x-wheeled.x)>20,`${name} boundary-crossing drag`);
   await page.mouse.move(x,y);const afterRelease=await matrix();assert.deepEqual(afterRelease,boundary,'released pointer does not keep panning');
   // A real keyboard click after dragging must still inspect a territory.
   const exposed=await page.locator('[data-testid^="territory-"][role="button"]').evaluateAll(ns=>ns.find(n=>{const b=n.getBoundingClientRect();return b.x>0&&b.y>0&&b.right<innerWidth&&b.bottom<innerHeight;})?.getAttribute('data-testid'));
   assert(exposed);const territoryName=(await page.getByTestId(exposed).getAttribute('aria-label')).split(',')[0];await page.getByTestId(exposed).focus();await page.keyboard.press('Enter');
   assert(await page.getByTestId(exposed).evaluate(n=>[...n.children].some(c=>getComputedStyle(c).borderTopColor==='rgb(255, 243, 196)')),'keyboard activation selects the focused territory after drag');
   // Resize at non-unit zoom and use controls after rotation.
   await page.setViewportSize({width:height,height:width});await page.waitForTimeout(100);const resized=await matrix();assert(Number.isFinite(resized.x)&&Number.isFinite(resized.y)&&resized.scale===afterRelease.scale,'orientation keeps finite zoom');
   await page.setViewportSize({width,height});await page.waitForTimeout(100);
   if(await page.getByRole('button',{name:'Map controls',exact:true}).count())await page.getByRole('button',{name:'Map controls',exact:true}).click();
   await page.getByRole('button',{name:'Fit map',exact:true}).click();assert.deepEqual(await matrix(),{scale:1,x:0,y:0});
   if(await page.getByRole('button',{name:'Close',exact:true}).count())await page.getByRole('button',{name:'Close',exact:true}).click();
   await page.screenshot({path:path.join(out,`${name}-fit.png`)});
   const overflow=await page.getByRole('button').evaluateAll(ns=>ns.filter(n=>!n.closest('[data-testid="capture-map"]')&&n.getBoundingClientRect().height>0).filter(n=>{const b=n.getBoundingClientRect();return b.left<-.5||b.top<-.5||b.right>innerWidth+.5||b.bottom>innerHeight+.5;}).map(n=>n.getAttribute('aria-label')||n.textContent));assert.deepEqual(overflow,[],`${name} action buttons stay in viewport`);assert.deepEqual(errors,[]);console.log(JSON.stringify({name,pinched,panned,mouse,wheeled,errors}));await context.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
