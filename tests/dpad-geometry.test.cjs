const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
// Exercise the actual smoke-runner function without launching its full IIFE/browser.
const source=fs.readFileSync(path.join(__dirname,'../qa/tablet-smoke.cjs'),'utf8');
const code=source.slice(source.indexOf('async function assertPad('),source.indexOf('async function gameFits(')).trim();
const assertPad=vm.runInNewContext('('+code+')',{assert});
const cross={up:{x:54,y:0,width:48,height:48},left:{x:0,y:54,width:48,height:48},right:{x:108,y:54,width:48,height:48},down:{x:54,y:108,width:48,height:48}};
function pageFor(boxes,drift=false){
 let frame=0;
 const rect=d=>boxes[d]&&({...boxes[d],x:boxes[d].x+frame*17,y:boxes[d].y+frame*13});
 const document={querySelector(selector){const d=selector.match(/Move (up|left|right|down)/)[1];return boxes[d]?{getBoundingClientRect:()=>rect(d)}:null;}};
 return {getByRole(_,{name}){const d=name.slice(5);return {async count(){return boxes[d]?1:0;},async boundingBox(){const result=rect(d);if(drift)frame++;return result;}};},async evaluate(fn){return vm.runInNewContext('('+fn.toString()+')()',{document});}};
}
test('valid cross remains valid when the whole pad moves between remote reads',async()=>{await assertPad(pageFor(cross,true));});
test('horizontal arms remain valid when their parent moves between remote reads',async()=>{await assertPad(pageFor({left:cross.left,right:cross.right},true));});
test('same-frame non-cross placement is still rejected',async()=>{await assert.rejects(assertPad(pageFor({...cross,up:{...cross.up,x:0}})),/spatial cross/);});
test('same-frame missing center gap is still rejected',async()=>{await assert.rejects(assertPad(pageFor({...cross,right:{...cross.right,x:50}})),/center gap/);});
test('undersized targets are still rejected',async()=>{await assert.rejects(assertPad(pageFor({...cross,left:{...cross.left,width:40}})),/targets/);});
test('terminal screen without a pad remains allowed',async()=>{await assertPad(pageFor({}));});
