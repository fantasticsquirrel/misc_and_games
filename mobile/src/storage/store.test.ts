import { createStore, decode, emptyData, STORAGE_KEY } from './store';
const saved = {version:1,best:{'2048':24,snake:3},progress2048:{board:[2,2,...Array(14).fill(0)],score:4,continued:false}};
test('valid versioned progress round trips', () => { expect(decode(JSON.stringify(saved))).toEqual(saved); expect(decode(null)).toEqual(emptyData()); });
test.each([
  '{', JSON.stringify({...saved,version:2}), JSON.stringify({...saved,best:{snake:-1}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,board:Array(16).fill(3)}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,board:Array(15).fill(2)}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,score:1e30}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,board:Array(16).fill(0)}}),
  JSON.stringify({...saved,progress2048:{...saved.progress2048,continued:'yes'}}),
])('rejects corrupt or unsupported save %s', raw => { expect(() => decode(raw)).toThrow(); });
test('does not write before hydration; preserves existing saved progress', async () => {
  let resolve!: (v:string)=>void;
  const driver={getItem:jest.fn(()=>new Promise<string>(r=>resolve=r)),setItem:jest.fn(async()=>{})};
  const store=createStore(driver); store.saveProgress(saved.progress2048); expect(driver.setItem).not.toHaveBeenCalled();
  const hydration=store.hydrate(); resolve(JSON.stringify(saved)); await hydration;
  expect(store.getSnapshot()).toMatchObject({ready:true,data:saved,error:null}); expect(driver.setItem).not.toHaveBeenCalled();
});
test('serializes snapshots, retains maxima and finishes with newest data', async () => {
  let release!: ()=>void; const writes:string[]=[];
  const driver={getItem:async()=>null,setItem:jest.fn(async (_key:string,value:string)=>{ writes.push(value); if(writes.length===1) await new Promise<void>(r=>release=r); })};
  const store=createStore(driver); await store.hydrate();
  store.saveProgress(saved.progress2048); store.recordBest('snake',5); store.recordBest('snake',2);
  await Promise.resolve(); expect(writes).toHaveLength(1); release(); await store.flush();
  expect(JSON.parse(writes[writes.length-1]!)).toEqual({...saved,best:{'2048':4,snake:5}});
  expect(driver.setItem).toHaveBeenCalledWith(STORAGE_KEY,expect.any(String));
});
test('a newly registered game best round trips without migrating or discarding legacy progress', async () => {
  let raw=JSON.stringify(saved);
  const driver={getItem:async()=>raw,setItem:async(_key:string,value:string)=>{raw=value;}};
  const store=createStore(driver); await store.hydrate();
  expect(store.getSnapshot().data.best.breakout ?? 0).toBe(0);
  store.recordBest('breakout',120); store.recordBest('breakout',80); await store.flush();
  const reloaded=createStore(driver); await reloaded.hydrate();
  expect(reloaded.getSnapshot().data).toEqual({...saved,best:{...saved.best,breakout:120}});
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
