// Shared real-click navigation for portrait controls and landscape popups.
// Only known reading panels may be closed automatically. Move confirmations,
// setup, private handoff, and resign dialogs are never silently dismissed.
const button=(page,name)=>page.getByRole('button',{name,exact:typeof name==='string'});
const visible=locator=>locator.isVisible();
async function closeCaptureReadingControls(page){
  for(const title of ['Match menu','Turn actions','View options','Map controls']){
    if(await visible(page.getByRole('heading',{name:title,exact:true}))){await button(page,'Close').click();return;}
  }
}
async function dismissCaptureTurnNotice(page){
  if(!await visible(page.getByRole('heading',{name:'Your turn',exact:true})))return;
  const notice=button(page,'Okay');if(await visible(notice))await notice.click();
}
async function showCaptureActions(page){
  await dismissCaptureTurnNotice(page);
  if(await visible(page.getByRole('heading',{name:'Turn actions',exact:true})))return;
  await closeCaptureReadingControls(page);
  if(await visible(button(page,'Turn actions')))await button(page,'Turn actions').click();
}
async function captureControl(page,name){
  await dismissCaptureTurnNotice(page);
  const resolveTarget=async()=>{const exact=button(page,name);return name==='Cards'&&!await visible(exact)?button(page,/^Cards · \d+$/):exact;};
  let target=await resolveTarget();if(await visible(target))return target;
  const sample=typeof name==='string'?name:name.source;
  const map=/^(Zoom in|Zoom out|Fit map|Reset map and selection|Ownership view|Regions view)$/.test(sample);
  const cards=/^Cards(?: · \d+)?$/.test(sample);
  const menu=/^(New|Help|All games|Refresh|Share room code|Match details|Leave match screen|Back to offline game)$/.test(sample);
  const action=/^(Deploy troops|Deploy all here|Choose amount|Finish attacks|End turn|Resume computer|Retry computer turn|Review trades|Trade required|Choose occupation|Offer rematch|Accept rematch|Open rematch|Decline rematch)/.test(sample.replace(/^\^/,''));
  const routes=map?['Map controls']:cards?['Menu','Turn actions']:menu?['Menu']:action?['Turn actions']:[];
  for(const route of routes){
    await closeCaptureReadingControls(page);
    const trigger=button(page,route);if(!await visible(trigger))continue;
    await trigger.click();
    target=await resolveTarget();
    if(name==='Leave match screen'&&!await visible(target))target=button(page,'Back to offline game');
    if(await visible(target))return target;
  }
  await target.waitFor({state:'visible'});return target;
}
async function clickCaptureControl(page,name){await(await captureControl(page,name)).click();}
module.exports={captureControl,clickCaptureControl,closeCaptureReadingControls,showCaptureActions,dismissCaptureTurnNotice};
