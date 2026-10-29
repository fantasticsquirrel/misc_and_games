const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),script=path.join(root,'scripts/prepare-test-apk.mjs');
function run(workspace,version='0.1.14-test.6',code='6'){return spawnSync(process.execPath,[script,'--workspace',workspace,'--version',version,'--version-code',code],{encoding:'utf8'});}
test('test APK overlay changes only the declared app identity fields in a separate copy',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lgh-test-overlay-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'mobile'));const original=fs.readFileSync(path.join(root,'mobile/app.json'),'utf8');fs.writeFileSync(path.join(dir,'mobile/app.json'),original);
 const result=run(dir);assert.equal(result.status,0,result.stderr);
 const after=JSON.parse(fs.readFileSync(path.join(dir,'mobile/app.json'),'utf8')),expected=JSON.parse(original);
 expected.expo.name='Game Hub Test';expected.expo.version='0.1.14-test.6';expected.expo.android.package='com.fantasticsquirrel.gamehubtest';expected.expo.android.versionCode=6;
 assert.deepEqual(after,expected);assert.equal(JSON.parse(result.stdout).signerSha256,'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c');
 assert.equal(fs.readFileSync(path.join(root,'mobile/app.json'),'utf8'),original);
});
test('test APK overlay rejects canonical source and invalid version before changing files',()=>{
 const before=fs.readFileSync(path.join(root,'mobile/app.json'),'utf8');assert.notEqual(run(root).status,0);assert.notEqual(run(root,'0.1.14','5').status,0);assert.equal(fs.readFileSync(path.join(root,'mobile/app.json'),'utf8'),before);
});
