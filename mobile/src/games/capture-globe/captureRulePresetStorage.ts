import AsyncStorage from '@react-native-async-storage/async-storage';

export interface CapturePresetRules {commanders:boolean;classicSetup:boolean;tacticalDeck:boolean;capitalCities:boolean}
export interface CaptureRulePreset {id:string;name:string;rules:CapturePresetRules}
export interface CapturePresetLibrary {version:1;defaultId:string;presets:CaptureRulePreset[]}
export const CAPTURE_PRESETS_KEY='capture-globe.rule-presets.v1';
export const STANDARD_PRESET_ID='standard';
export const STANDARD_RULES:CapturePresetRules={commanders:false,classicSetup:false,tacticalDeck:false,capitalCities:false};
export const STANDARD_PRESET:CaptureRulePreset={id:STANDARD_PRESET_ID,name:'Standard',rules:STANDARD_RULES};
export const MAX_PRESETS=20;
export const MAX_PRESET_NAME=32;
const isRecord=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
export function normalizePresetRules(value:unknown):CapturePresetRules {
 const r=isRecord(value)?value:{};
 return {commanders:r.commanders===true,classicSetup:r.classicSetup===true,tacticalDeck:r.tacticalDeck===true,capitalCities:r.capitalCities===true};
}
export function samePresetRules(a:CapturePresetRules,b:CapturePresetRules){return a.commanders===b.commanders&&a.classicSetup===b.classicSetup&&a.tacticalDeck===b.tacticalDeck&&a.capitalCities===b.capitalCities;}
export function presetSummary(r:CapturePresetRules):string{return [r.classicSetup?'Classic setup':'Automatic setup',...(r.capitalCities?['Capitals']:[]),...(r.commanders?['Commanders']:[]),...(r.tacticalDeck?['Tactical deck']:[])].join(' · ');}
export function emptyPresetLibrary():CapturePresetLibrary{return {version:1,defaultId:STANDARD_PRESET_ID,presets:[]};}
export function parsePresetLibrary(raw:string|null):CapturePresetLibrary{
 if(!raw)return emptyPresetLibrary();
 let value:unknown;try{value=JSON.parse(raw);}catch{return emptyPresetLibrary();}
 if(!isRecord(value)||value.version!==1||!Array.isArray(value.presets))return emptyPresetLibrary();
 const presets:CaptureRulePreset[]=[],ids=new Set([STANDARD_PRESET_ID]),names=new Set(['standard']);
 for(const item of value.presets){
  if(presets.length>=MAX_PRESETS)break;
  if(!isRecord(item)||typeof item.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(item.id)||ids.has(item.id)||typeof item.name!=='string'||!isRecord(item.rules))continue;
  const name=item.name.trim();if(!name||name.length>MAX_PRESET_NAME||/[\u0000-\u001f\u007f]/.test(name)||names.has(name.toLocaleLowerCase()))continue;
  ids.add(item.id);names.add(name.toLocaleLowerCase());presets.push({id:item.id,name,rules:normalizePresetRules(item.rules)});
 }
 return {version:1,defaultId:typeof value.defaultId==='string'&&ids.has(value.defaultId)?value.defaultId:STANDARD_PRESET_ID,presets};
}
export function presetNameError(name:string,presets:readonly CaptureRulePreset[],exceptId?:string):string|null{
 const trimmed=name.trim();if(!trimmed)return 'Enter a preset name.';
 if(trimmed.length>MAX_PRESET_NAME)return `Use ${MAX_PRESET_NAME} characters or fewer.`;
 if(/[\u0000-\u001f\u007f]/.test(trimmed))return 'Use a single-line name.';
 if(trimmed.toLocaleLowerCase()==='standard'||presets.some(p=>p.id!==exceptId&&p.name.toLocaleLowerCase()===trimmed.toLocaleLowerCase()))return 'That name is already in use.';
 return null;
}
export async function loadPresetLibrary(){return parsePresetLibrary(await AsyncStorage.getItem(CAPTURE_PRESETS_KEY));}
export async function savePresetLibrary(library:CapturePresetLibrary){await AsyncStorage.setItem(CAPTURE_PRESETS_KEY,JSON.stringify(library));}
export function findPreset(library:CapturePresetLibrary,id:string):CaptureRulePreset{return library.presets.find(p=>p.id===id)??STANDARD_PRESET;}
