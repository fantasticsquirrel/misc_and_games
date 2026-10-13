const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const smoke=require('./capture-globe-smoke.cjs');
const fixture=require('./fixtures/capture-globe-lifecycle.cjs');

const root=path.resolve(__dirname,'..'),webRoot=path.join(root,'mobile','dist-web');
const output=path.resolve(process.env.GAME_HUB_EVIDENCE||'evidence/tablet');
const sizes=[{name:'phone',width:320,height:640},{name:'tablet',width:1024,height:768}];
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.ico':'image/x-icon','.png':'image/png'};

(async()=>{fs.mkdirSync(output,{recursive:true});const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});const results=[];
  try{for(const viewport of sizes){const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height}}),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://capture.local/**',async route=>{const url=new URL(route.request().url()),relative=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname).replace(/^\/+/,''),file=path.resolve(webRoot,relative);
      if(!file.startsWith(`${webRoot}${path.sep}`)||!fs.existsSync(file)||!fs.statSync(file).isFile()){await route.fulfill({status:404,body:'not found'});return;}
      await route.fulfill({status:200,contentType:mime[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
    });
    await page.goto('http://capture.local/');await page.getByRole('button',{name:'Play Capture the Globe',exact:true}).waitFor();const result=await smoke(page,viewport,output);
    await page.evaluate(save=>localStorage.setItem('little-game-hub:v1',JSON.stringify(save)),fixture.cardArtSave());await page.reload();
    await page.getByRole('button',{name:'Play Capture the Globe',exact:true}).click();await page.getByRole('heading',{name:'Pass to Seat 1',exact:true}).waitFor();
    await page.getByRole('button',{name:'Reveal Seat 1 turn',exact:true}).click();await page.getByRole('button',{name:'Cards',exact:true}).click();
    const cards=page.getByTestId('board-game-dialog');await cards.waitFor();for(const symbol of ['chevron','diamond','circle','wild'])assert.equal(await cards.getByTestId(`capture-card-art-${symbol}`).count(),1,`${symbol} card art renders`);
    await cards.screenshot({path:path.join(output,'capture-globe',`card-art-${viewport.name}.png`)});
    assert.deepEqual(errors,[],`browser errors at ${viewport.name}`);results.push({...result,cardArt:true,errors});await context.close();}
    fs.writeFileSync(path.join(output,'capture-globe-results.json'),JSON.stringify(results,null,2));process.stdout.write(`${JSON.stringify({passed:results.length,output,results},null,2)}\n`);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
