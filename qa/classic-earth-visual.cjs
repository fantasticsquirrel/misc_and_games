const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'evidence/classic-earth');fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,headless:true,chromiumSandbox:true,args:['--disable-dev-shm-usage']});try{
 for(const [name,width,height] of [['desktop',1366,900],['phone',360,800],['small-phone',320,640]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:true}),p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('http://capture.local/**',route=>{const pathname=new URL(route.request().url()).pathname,file=path.join(root,'mobile/dist-web',pathname==='/'?'index.html':pathname);return fs.existsSync(file)?route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.js')?'text/javascript':'text/html'}):route.fulfill({status:404,body:''});});
  await p.goto('http://capture.local/');await p.getByRole('button',{name:'Play Capture the Globe',exact:true}).click();await p.getByTestId('capture-map').waitFor();
  assert.equal(await p.locator('[role=button][data-testid^="territory-"]').count(),42);
  assert.equal(await p.locator('[data-testid^="capture-route-"]').count(),25);
  const wrap=await p.getByTestId('capture-route-alaska:kamchatka').getAttribute('d');assert.equal((wrap.match(/M/g)||[]).length,2);assert(wrap.includes('M1000'));
  await p.screenshot({path:path.join(out,`${name}-owners-fit.png`)});
  await p.getByRole('button',{name:'Regions view',exact:true}).click();await p.getByRole('button',{name:'Larger map labels',exact:true}).click();
  await p.screenshot({path:path.join(out,`${name}-continents-fit.png`)});
  const map=await p.getByTestId('capture-map').boundingBox();await p.mouse.move(map.x+map.width*.57,map.y+map.height*.40);await p.mouse.wheel(0,-300);await p.waitForTimeout(100);
  for(let i=0;i<4;i++)await p.getByRole('button',{name:'Zoom in',exact:true}).click();
  await p.screenshot({path:path.join(out,`${name}-labels-zoom.png`)});
  await p.getByRole('button',{name:'Fit map',exact:true}).click();assert.deepEqual(errors,[]);
  console.log(JSON.stringify({name,territories:42,waterRoutes:25,wrapSegments:2,errors}));await context.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
