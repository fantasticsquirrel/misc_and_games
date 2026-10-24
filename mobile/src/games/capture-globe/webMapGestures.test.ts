import { installWebMapGestures } from './webMapGestures';
import type { MapTransform } from './gestures';

type Listener=(event:Event)=>void;
class BrowserTarget {
  readonly listeners=new Map<string,Set<Listener>>();
  addEventListener=jest.fn((type:string,listener:Listener)=>{const group=this.listeners.get(type)??new Set<Listener>();group.add(listener);this.listeners.set(type,group);});
  removeEventListener=jest.fn((type:string,listener:Listener)=>{this.listeners.get(type)?.delete(listener);});
  emit(type:string,event:unknown){for(const listener of [...(this.listeners.get(type)??[])])listener(event as Event);}
}
const restoreWindow:Array<()=>void>=[];
afterEach(()=>{for(const restore of restoreWindow.splice(0))restore();});
function fixture(){
  const browser=new BrowserTarget(),node=new BrowserTarget(),captures=new Set<number>();
  for(const key of ['addEventListener','removeEventListener'] as const){
    const descriptor=Object.getOwnPropertyDescriptor(window,key);
    Object.defineProperty(window,key,{configurable:true,writable:true,value:browser[key]});
    restoreWindow.push(()=>{if(descriptor)Object.defineProperty(window,key,descriptor);else delete (window as unknown as Record<string,unknown>)[key];});
  }
  const element=Object.assign(node,{
    getBoundingClientRect:()=>({left:40,top:20}),
    setPointerCapture:jest.fn((id:number)=>captures.add(id)),
    hasPointerCapture:(id:number)=>captures.has(id),
    releasePointerCapture:jest.fn((id:number)=>{captures.delete(id);node.emit('lostpointercapture',{pointerId:id,target:node});}),
  });
  let transform:MapTransform={scale:2,x:0,y:0};
  const setTransform=jest.fn((next:MapTransform)=>{transform=next;});
  const cleanup=installWebMapGestures(element as unknown as HTMLElement,()=>({width:400,height:300}),()=>({width:400,height:300}),()=>transform,setTransform);
  const pointer=(x:number,y:number,extra:Partial<PointerEvent>={})=>({pointerId:1,pointerType:'mouse',button:0,buttons:1,clientX:x+40,clientY:y+20,target:element,preventDefault:jest.fn(),...extra});
  const click=(detail=1)=>({detail,preventDefault:jest.fn(),stopPropagation:jest.fn()});
  return{node,browser,element,pointer,click,cleanup,setTransform,getTransform:()=>transform};
}

test('web drag crosses the slop once and continues across descendant capture transfer and multiple moves',()=>{
  const map=fixture();
  map.node.emit('pointerdown',map.pointer(100,100));
  map.browser.emit('pointermove',map.pointer(105,100));
  expect(map.setTransform).not.toHaveBeenCalled();expect(map.element.setPointerCapture).not.toHaveBeenCalled();
  map.browser.emit('pointermove',map.pointer(112,100));
  expect(map.getTransform()).toEqual({scale:2,x:12,y:0});
  map.node.emit('lostpointercapture',map.pointer(112,100,{target:{} as EventTarget}));
  map.browser.emit('pointermove',map.pointer(125,110));map.browser.emit('pointermove',map.pointer(140,120));
  expect(map.getTransform()).toEqual({scale:2,x:40,y:20});
  expect(map.element.setPointerCapture).toHaveBeenCalledTimes(1);
  map.node.emit('pointerup',map.pointer(140,120,{buttons:0}));
  const generatedClick=map.click();map.node.emit('click',generatedClick);
  expect(generatedClick.preventDefault).toHaveBeenCalled();expect(generatedClick.stopPropagation).toHaveBeenCalled();
  expect(map.element.releasePointerCapture).toHaveBeenCalledWith(1);map.cleanup();
});

test('keyboard activation after a drag stays accessible while its synthetic pointer click stays suppressed',()=>{
  const map=fixture();map.node.emit('pointerdown',map.pointer(100,100));map.browser.emit('pointermove',map.pointer(150,100));map.node.emit('pointerup',map.pointer(150,100,{buttons:0}));
  const keyboard=map.click(0),pointer=map.click(1);map.node.emit('click',keyboard);map.node.emit('click',pointer);
  expect(keyboard.preventDefault).not.toHaveBeenCalled();expect(keyboard.stopPropagation).not.toHaveBeenCalled();expect(pointer.preventDefault).toHaveBeenCalled();
  map.node.emit('pointerdown',map.pointer(100,100));map.node.emit('pointerup',map.pointer(102,100,{buttons:0}));
  const nextTap=map.click();map.node.emit('click',nextTap);expect(nextTap.preventDefault).not.toHaveBeenCalled();map.cleanup();
});

test.each(['pointercancel','lostpointercapture'] as const)('owned %s cancels a drag without accepting a click or later movement',event=>{
  const map=fixture();map.node.emit('pointerdown',map.pointer(100,100));map.browser.emit('pointermove',map.pointer(125,110));
  map.node.emit(event,map.pointer(125,110));map.browser.emit('pointermove',map.pointer(180,130));
  expect(map.getTransform()).toEqual({scale:2,x:25,y:10});
  const canceledClick=map.click();map.node.emit('click',canceledClick);expect(canceledClick.preventDefault).toHaveBeenCalled();
  map.node.emit('pointerdown',map.pointer(100,100));map.browser.emit('pointermove',map.pointer(110,100));
  expect(map.getTransform()).toEqual({scale:2,x:35,y:10});map.cleanup();
});

test('pinch rebases after a finger leaves so the remaining finger pans without jumping',()=>{
  const map=fixture(),touch=(id:number,x:number,y:number)=>map.pointer(x,y,{pointerId:id,pointerType:'touch'});
  map.node.emit('pointerdown',touch(1,100,150));map.node.emit('pointerdown',touch(2,200,150));
  expect(map.element.setPointerCapture).toHaveBeenCalledWith(1);expect(map.element.setPointerCapture).toHaveBeenCalledWith(2);
  map.browser.emit('pointermove',touch(2,250,150));expect(map.getTransform()).toEqual({scale:3,x:50,y:0});
  map.node.emit('pointerup',touch(2,250,150));map.browser.emit('pointermove',touch(1,120,160));
  expect(map.getTransform()).toEqual({scale:3,x:70,y:10});
  map.node.emit('pointerup',touch(1,120,160));const click=map.click();map.node.emit('click',click);expect(click.preventDefault).toHaveBeenCalled();map.cleanup();
});

test.each(['outside-release','no-buttons'] as const)('a mouse contact below slop cannot stick after %s',mode=>{
  const map=fixture();map.node.emit('pointerdown',map.pointer(2,100));map.browser.emit('pointermove',map.pointer(0,100));
  expect(map.element.setPointerCapture).not.toHaveBeenCalled();
  if(mode==='outside-release')map.browser.emit('pointerup',map.pointer(-2,100,{buttons:0}));
  map.browser.emit('pointermove',map.pointer(80,100,{buttons:0}));
  expect(map.setTransform).not.toHaveBeenCalled();
  map.node.emit('pointerdown',map.pointer(100,100));map.browser.emit('pointermove',map.pointer(120,100));
  expect(map.getTransform()).toEqual({scale:2,x:20,y:0});map.cleanup();
});

test('window blur cancels input and cleanup removes every node/window listener',()=>{
  const map=fixture();map.node.emit('pointerdown',map.pointer(100,100));map.browser.emit('pointermove',map.pointer(120,100));map.browser.emit('blur',{});
  map.browser.emit('pointermove',map.pointer(160,100));expect(map.getTransform()).toEqual({scale:2,x:20,y:0});
  const click=map.click();map.node.emit('click',click);expect(click.preventDefault).toHaveBeenCalled();map.cleanup();
  for(const listeners of [...map.node.listeners.values(),...map.browser.listeners.values()])expect(listeners.size).toBe(0);
  map.node.emit('pointerdown',map.pointer(100,100));map.browser.emit('pointermove',map.pointer(180,100));expect(map.getTransform()).toEqual({scale:2,x:20,y:0});
});


test('a mouse pressed inside the edge can cross slop outside the map and keep dragging',()=>{
  const map=fixture();map.node.emit('pointerdown',map.pointer(2,100));
  map.browser.emit('pointermove',map.pointer(-20,100));
  expect(map.element.setPointerCapture).toHaveBeenCalledWith(1);
  expect(map.getTransform()).toEqual({scale:2,x:-22,y:0});
  map.browser.emit('pointermove',map.pointer(-60,120));
  expect(map.getTransform()).toEqual({scale:2,x:-62,y:20});
  map.browser.emit('pointerup',map.pointer(-60,120,{buttons:0}));
  map.browser.emit('pointermove',map.pointer(30,100,{buttons:0}));
  expect(map.getTransform()).toEqual({scale:2,x:-62,y:20});
  const click=map.click();map.node.emit('click',click);expect(click.preventDefault).toHaveBeenCalled();map.cleanup();
});
