const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const levels=['1 · Beginner','2 · Easy','3 · Medium','4 · Hard','5 · Expert'];

module.exports=async function boardAiSmoke(page,viewport,output,gameFits){
  // Earlier mode journeys deliberately pause Playwright's context-wide clock.
  // Copy only saved game data into an independent context with real time/RNG.
  const url=page.url();
  const context=await page.context().browser().newContext({viewport:page.viewportSize(),storageState:await page.context().storageState()});
  try{
  page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)errors.push(`HTTP ${r.status()} ${r.url()}`);});
  await page.goto(url);await page.getByRole('button',{name:'Continue Chess',exact:true}).waitFor();
  const button=name=>page.getByRole('button',{name,exact:true});
  const radio=name=>page.getByRole('radio',{name,exact:true});
  const status=()=>page.getByTestId('board-game-status').innerText();
  const labels=game=>page.locator(`[data-testid^="${game}-square-"]`).evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.dataset.testid,n.getAttribute('aria-label').split(', ').slice(0,2).join(', ')])));
  const square=(game,id)=>page.getByTestId(`${game}-square-${id}`);
  const move=async(game,from,to)=>{await square(game,from).click();await square(game,to).click();};
  const waitHuman=side=>page.waitForFunction(side=>document.querySelector('[data-testid="board-game-status"]').textContent.includes(`${side} to move`),side,{timeout:5000});
  const unrelated=raw=>{const{sessions={},...data}=JSON.parse(raw);const{chess,checkers,...others}=sessions;return{...data,sessions:others};};
  const savedBefore=unrelated(await page.evaluate(()=>localStorage.getItem('little-game-hub:v1')));
  const results=[];
  // The entire matrix uses the installed export offline, not an AI network service.
  await context.setOffline(true);
    for(const [game,title,first,second,from,to,otherFrom,otherTo] of [
      ['chess','Chess','White','Black','d2','d3','e7','e5'],
      ['checkers','Checkers','Black','Red','c3','d4','b6','a5'],
    ]){
      await button(`Continue ${title}`).click();
      await button('New game').click();await button('Play locally').click();await radio('Two players').click();await button('Start new game').click();
      await page.getByTestId('board-game-dialog').waitFor({state:'hidden'});
      const opening=await labels(game);
      for(const [index,level] of levels.entries())for(const human of [first,second]){
        await button('New game').click();await button('Play locally').click();await radio('Play computer').click();await radio(level).click();await radio(`Play ${human}`).click();
        assert.equal(await radio(level).getAttribute('aria-checked'),'true');
        assert.equal(await radio(`Play ${human}`).getAttribute('aria-checked'),'true');
        for(const control of [radio(level),radio(`Play ${human}`),button('Start new game'),button('Cancel')]){
          await control.scrollIntoViewIfNeeded();const b=await control.boundingBox();
          assert(b&&b.height>=47.5&&b.width>=47.5&&b.y>=-1&&b.y+b.height<=viewport.height+1,'setup control reachable at full touch size');
        }
        if(index===4&&human===first)await page.screenshot({path:path.join(output,`${game}-ai-setup-${viewport.name}.png`)});
        await button('Start new game').click();await page.getByTestId('board-game-dialog').waitFor({state:'hidden'});
        await waitHuman(human);
        const before=await labels(game);
        if(human===first)assert.deepEqual(before,opening,'human-first setup starts fresh');
        else assert.notDeepEqual(before,opening,'computer has really opened from the first side');
        assert.equal(await button('Undo').count(),0,'turn undo is unavailable');
        const order=await page.locator(`[data-testid^="${game}-square-"]`).evaluateAll(nodes=>nodes.map(n=>n.dataset.testid));
        assert.equal(order[0],`${game}-square-${human===first?'a8':'h1'}`,'orientation follows chosen human side');
        await page.evaluate(()=>{
          window.__boardAiTiming={start:performance.now(),last:null,maxFrameGap:0,frames:0,active:true};
          const frame=t=>{const s=window.__boardAiTiming;if(!s.active)return;if(s.last!==null)s.maxFrameGap=Math.max(s.maxFrameGap,t-s.last);s.last=t;s.frames++;requestAnimationFrame(frame);};requestAnimationFrame(frame);
        });
        await move(game,human===first?from:otherFrom,human===first?to:otherTo);
        await waitHuman(human);
        const timing=await page.evaluate(()=>{const s=window.__boardAiTiming;s.active=false;return {elapsedMs:performance.now()-s.start,maxFrameGapMs:s.maxFrameGap,frames:s.frames};});
        assert(timing.elapsedMs<=6000,`${game} level ${index+1} reply exceeded the browser elapsed-time gate`);
        const after=await labels(game);
        assert.notDeepEqual(after,before,'real human move and computer response changed the board');
        const computer=human===first?second:first;
        const pieces=board=>Object.entries(board).filter(([,label])=>label.includes(computer));
        assert.notDeepEqual(pieces(after),pieces(before),'computer-side pieces really moved');
        assert.match(await status(),new RegExp(level.split(' · ')[1]));
        assert.equal(await square(game,human===first?from:otherFrom).isDisabled(),false,'human input is restored');
        await gameFits(page,`${game}-board`,viewport);
        if(index===4)await page.screenshot({path:path.join(output,`${game}-ai-${human.toLowerCase()}-${viewport.name}.png`)});
        assert.equal(await button('Undo').count(),0,'human moves and computer replies cannot be undone');
        assert.deepEqual(await labels(game),after,'completed turns remain committed');
        results.push({game,viewport:viewport.name,level:index+1,human,passed:true,offline:true,reply:true,noUndo:true,...timing});
        fs.writeFileSync(path.join(output,`board-ai-${viewport.name}.json`),JSON.stringify(results,null,2));
      }
      const savedAi=await labels(game);
      await button('All games').click();await button(`Continue ${title}`).click();
      assert.deepEqual(await labels(game),savedAi,'leaving an AI board saves the position');
      assert.match(await status(),/Computer.*Expert/,'AI opponent and level survive exit');
      // Start an Expert reply, then cancel via confirmed New game while it owns input.
      await button('New game').click();await button('Play locally').click();await radio('Play computer').click();await radio(levels[4]).click();await radio(`Play ${first}`).click();await button('Start new game').click();
      await page.getByTestId('board-game-dialog').waitFor({state:'hidden'});
      await button('New game').click();await button('Play locally').click();await radio('Two players').click();await button('Cancel').click();
      await page.getByTestId('board-game-dialog').waitFor({state:'hidden'});
      assert.deepEqual(await labels(game),opening,'cancelled setup keeps the human-turn position');
      assert.match(await status(),new RegExp(`${first} to move.*Computer.*Expert`));
      await button('How to play').click();await button('Close').click();await page.getByTestId('board-game-dialog').waitFor({state:'hidden'});
      assert.doesNotMatch(await status(),/paused/i,'closing human-turn Help must not latch pause');
      assert.equal(await square(game,from).isDisabled(),false);
      await move(game,from,to);
      assert.match(await status(),/Computer thinking/);
      assert.equal(await square(game,otherFrom).isDisabled(),true);
      assert.equal(await button('Undo').count(),0,'no undo during computer thinking');
      await page.screenshot({path:path.join(output,`${game}-ai-thinking-${viewport.name}.png`)});
      await button('New game').click();await button('Play locally').click();await radio('Two players').click();await button('Start new game').click();
      await page.getByTestId('board-game-dialog').waitFor({state:'hidden'});
      await page.waitForTimeout(250);assert.deepEqual(await labels(game),opening,'cancelled search cannot change the new match');
      await move(game,from,to);
      assert.match(await status(),new RegExp(`${second} to move`));assert.doesNotMatch(await status(),/Computer/);
      const savedHuman=await labels(game);
      await button('All games').click();await button(`Continue ${title}`).click();
      assert.deepEqual(await labels(game),savedHuman,'leaving a progressed board preserves the session');
      assert.doesNotMatch(await status(),/Computer/,'pass-and-play setup survives exit');await button('All games').click();
    }
    assert.equal(new Set(results.map(r=>`${r.game}:${r.level}:${r.human}`)).size,20);
    assert.deepEqual(unrelated(await page.evaluate(()=>localStorage.getItem('little-game-hub:v1'))),savedBefore,'AI saves never change unrelated saved data');
    assert.deepEqual(errors,[],'no browser errors in the independent AI context');
    return results;
  }finally{await context.close();}
};
