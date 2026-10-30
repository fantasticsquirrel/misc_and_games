import {emptyPresetLibrary,normalizePresetRules,parsePresetLibrary,presetNameError,presetSummary,samePresetRules,STANDARD_RULES} from './captureRulePresetStorage';
test('safe missing/malformed/future libraries use Standard',()=>{for(const raw of [null,'not json','[]','null','{"version":2,"presets":[]}'])expect(parsePresetLibrary(raw)).toEqual(emptyPresetLibrary());});
test('sanitizes fields, ignores invalid presets and repairs dangling defaults',()=>{
 const parsed=parsePresetLibrary(JSON.stringify({version:1,defaultId:'missing',presets:[{id:'a',name:' Family ',rules:{commanders:true,capitalCities:true,tacticalDeck:'yes',future:true}},{id:'b',name:'family',rules:{}},{id:'a',name:'Other',rules:{}},{id:'c',name:'standard',rules:{}},{id:'d',name:'bad\nname',rules:{}},{id:'e',name:'X'.repeat(33),rules:{}},{id:'f',name:'Valid',rules:{classicSetup:true}}]}));
 expect(parsed.defaultId).toBe('standard');expect(parsed.presets).toHaveLength(2);expect(parsed.presets[0]).toEqual({id:'a',name:'Family',rules:{...STANDARD_RULES,commanders:true,capitalCities:true}});expect(parsed.presets[1]?.rules.classicSetup).toBe(true);
});
test('default is retained only when valid, names are trimmed/case insensitive/bounded',()=>{
 const p={id:'a',name:'Family',rules:STANDARD_RULES};expect(parsePresetLibrary(JSON.stringify({version:1,defaultId:'a',presets:[p]})).defaultId).toBe('a');
 expect(presetNameError(' family ',[p])).toMatch(/already/);expect(presetNameError('family',[p],'a')).toBeNull();expect(presetNameError('Standard',[])).toMatch(/already/);expect(presetNameError(' ',[])).toMatch(/Enter/);expect(presetNameError('x'.repeat(33),[])).toMatch(/32/);expect(presetNameError('x\ny',[])).toMatch(/single-line/);
});
test('rules are copied by value and summary covers all four options',()=>{const original={...STANDARD_RULES,capitalCities:true};const copy=normalizePresetRules(original);copy.commanders=true;expect(original.commanders).toBe(false);expect(samePresetRules(copy,original)).toBe(false);expect(presetSummary({...copy,classicSetup:true,tacticalDeck:true})).toBe('Classic setup · Capitals · Commanders · Tactical deck');});
test('limits excessive stored preset count',()=>{const presets=Array.from({length:30},(_,i)=>({id:`p${i}`,name:`Preset ${i}`,rules:{}}));expect(parsePresetLibrary(JSON.stringify({version:1,presets})).presets).toHaveLength(20);});
