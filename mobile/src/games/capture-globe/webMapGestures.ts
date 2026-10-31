import { TAP_SLOP, updateMapGesture, type MapCameraLimits, type GestureStart, type MapSize, type MapTransform, type TouchPoint } from './gestures';

/** Pointer capture keeps a mouse/touch drag alive outside the map. A drag can never become a territory click. */
export function installWebMapGestures(node:HTMLElement,getViewport:()=>MapSize,getContent:()=>MapSize,getTransform:()=>MapTransform,setTransform:(value:MapTransform)=>void,getLimits:()=>MapCameraLimits=()=>({})):()=>void{
  const contacts=new Map<number,TouchPoint>();let start:GestureStart|null=null,dragged=false;
  const point=(event:PointerEvent):TouchPoint=>{const rect=node.getBoundingClientRect();return{id:event.pointerId,x:event.clientX-rect.left,y:event.clientY-rect.top};};
  const rebase=()=>{start={transform:getTransform(),points:[...contacts.values()]};};
  const down=(event:PointerEvent)=>{if(event.pointerType==='mouse'&&event.button!==0)return;if(!contacts.size)dragged=false;contacts.set(event.pointerId,point(event));rebase();if(contacts.size>1){dragged=true;for(const id of contacts.keys())node.setPointerCapture(id);}};
  const move=(event:PointerEvent)=>{if(event.pointerType==='mouse'&&event.buttons===0){end(event);return;}if(!contacts.has(event.pointerId)||!start)return;contacts.set(event.pointerId,point(event));const next=[...contacts.values()],first=start.points[0],current=next.find(item=>item.id===first?.id);
    if(!dragged&&first&&current&&Math.hypot(current.x-first.x,current.y-first.y)>TAP_SLOP){dragged=true;node.setPointerCapture(event.pointerId);}
    if(dragged){event.preventDefault();setTransform(updateMapGesture(start,next,getViewport(),getContent(),getLimits()));}
  };
  const end=(event:PointerEvent)=>{if(!contacts.has(event.pointerId))return;contacts.delete(event.pointerId);if(node.hasPointerCapture(event.pointerId))node.releasePointerCapture(event.pointerId);if(contacts.size)rebase();else start=null;};
  const cancel=(event:PointerEvent)=>{dragged=true;end(event);};
  const lost=(event:PointerEvent)=>{if(event.target===node)cancel(event);};
  const click=(event:MouseEvent)=>{if(dragged&&event.detail!==0){event.preventDefault();event.stopPropagation();}};
  const blur=()=>{contacts.clear();start=null;dragged=true;};
  node.addEventListener('pointerdown',down);window.addEventListener('pointermove',move);node.addEventListener('pointerup',end);node.addEventListener('pointercancel',cancel);node.addEventListener('lostpointercapture',lost);node.addEventListener('click',click,true);window.addEventListener('blur',blur);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',cancel);
  return()=>{node.removeEventListener('pointerdown',down);window.removeEventListener('pointermove',move);node.removeEventListener('pointerup',end);node.removeEventListener('pointercancel',cancel);node.removeEventListener('lostpointercapture',lost);node.removeEventListener('click',click,true);window.removeEventListener('blur',blur);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',cancel);};
}
