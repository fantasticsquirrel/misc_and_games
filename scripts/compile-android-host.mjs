/** Offline native-host JS input compiler. Does not build, sign or install an APK. */
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);
if(args.length!==2||!['--test-output','--output'].includes(args[0])||!isAbsolute(args[1]))throw new Error('Usage: node scripts/compile-android-host.mjs (--test-output|--output) ABSOLUTE_DIRECTORY');
const purpose=args[0]==='--test-output'?'isolated-automated-test':'host-runtime';
const output=join(args[1],'gamehub-host');
const alias={};
for(const name of ['game-core','game-chess','game-checkers','game-capture-globe','game-battleship','protocol']){
 alias[`@little-game-hub/${name}`]=join(root,'packages',name,'src/index.ts');
 if(name.startsWith('game-')&&name!=='game-core')alias[`@little-game-hub/${name}/module`]=join(root,'packages',name,'src/module.ts');
}
const result=await build({absWorkingDir:root,entryPoints:['server/src/android-host/entry.ts'],bundle:true,platform:'node',target:'node24',format:'cjs',
 alias,external:['pg-native','bufferutil','utf-8-validate'],write:false,metafile:true,legalComments:'eof',outfile:'main.cjs'});
const bytes=result.outputFiles[0].contents;
await mkdir(output,{recursive:true});
await writeFile(join(output,'main.cjs'),bytes,{mode:0o600});
await writeFile(join(output,'bundle-manifest.json'),JSON.stringify({schemaVersion:1,purpose,node:'24.22.1',
 sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,inputs:Object.keys(result.metafile.inputs).sort()},null,2)+'\n');
console.log(`Compiled ${purpose} host input: ${bytes.length} bytes; no APK produced.`);
