const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function matrix(page){return page.locator('[data-testid="capture-map"] > div').first().evaluate(node=>{const value=getComputedStyle(node).transform;if(!value||value==='none')return{a:1,d:1,e:0,f:0};const m=new DOMMatrix(value);return{a:m.a,d:m.d,e:m.e,f:m.f};});}
async function touch(page,type,touchPoints){const cdp=await page.context().newCDPSession(page);try{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});}finally{await cdp.detach();}}

module.exports=async function captureGlobeSmoke(page,viewport,output){
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Play Capture the Globe').waitFor();
  const beforeDir=path.join(output,'capture-globe');fs.mkdirSync(beforeDir,{recursive:true});
  await page.screenshot({path:path.join(beforeDir,`before-full-${viewport.name}.png`)});
  await page.getByTestId('game-card-capture-globe').screenshot({path:path.join(beforeDir,`before-component-${viewport.name}.png`)});
  await button('Play Capture the Globe').click();await page.getByTestId('capture-map').waitFor();
  assert.equal(await page.locator('[data-testid^="territory-"]').count(),48,'all authored territory controls render');
  const mapBox=await page.getByTestId('capture-map').boundingBox();assert(mapBox&&mapBox.width>200&&mapBox.height>100,'map receives bounded play space');
  for(const name of ['Zoom in','Zoom out','Fit map','Reset map and selection']){const control=page.getByRole('button',{name,exact:true}),box=await control.boundingBox();assert(box&&box.width>=47.5&&box.height>=47.5,`${name} keeps a 48px target`);}
  for(const node of await page.getByRole('button').all()){if(!await node.isVisible())continue;const box=await node.boundingBox();assert(box&&box.x>=-1&&box.y>=-1&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,`${await node.getAttribute('aria-label')} fits ${viewport.name}`);}
  const scrollables=await page.evaluate(()=>[...document.querySelectorAll('*')].filter(el=>el.clientHeight>0&&el.scrollHeight>el.clientHeight+2&&/auto|scroll/.test(getComputedStyle(el).overflowY)).map(el=>el.getAttribute('data-testid')||el.tagName));
  assert.deepEqual(scrollables,[],'Capture gameplay has no nested scrolling surface');

  await button('Deploy troops').click();
  const owned=page.locator('[data-testid^="territory-"][aria-label*="seat 1"]').first(),ownedBox=await owned.boundingBox();assert(ownedBox,'an owned territory is tappable');
  const beforeTap=await owned.getAttribute('aria-label');
  await touch(page,'touchStart',[{id:41,x:ownedBox.x+ownedBox.width/2,y:ownedBox.y+ownedBox.height/2}]);await touch(page,'touchEnd',[]);
  await page.waitForFunction(({id,before})=>document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-label')!==before,{id:await owned.getAttribute('data-testid'),before:beforeTap});
  const labelsAfterTap=await page.locator('[data-testid^="territory-"]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')));

  const x=mapBox.x+mapBox.width*.48,y=mapBox.y+mapBox.height*.5,span=Math.min(55,mapBox.width*.18);
  await touch(page,'touchStart',[{id:51,x:x-span,y},{id:52,x:x+span,y}]);
  for(let step=1;step<=5;step+=1)await touch(page,'touchMove',[{id:51,x:x-span-step*12,y},{id:52,x:x+span+step*12,y}]);
  await touch(page,'touchEnd',[]);await pause(40);
  const pinched=await matrix(page);assert(pinched.a>1&&pinched.a<=3.201,'distinct touch contacts produce bounded pinch zoom');
  assert.deepEqual(await page.locator('[data-testid^="territory-"]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label'))),labelsAfterTap,'pinch never accepts a territory tap');
  const scrollBefore=await page.evaluate(()=>[window.scrollX,window.scrollY]);
  await touch(page,'touchStart',[{id:61,x,y}]);for(let step=1;step<=5;step+=1)await touch(page,'touchMove',[{id:61,x:x+step*20,y:y+step*8}]);await touch(page,'touchEnd',[]);await pause(40);
  const panned=await matrix(page);assert(Number.isFinite(panned.e)&&Number.isFinite(panned.f));assert(Math.abs(panned.e)<=mapBox.width*(panned.a-1)/2+2);assert(Math.abs(panned.f)<=mapBox.height*(panned.a-1)/2+2);
  assert.deepEqual(await page.evaluate(()=>[window.scrollX,window.scrollY]),scrollBefore,'pan does not move the page');
  await page.mouse.move(x,y);await page.mouse.wheel(0,-300);await pause(40);assert.deepEqual(await page.evaluate(()=>[window.scrollX,window.scrollY]),scrollBefore,'wheel zoom does not scroll the page');
  await button('Fit map').click();const fitted=await matrix(page);assert(Math.abs(fitted.a-1)<.01&&Math.abs(fitted.e)<.01&&Math.abs(fitted.f)<.01,'Fit restores the bounded map transform');
  await button('Reset map and selection').click();

  await button('New').click();await page.getByTestId('board-game-dialog').waitFor();for(let count=2;count<=8;count+=1)assert(await button(`${count} seats`).isVisible());
  await page.getByRole('radio',{name:'Ringlands',exact:true}).click();await button('8 seats').click();assert.equal(await page.getByText(/^Seat [1-8]$/).count(),8);
  await page.getByTestId('board-game-dialog').screenshot({path:path.join(beforeDir,`setup-component-${viewport.name}.png`)});await button('Cancel').click();
  await page.screenshot({path:path.join(beforeDir,`after-full-${viewport.name}.png`)});await page.getByTestId('capture-map').screenshot({path:path.join(beforeDir,`after-component-${viewport.name}.png`)});
  await button('All games').click();await button('Play Capture the Globe').waitFor();
  return{viewport:viewport.name,territories:48,touch:true,pinch:true,pan:true,wheel:true,fit:true,setupSeats:[2,8],renderer:'chromium-headless-software',screenshots:{before:true,after:true,component:true}};
};
