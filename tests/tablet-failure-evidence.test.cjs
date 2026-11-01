const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../qa/tablet-smoke.cjs'),'utf8');
const helper = source.slice(source.indexOf('async function recordFailureEvidence('), source.indexOf('async function move2048('));

function fixture(t, fileSystem=fs) {
  const output = fs.mkdtempSync(path.join(os.tmpdir(),'tablet-failure-evidence-'));
  t.after(()=>fs.rmSync(output,{recursive:true,force:true}));
  const messages=[];
  const record=vm.runInNewContext(`${helper}\nrecordFailureEvidence`,{fs:fileSystem,path,output,url:'http://fixture.test',console:{error:(...args)=>messages.push(args)}});
  return {record,output,messages};
}

test('tablet failure evidence includes page, browser and failed request context before cleanup',async t=>{
  const {record,output,messages}=fixture(t);
  const page={url:()=> 'http://fixture.test/loaded',locator:()=>({innerText:async()=> 'Visible failing page'}),screenshot:async options=>fs.writeFileSync(options.path,'fixture screenshot')};
  await record({page,viewport:{name:'phone',width:320,height:640},errors:['runtime error'],requestFailures:[{url:'/bundle.js',failure:'connection refused'}],error:new Error('original smoke failure')});
  const result=JSON.parse(fs.readFileSync(path.join(output,'failure.json'),'utf8'));
  assert.equal(result.url,'http://fixture.test/loaded');
  assert.equal(result.body,'Visible failing page');
  assert.equal(result.screenshot,'failure-phone.png');
  assert.equal(fs.existsSync(path.join(output,result.screenshot)),true);
  assert.match(result.failure,/original smoke failure/);
  assert.deepEqual(result.errors,['runtime error']);
  assert.equal(result.requestFailures[0].failure,'connection refused');
  assert(messages.length>0);
});

test('closed page and unwritable evidence cannot replace the original failure',async t=>{
  const {record,messages}=fixture(t,{writeFileSync:()=>{throw new Error('disk unavailable');}});
  const page={url:()=>{throw new Error('closed');},locator:()=>({innerText:async()=>{throw new Error('closed');}}),screenshot:async()=>{throw new Error('closed');}};
  await assert.doesNotReject(record({page,viewport:{name:'landscape'},errors:[],requestFailures:[],error:new Error('original failure')}));
  assert.match(JSON.stringify(messages),/disk unavailable/);
  assert.match(source,/catch \(error\) \{\s*failure=error;[\s\S]*?throw error;\s*\} finally/);
});
