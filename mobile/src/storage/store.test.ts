import { createStore, decode, defaultKaleidriftSettings, emptyData, STORAGE_KEY } from './store';
const saved = {version:1,best:{'2048':24,snake:3},progress2048:{board:[2,2,...Array(14).fill(0)],score:4,continued:false}};
const campaignDefault = { credits: 0, highestUnlocked: 1, unlockedAttacks: ['pulse'] as const, equippedAttack: 'pulse' as const, techRanks: {} };
const campaign = { credits: 75, highestUnlocked: 8, unlockedAttacks: ['pulse'] as const, equippedAttack: 'pulse' as const, techRanks: {} };
const migrated = {version:3 as const,best:{...saved.best},progress2048:saved.progress2048,kaleidrift:defaultKaleidriftSettings,kaleidriftCampaign:campaignDefault};
const legacyV2 = {version:2 as const,best:{...saved.best},progress2048:saved.progress2048,kaleidrift:defaultKaleidriftSettings};

test('valid current-key v1 and v2 progress migrate to v3 campaign defaults without data loss', () => {
  expect(STORAGE_KEY).toBe('little-game-hub:v1');
  expect(decode(JSON.stringify(saved))).toEqual(migrated);
  expect(decode(JSON.stringify(legacyV2))).toEqual(migrated);
  expect(decode(null)).toEqual(emptyData());
});
test.each([
  '{', JSON.stringify({...saved,best:{snake:-1}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,board:Array(16).fill(3)}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,board:Array(15).fill(2)}},),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,score:1e30}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,board:Array(16).fill(0)}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,continued:'yes'}}),
  JSON.stringify({...migrated,kaleidriftCampaign:{...campaign,credits:-1}}),
  JSON.stringify({...migrated,kaleidriftCampaign:{...campaign,unlockedAttacks:['pulse','rocket'],equippedAttack:'rocket',techRanks:{}}}),
  JSON.stringify({...migrated,kaleidriftCampaign:{...campaign,unlockedAttacks:['pulse','rocket'],equippedAttack:'rocket',techRanks:{'rocket-output':1}}}),
])('rejects corrupt or unsupported save %s', raw => { expect(() => decode(raw)).toThrow(); });
test('v3 settings and campaign progress validate, round trip, and preserve a migrated current-key save', async () => {
  const settings={stickLayout:'aim-left' as const,effects:'reduced' as const,controlOpacity:'high-contrast' as const};
  const progress={credits:120,highestUnlocked:7,unlockedAttacks:['pulse','trident'] as const,equippedAttack:'trident' as const,techRanks:{'trident-unlock':1,'trident-output':1}};
  const valid={...migrated,kaleidrift:settings,kaleidriftCampaign:progress};
  expect(decode(JSON.stringify(valid))).toEqual(valid);
  for (const kaleidrift of [
    {...settings,stickLayout:'bad'}, {...settings,effects:'fast'}, {...settings,controlOpacity:'opaque'},
  ]) expect(() => decode(JSON.stringify({...migrated,kaleidrift}))).toThrow();
  let raw=JSON.stringify(legacyV2);
  const driver={getItem:async()=>raw,setItem:jest.fn(async(_key:string,value:string)=>{raw=value;})};
  const store=createStore(driver); await store.hydrate();
  store.saveKaleidriftSettings(settings); store.saveKaleidriftCampaign(progress); await store.flush();
  expect(driver.setItem).toHaveBeenCalledWith(STORAGE_KEY,expect.any(String));
  expect(JSON.parse(raw)).toEqual(valid);
  expect(JSON.parse(raw).progress2048).toEqual(saved.progress2048);
  expect(JSON.parse(raw).best).toEqual(saved.best);
});
test('does not write before hydration; preserves existing saved progress', async () => {
  let resolve!: (v:string)=>void;
  const driver={getItem:jest.fn(()=>new Promise<string>(r=>resolve=r)),setItem:jest.fn(async()=>{})};
  const store=createStore(driver); store.saveProgress(saved.progress2048); store.saveKaleidriftSettings(defaultKaleidriftSettings); store.saveKaleidriftCampaign(campaign); expect(driver.setItem).not.toHaveBeenCalled();
  const hydration=store.hydrate(); resolve(JSON.stringify(saved)); await hydration;
  expect(store.getSnapshot()).toMatchObject({ready:true,data:migrated,error:null}); expect(driver.setItem).not.toHaveBeenCalled();
});
test('serializes snapshots, retains maxima and finishes with newest data', async () => {
  let release!: ()=>void; const writes:string[]=[];
  const driver={getItem:async()=>null,setItem:jest.fn(async (_key:string,value:string)=>{ writes.push(value); if(writes.length===1) await new Promise<void>(r=>release=r); })};
  const store=createStore(driver); await store.hydrate();
  store.saveProgress(saved.progress2048); store.recordBest('snake',5); store.recordBest('snake',2);
  await Promise.resolve(); expect(writes).toHaveLength(1); release(); await store.flush();
  expect(JSON.parse(writes[writes.length-1]!)).toEqual({...migrated,best:{'2048':4,snake:5}});
  expect(driver.setItem).toHaveBeenCalledWith(STORAGE_KEY,expect.any(String));
});
test('a newly registered game best round trips without migrating or discarding legacy progress', async () => {
  let raw=JSON.stringify(saved);
  const driver={getItem:async()=>raw,setItem:async(_key:string,value:string)=>{raw=value;}};
  const store=createStore(driver); await store.hydrate();
  expect(store.getSnapshot().data.best.breakout ?? 0).toBe(0);
  store.recordBest('breakout',120); store.recordBest('breakout',80); await store.flush();
  const reloaded=createStore(driver); await reloaded.hydrate();
  expect(reloaded.getSnapshot().data).toEqual({...migrated,best:{...saved.best,breakout:120}});
});

test('storage failures keep play available and expose truthful unsaved status', async () => {
  const store=createStore({getItem:async()=>{throw Error('unavailable')},setItem:async()=>{throw Error('full')}});
  await store.hydrate(); expect(store.getSnapshot().ready).toBe(true); expect(store.getSnapshot().error).toBeTruthy();
  store.recordBest('snake',8); await store.flush(); expect(store.getSnapshot().data.best.snake).toBe(8); expect(store.getSnapshot().error).toMatch(/not saved/i);
});
test('corrupt storage recovers in memory and a later good write clears the warning', async () => {
  const store=createStore({getItem:async()=>'{',setItem:async()=>{}}); await store.hydrate();
  expect(store.getSnapshot().data).toEqual(emptyData()); expect(store.getSnapshot().error).toBeTruthy();
  store.recordBest('snake',1); await store.flush(); expect(store.getSnapshot().error).toBeNull();
});
