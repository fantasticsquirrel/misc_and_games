#!/usr/bin/env node
// No product export: bundle pure map/presentation helpers into an isolated QA script.
const {buildSync}=require('esbuild');const{resolve,join}=require('node:path');const{mkdirSync}=require('node:fs');const{execFileSync}=require('node:child_process');
const root=resolve(__dirname,'..'),output=resolve(process.argv[2]||join(root,'qa-output','map-presentation'));mkdirSync(output,{recursive:true});
const bundle=join(output,'preview.cjs');
buildSync({entryPoints:[join(__dirname,'capture-map-presentation-preview.ts')],bundle:true,platform:'node',format:'cjs',outfile:bundle,alias:{'@little-game-hub/game-capture-globe':join(root,'packages/game-capture-globe/src/index.ts')}});
execFileSync(process.execPath,[bundle,output],{stdio:'inherit'});
console.log(`SVG previews written to ${output}`);
