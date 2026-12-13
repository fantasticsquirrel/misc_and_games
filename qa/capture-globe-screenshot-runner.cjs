const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {PNG}=require('pngjs');
const smoke=require('./capture-globe-smoke.cjs');
const {clickCaptureControl}=require('./capture-control-helpers.cjs');
const fixture=require('./fixtures/capture-globe-lifecycle.cjs');

const root=path.resolve(__dirname,'..'),webRoot=path.join(root,'mobile','dist-web');
const output=path.resolve(process.env.GAME_HUB_EVIDENCE||'evidence/tablet');
const url=process.env.GAME_HUB_URL||'http://127.0.0.1:8127';
const sizes=[{name:'phone',width:320,height:640},{name:'tablet',width:1024,height:768}];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{fs.mkdirSync(output,{recursive:true});let server;
  if(!process.env.GAME_HUB_URL){server=spawn('python3',['-m','http.server','8127','--bind','127.0.0.1','--directory',webRoot],{stdio:'ignore'});let ready=false;for(let attempt=0;attempt<50;attempt+=1){if(server.exitCode!==null)throw Error('Loopback preview exited before readiness');try{if((await fetch(url)).ok){ready=true;break;}}catch{}await pause(100);}assert(ready,'Exact-loopback preview readiness failed');}
  const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}),args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});const results=[];
  try{for(const viewport of sizes){const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height}}),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    page.on('response',response=>{if(response.status()>=400)errors.push(`HTTP ${response.status()} ${response.url()}`);});
    await page.goto(url);await page.getByRole('button',{name:'Play Capture the Globe',exact:true}).waitFor();const result=await smoke(page,viewport,output);
    await page.evaluate(save=>localStorage.setItem('little-game-hub:v1',JSON.stringify(save)),fixture.cardArtSave());await page.reload();
    await page.getByRole('button',{name:'Continue Capture the Globe',exact:true}).click();await page.getByRole('heading',{name:'Pass to Player 1',exact:true}).waitFor();
    await page.getByRole('button',{name:'Reveal Player 1 turn',exact:true}).click();await clickCaptureControl(page,'Cards');
    const cards=page.getByTestId('capture-action-sheet');await cards.waitFor();for(const symbol of ['chevron','diamond','circle','wild'])assert.equal(await cards.getByTestId(`capture-card-art-${symbol}`).count(),1,`${symbol} card art renders`);
    const cardBox=await cards.boundingBox();assert(cardBox,'card dialog is visible for screenshot');const cardFull=path.join(output,'capture-globe',`card-art-full-${viewport.name}.png`),cardTarget=path.join(output,'capture-globe',`card-art-${viewport.name}.png`);await page.screenshot({path:cardFull,timeout:120000});const image=PNG.sync.read(fs.readFileSync(cardFull)),left=Math.max(0,Math.floor(cardBox.x)),top=Math.max(0,Math.floor(cardBox.y)),right=Math.min(image.width,Math.ceil(cardBox.x+cardBox.width)),bottom=Math.min(image.height,Math.ceil(cardBox.y+cardBox.height)),cropped=new PNG({width:right-left,height:bottom-top});PNG.bitblt(image,cropped,left,top,cropped.width,cropped.height,0,0);fs.writeFileSync(cardTarget,PNG.sync.write(cropped));
    assert.deepEqual(errors,[],`browser errors at ${viewport.name}`);results.push({...result,cardArt:true,errors});await context.close();}
    fs.writeFileSync(path.join(output,'capture-globe-results.json'),JSON.stringify(results,null,2));process.stdout.write(`${JSON.stringify({passed:results.length,output,results},null,2)}\n`);
  }finally{await browser.close();server?.kill('SIGTERM');}
})().catch(error=>{console.error(error);process.exitCode=1;});
