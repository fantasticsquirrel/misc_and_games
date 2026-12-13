import { createStore, emptyData } from './store';
import { codec2048 } from '../games/2048/session';
import { inspectSession } from '../games/session';

const board = {board: [2,2,...Array(14).fill(0)],score:4,continued:false};
const original = JSON.stringify({...emptyData(),sessions:{'2048':{version:1,state:board}}});

test('temporary play, flush and save retry cannot overwrite a failed load; load retry reads the original',async()=>{
  const driver={getItem:jest.fn(async()=>original).mockRejectedValueOnce(Error('busy')),setItem:jest.fn(async()=>{})};
  const store=createStore(driver);await store.hydrate();
  store.recordBest('snake',12);store.saveSession(codec2048,{...board,score:128});store.retrySave();await store.flush();
  expect(driver.setItem).not.toHaveBeenCalled();
  expect(store.getSnapshot()).toMatchObject({loadProblem:'unavailable',temporary:true,data:{best:{snake:12}}});
  await Promise.all([store.retryLoad(),store.retryLoad()]); await store.flush();
  expect(driver.getItem).toHaveBeenCalledTimes(2);
  expect(store.getSnapshot()).toMatchObject({loadProblem:null,error:null,temporary:false,data:{sessions:{'2048':{state:board}}}});
  store.resetAfterLoadError();await store.flush();expect(driver.setItem).not.toHaveBeenCalled();
});
test.each([['{','damaged'],[JSON.stringify({version:999}),'unsupported']])('unreadable %s only resets explicitly',async(raw,problem)=>{
  const driver={getItem:async()=>raw,setItem:jest.fn(async()=>{})};
  const store=createStore(driver);await store.hydrate();store.retrySave();await store.flush();
  expect(driver.setItem).not.toHaveBeenCalled();expect(store.getSnapshot().loadProblem).toBe(problem);
  store.resetAfterLoadError();await store.flush();expect(driver.setItem).toHaveBeenCalledTimes(1);
  expect(store.getSnapshot()).toMatchObject({error:null,data:emptyData()});
});
test.each([
  [{version:999,state:board,metadata:'future'},'unsupported'],[{version:1,state:{broken:true}},'damaged'],
  [{version:-1,state:board},'damaged'],[{version:1},'damaged'],[null,'damaged'],
] as const)('protects the original slot %# on checkpoints and unrelated writes',async(slot,status)=>{
  let raw=JSON.stringify({...emptyData(),sessions:{'2048':slot}});
  const driver={getItem:async()=>raw,setItem:async(_:string,next:string)=>{raw=next;}};
  const store=createStore(driver);await store.hydrate();
  expect(store.saveSession(codec2048,board)).toBe(false);store.recordBest('snake',15);await store.flush();
  expect(JSON.parse(raw).sessions['2048']).toEqual(slot);expect(JSON.parse(raw).best.snake).toBe(15);
  const sessions=store.getSnapshot().data.sessions;
  expect(inspectSession(sessions,codec2048).status).toBe(status);
  expect(store.discardProtectedSession(codec2048,undefined)).toBe(false);
  expect(store.discardProtectedSession(codec2048,sessions['2048'])).toBe(true);
  expect(store.saveSession(codec2048,board)).toBe(true);await store.flush();
  expect(JSON.parse(raw).sessions['2048']).toEqual({version:1,state:board});
  expect(store.discardProtectedSession(codec2048,sessions['2048'])).toBe(false);
});
test('a stale write completion cannot mark the newest position durable',async()=>{
  let release!:()=>void;
  const setItem=jest.fn(async():Promise<void>=>{throw Error('full');}).mockImplementationOnce(()=>new Promise<void>(r=>{release=r;}));
  const store=createStore({getItem:async()=>null,setItem}); await store.hydrate();
  store.saveSession(codec2048,board);await Promise.resolve();
  store.saveSession(codec2048,{...board,score:128});release();await store.flush();
  expect(store.getSnapshot().durable?.sessions['2048']?.state).toEqual(board);
  expect(store.getSnapshot().data.sessions['2048']?.state).toEqual({...board,score:128});
});

test('deeply malformed contents cannot throw from autosave or destroy a file',async()=>{
  const nested = '['.repeat(15000)+'0'+']'.repeat(15000);
  const raw = JSON.stringify({...emptyData(),sessions:{other:{version:1,state:'too-deep'}}}).replace('"too-deep"',nested);
  const driver={getItem:async()=>raw,setItem:jest.fn(async()=>{})};
  const store=createStore(driver);await store.hydrate();
  expect(()=>store.recordBest('snake',7)).not.toThrow();await store.flush();
  expect(driver.setItem).not.toHaveBeenCalled();expect(store.getSnapshot().error).toBeTruthy();
});

test('repeated load failures do not discard temporary progress or turn a retry into a write',async()=>{
  const driver={getItem:jest.fn(async()=>{throw Error('offline');}),setItem:jest.fn(async()=>{})};
  const store=createStore(driver);await store.hydrate();store.recordBest('snake',15);
  await store.retryLoad();await store.flush();
  expect(store.getSnapshot()).toMatchObject({loadProblem:'unavailable',temporary:true,data:{best:{snake:15}}});
  expect(driver.getItem).toHaveBeenCalledTimes(2);expect(driver.setItem).not.toHaveBeenCalled();
});
