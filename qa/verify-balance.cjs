#!/usr/bin/env node
const fs=require('node:fs'),assert=require('node:assert/strict');
const p=process.argv[2]||'evidence/balance/current.json';
assert.ok(fs.existsSync(p),'measurement artifact must exist');
const r=JSON.parse(fs.readFileSync(p));
assert.equal(r.families.length,11);
for(const f of r.families)for(const rank of [0,6,10])for(const count of [0,5])for(const scene of ['tank-close','tank-mid','cluster-close','cluster-mid','spread-close','spread-mid'])assert.ok(r.measurements.some(x=>x.family===f&&x.rank===rank&&x.count===count&&x.scene===scene&&x.loadout==='isolated'),`${f}/${rank}/${count}/${scene}`);
assert.ok(r.measurements.some(x=>x.loadout==='arsenal'));
assert.ok(r.measurements.some(x=>x.loadout==='pulse+family'));
assert.ok(r.contract.every(x=>x.pass));
assert.ok(r.measurements.every(x=>Number.isFinite(x.damage)&&x.maxLiveShots<=r.constants.MAX_SHOTS));
assert.ok(r.determinism.pass);
assert.ok(r.economy.milestones.length>0);
console.log(JSON.stringify({verified:true,measurements:r.measurements.length,families:r.families.length,contracts:r.contract.length}));
