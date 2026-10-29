/** Apply only the documented test-app identity overlay to a separate source copy. */
import { readFile, writeFile, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const args=process.argv.slice(2);
if(args.length!==6||args[0]!=='--workspace'||args[2]!=='--version'||args[4]!=='--version-code')throw new Error('Usage: node scripts/prepare-test-apk.mjs --workspace ABSOLUTE_SOURCE_COPY --version 0.1.14-test.N --version-code N');
const [workspace,version,code]=[args[1],args[3],Number(args[5])];
if(!isAbsolute(workspace)||!/^\d+\.\d+\.\d+-test\.\d+$/.test(version)||!Number.isSafeInteger(code)||code<6)throw new Error('Invalid test identity');
const sourceRoot=await realpath(resolve(dirname(fileURLToPath(import.meta.url)),'..'));
const targetRoot=await realpath(workspace);
if(sourceRoot===targetRoot)throw new Error('Use a separate source copy; never change the canonical app identity');
const path=join(targetRoot,'mobile/app.json'),before=await readFile(path,'utf8'),config=JSON.parse(before);
if(config.expo.android.package!=='com.fantasticsquirrel.miscandgames'||config.expo.version!==version.split('-test.')[0])throw new Error('Unexpected source app identity');
const overlay={name:'Game Hub Test',version,android:{package:'com.fantasticsquirrel.gamehubtest',versionCode:code}};
config.expo.name=overlay.name;config.expo.version=version;Object.assign(config.expo.android,overlay.android);
const after=JSON.stringify(config,null,2)+'\n';await writeFile(path,after);
const sha=s=>createHash('sha256').update(s).digest('hex');
console.log(JSON.stringify({file:'mobile/app.json',beforeSha256:sha(before),afterSha256:sha(after),overlay,signerSha256:'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c'},null,2));
