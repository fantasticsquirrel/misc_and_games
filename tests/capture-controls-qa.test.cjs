const assert=require('node:assert/strict');
const test=require('node:test');
const {clickCaptureControl,closeCaptureReadingControls,captureControl,dismissCaptureTurnNotice}=require('../qa/capture-control-helpers.cjs');

function pageFixture(panels,initial=null){
  let current=initial;const clicks=[];
  const labels=()=>current?['Close',...(panels[current]??[])]:['Menu','Turn actions','Map controls','Play Capture the Globe'];
  const page={getByRole(role,{name}){
    const matching=()=>{const values=role==='heading'?(current?[current]:[]):labels();return values.find(value=>typeof name==='string'?value===name:name.test(value));};
    return{async isVisible(){return!!matching();},async waitFor(){assert(matching(),`missing expected control: ${name}`);},async click(){const label=matching();assert(label,`cannot click hidden control: ${name}`);clicks.push(label);
      if(label==='Close')current=null;else if(label==='Menu')current='Match menu';else if(label==='Turn actions')current='Turn actions';else if(label==='Map controls')current='Map controls';else if(label==='Cards · 3')current='Territory cards';
    }};
  }};
  return{page,clicks,panel:()=>current};
}

test('landscape New goes through Menu with real clicks',async()=>{
  const h=pageFixture({'Match menu':['New']});await clickCaptureControl(h.page,'New');assert.deepEqual(h.clicks,['Menu','New']);
});
test('landscape cards use the authoritative count in Turn actions when absent from Menu',async()=>{
  const h=pageFixture({'Match menu':['Help'],'Turn actions':['Cards · 3']});await clickCaptureControl(h.page,'Cards');
  assert.deepEqual(h.clicks,['Menu','Close','Turn actions','Cards · 3']);
});
test('map controls may close before opening a turn action, but confirmations never auto-close',async()=>{
  const h=pageFixture({'Map controls':['Zoom in'],'Turn actions':['Deploy troops']},'Map controls');
  await clickCaptureControl(h.page,'Deploy troops');assert.deepEqual(h.clicks,['Close','Turn actions','Deploy troops']);
  const confirmation=pageFixture({'Deploy troops':['Confirm 3 troops']},'Deploy troops');await closeCaptureReadingControls(confirmation.page);
  assert.equal(confirmation.panel(),'Deploy troops');assert.deepEqual(confirmation.clicks,[]);
});
test('missing or renamed unknown actions fail rather than accepting a different move',async()=>{
  const h=pageFixture({'Match menu':['Help']});await assert.rejects(captureControl(h.page,'Bogus action'),/missing expected control/);assert.deepEqual(h.clicks,[]);
});
test('portrait/direct controls do not open unnecessary menus',async()=>{
  const h=pageFixture({});await clickCaptureControl(h.page,'Play Capture the Globe');assert.deepEqual(h.clicks,['Play Capture the Globe']);
});

test('only the recurring Your turn notice is dismissed with Okay',async()=>{
  const notice=pageFixture({'Your turn':['Okay']},'Your turn');await dismissCaptureTurnNotice(notice.page);assert.deepEqual(notice.clicks,['Okay']);
  const other=pageFixture({'Confirm move':['Okay']},'Confirm move');await dismissCaptureTurnNotice(other.page);assert.deepEqual(other.clicks,[]);
});
