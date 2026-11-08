const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root=path.resolve(__dirname,'..');
const text=p=>fs.readFileSync(path.join(root,p),'utf8');
test('board-game journeys are wired into the existing CI browser runner',()=>{
  const runner=text('qa/tablet-smoke.cjs');
  assert.match(runner,/require\('\.\/board-games-smoke\.cjs'\)/);
  assert.match(runner,/await boardGamesSmoke\(page,viewport,output,gameFits\)/);
  assert.match(runner,/require\('\.\/board-ai-smoke\.cjs'\)/);
  assert.match(runner,/await boardAiSmoke\(page,viewport,output,gameFits\)/);
  assert.match(runner,/boardGames,boardAi,captureGlobe,sessions,errors/);
  assert.match(runner,/await sessionsSmoke\(page,viewport,output\)/);
  assert.match(runner,/require\('\.\/capture-globe-smoke\.cjs'\)/);
  assert.match(runner,/await captureGlobeSmoke\(page,viewport,output\)/);
  const sessions=text('qa/sessions-smoke.cjs');
  for(const id of ['2048','snake','breakout','kaleidrift','chess','checkers','capture-globe','battleship']) assert.ok(sessions.includes(`'${id}'`));
  for(const lifecycle of ['All games','mounted reload','page close/new page','browser visibility']) assert.ok(sessions.includes(`'${lifecycle}'`));
  assert.match(sessions,/context\.close\(\)/);
});
test('Capture browser journey measures distinct contacts, bounded transforms, and before/after full plus component screenshots',()=>{
  const source=text('qa/capture-globe-smoke.cjs');
  const runner=text('qa/capture-globe-screenshot-runner.cjs');
  const map=text('mobile/src/games/capture-globe/GlobeMap.tsx');
  for(const evidence of ['touchStart','touchMove','touchEnd','Fit map','before-full-','before-component-','after-full-','after-component-'])assert.ok(source.includes(evidence));
  assert.match(source,/pinch never accepts a territory tap/);assert.match(source,/pan does not move the page/);assert.match(source,/renderer:'chromium-headless-software'/);
  assert.match(map,/<G testID="capture-map-camera" transform=\{\[projection.scale,0,0,projection.scale,projection.x,projection.y\]\}/,'map camera is applied inside the SVG renderer');
  assert.doesNotMatch(map,/<View testID="capture-map-canvas"[^\n]*transform:/,'native parent must not magnify a cached map bitmap');
  assert.match(source,/page\.getByTestId\('capture-map-camera'\)\.evaluate/,'camera evidence reads the actual SVG group directly');
  assert.match(source,/node\.transform\.baseVal\.consolidate\(\)\?\.matrix/,'browser evidence uses the rendered SVG matrix');
  assert.match(source,/normalizeCaptureCamera/,'projection is normalized using fitted geography, not CSS View scaling');
  assert.doesNotMatch(source,/\[data-testid="capture-map"\] > div/,'transform evidence does not depend on child order');
  assert.match(source,/pinched\.a>1&&pinched\.a<=3\.2/,'pinch proof requires actual bounded scale growth');
  assert.equal(source.match(/newCDPSession/g)?.length,1,'one CDP session owns every touch event in the smoke');
  assert.match(source,/finally\{await cdp\.detach\(\);\}/,'the smoke always detaches its retained CDP session');
  assert.match(source,/elementFromPoint/,'coordinate selection rejects territory targets hidden by overlapping peers');
  assert.match(source,/capture-selected-marker-halo/,'selection proof uses the actual visible halo independent of map palette');
  assert.match(source,/assert\.deepEqual\(await visiblySelectedTerritories\(page\),\[ownedHit\.testId\]/,'the touch must visibly select its exact territory');
  assert.match(source,/beforeTap,'selection does not deploy before confirmation'/,'selection never commits troops');
  assert.match(source,/deploying>0&&await deployControl\.isEnabled\(\)/,'the amount picker enables an explicit valid confirmation');
  assert.match(source,/expected:beforeTap\+deploying/,'confirmed deployment adds exactly the chosen troop count');
  assert.doesNotMatch(source,/getAttribute\('aria-selected'\)/,'the web smoke does not wait on native-only accessibilityState forwarding');
  assert.match(source,/Math\.hypot\(panned\.e-pinched\.e,panned\.f-pinched\.f\)>5/,'pan proof requires a real translation change');
  assert.match(source,/pinch release leaves every territory unselected/);assert.match(source,/pan release leaves every territory unselected/);
  assert.match(runner,/for\(const symbol of \['chevron','diamond','circle','wild'\]\).*capture-card-art-\$\{symbol\}/,'the browser proof requires every card-art symbol');
  assert.match(runner,/card-art-\$\{viewport\.name\}\.png/,'the exported-app runner captures card art at phone and tablet sizes');
});
test('Capture browser territory collections include only interactive controls',()=>{
  for(const file of ['qa/capture-globe-smoke.cjs','qa/sessions-smoke.cjs']){
    const source=text(file);
    assert.match(source,/const territorySelector='\[role="button"\]\[data-testid\^="territory-"\]'/,file);
    assert.doesNotMatch(source,/(?<!\[role="button"\])\[data-testid\^="territory-"\]/,file);
  }
});
test('Capture persistence journey selects without saving, then explicitly confirms deployment',()=>{
  const source=text('qa/sessions-smoke.cjs'),start=source.indexOf("}else if(id==='capture-globe'){"),end=source.indexOf('}else{',start+1),journey=source.slice(start,end);
  assert(start>=0&&end>start,'Capture has a dedicated persistence journey');
  assert.match(journey,/const beforeSelection=await session\(\)/);
  assert.match(journey,/await owned\.press\('Enter'\)/,'selection uses explicit keyboard activation instead of an obscured coordinate');
  assert.doesNotMatch(journey,/force:true/,'selection never forces a click through an overlapping peer');
  assert.match(journey,/assert\.deepEqual\(await session\(\),beforeSelection,'Capture territory selection is UI-only'\)/);
  assert.match(journey,/await confirm\.click\(\)/,'the journey explicitly confirms the amount picker');
  assert.match(journey,/state\?\.state\?\.reinforcements===0/,'the journey waits for the confirmed deployment to persist');
  assert(journey.indexOf("owned.press('Enter')")<journey.indexOf('confirm.click()'),'selection precedes confirmation');
});
test('both board cards advertise the five-level computer and two-player modes',()=>{
  const registry=text('mobile/src/games/registry.ts');
  for(const id of ['chess','checkers']) assert.match(registry,new RegExp(`id: '${id}'.*description: 'Computer · 5 levels · 2 players'.*showBest: false`));
  const readme=text('README.md');
  for(const level of ['Beginner','Easy','Medium','Hard','Expert']) assert.ok(readme.includes(level));
  assert.doesNotMatch(readme,/No AI opponent/);
});
test('AI browser checks isolate the clock and close their context on startup failure',async()=>{
  const smoke=require('../qa/board-ai-smoke.cjs');
  const saved={cookies:[],origins:[{origin:'http://localhost',localStorage:[{name:'save',value:'preserved'}]}]};
  const startupFailure=new Error('isolated page startup failed');let options;let closed=0;
  const isolated={newPage:async()=>{throw startupFailure},close:async()=>{closed++}};
  const owner={storageState:async()=>saved,browser:()=>({newContext:async value=>{options=value;return isolated}})};
  const page={url:()=> 'http://localhost/',viewportSize:()=>({width:640,height:272}),context:()=>owner,evaluate:async()=>{throw new Error('parent clock was reused')}};
  await assert.rejects(()=>smoke(page,{},'/tmp',()=>{}),error=>error===startupFailure);
  assert.deepEqual(options,{viewport:{width:640,height:272},storageState:saved});
  assert.equal(closed,1);
});

test('both browser journeys enforce absent Undo and report noUndo evidence',()=>{
  for(const file of ['qa/board-games-smoke.cjs','qa/board-ai-smoke.cjs']) {
    const source=text(file);
    assert.doesNotMatch(source,/button\('Undo'\)\.(?:click|isDisabled)/,file);
    assert.match(source,/button\('Undo'\)\.count\(\),0/,file);
    assert.match(source,/noUndo:true/,file);
  }
});

test('chess dependency is exact-pinned and its complete license accompanies the source',()=>{
  const mobile=JSON.parse(text('mobile/package.json'));
  const shared=JSON.parse(text('packages/game-chess/package.json'));
  assert.equal(mobile.dependencies['chess.js'],'1.4.0');
  assert.equal(shared.dependencies['chess.js'],'1.4.0');
  assert.ok(text('THIRD_PARTY_NOTICES.md').includes(text('node_modules/chess.js/LICENSE').trim()));
});

test('offline Expert reply timing gate runs without JIT and with delayed slices',()=>{
  const {spawnSync}=require('node:child_process');
  const run=spawnSync(process.execPath,['--jitless',path.join(root,'qa/board-ai-timing.cjs')],{cwd:root,encoding:'utf8',timeout:30000});
  assert.equal(run.status,0,run.stderr || run.stdout);
  const evidence=JSON.parse(run.stdout);
  assert.equal(evidence.jitless,true);
  assert.equal(evidence.timerDelayMs,16);
  assert.equal(evidence.results.length,4);
  assert.equal(new Set(evidence.results.map(r=>`${r.game}:${r.side}`)).size,4);
  for(const r of evidence.results){
    assert.equal(r.legal,true);assert.equal(r.level,5);
    assert(r.elapsedMs>0 && r.elapsedMs<=4000);
  }
});

test('AI browser regression uses the reported d3 opening and bounds reply waiting',()=>{
  const source=text('qa/board-ai-smoke.cjs');
  assert.match(source,/'chess','Chess','White','Black','d2','d3'/);
  assert.match(source,/timeout:5000/);
  assert.match(source,/timing.elapsedMs\s*<=\s*6000/);
});

test('SVG browser camera normalization preserves zoom and pan for letterboxed maps',()=>{
 const {normalizeCaptureCamera}=require('../qa/capture-map-camera.cjs');
 for(const [viewportWidth,viewportHeight,mapWidth,mapHeight] of [[812,375,1000,620],[375,812,1000,620],[1000,620,1000,620]])for(const zoom of [1,1.44,3.2,6])for(const [x,y] of [[0,0],[40,-27]]){
   const fit=Math.min(viewportWidth/mapWidth,viewportHeight/mapHeight),a=fit*zoom;
   const actual=normalizeCaptureCamera({a,d:a,e:viewportWidth/2+x-mapWidth*a/2,f:viewportHeight/2+y-mapHeight*a/2,viewportWidth,viewportHeight,projectedWidth:mapWidth*a,projectedHeight:mapHeight*a});
   assert(Math.abs(actual.a-zoom)<1e-9);assert(Math.abs(actual.d-zoom)<1e-9);assert(Math.abs(actual.e-x)<1e-9);assert(Math.abs(actual.f-y)<1e-9);
 }
});

test('Capture browser checks isolate the clock and close their context on startup failure',async()=>{
  const smoke=require('../qa/capture-globe-smoke.cjs');
  const saved={cookies:[],origins:[{origin:'http://localhost',localStorage:[{name:'save',value:'preserved'}]}]};
  const startupFailure=new Error('isolated Capture startup failed');let options;let closed=0;
  const isolated={newPage:async()=>{throw startupFailure},close:async()=>{closed++;}};
  const owner={storageState:async()=>saved,browser:()=>({newContext:async value=>{options=value;return isolated;}})};
  const page={url:()=> 'http://localhost/',viewportSize:()=>({width:1280,height:800}),context:()=>owner,evaluate:async()=>{throw new Error('parent clock was reused');}};
  await assert.rejects(()=>smoke(page,{name:'landscape'},'/tmp'),error=>error===startupFailure);
  assert.deepEqual(options,{viewport:{width:1280,height:800},storageState:saved});assert.equal(closed,1);
  const source=text('qa/capture-globe-smoke.cjs');
  assert.match(source,/svg\?\.viewBox\.baseVal\.width>200/,'map readiness waits for measured SVG viewport, not just DOM mounting');
  assert.match(source,/box\.x>=-1&&box\.y>=-1/,'full-size hit-target viewport bounds remain enforced');
});
