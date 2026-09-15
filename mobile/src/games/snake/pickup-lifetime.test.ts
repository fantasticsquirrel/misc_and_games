import {createSession,tickSession,turnSession,PICKUP_TTL,POWER_TICKS,PICKUP_CADENCE,type Session} from './modes';
test.each(['power','survival','rival'] as const)('%s initial pickup lives exactly three times the former ten-turn window',mode=>{const s=createSession(mode,()=>0);expect(PICKUP_TTL).toBe(30);expect(s.pickup!.expiresAt-s.ticks).toBe(30);expect(POWER_TICKS).toBe(20);expect(PICKUP_CADENCE).toBe(12);});
function safeStep(s:Session){const h=s.body[0]!;let d=s.direction;if(d==='right'&&h.x===14)d='down';else if(d==='down'&&h.y===14)d='left';else if(d==='left'&&h.x===3)d='up';else if(d==='up'&&h.y===3)d='right';return tickSession(turnSession(s,d),()=>0);}
test('uncollected pickup survives old expiry and replacement cadence, then expires exactly at thirty',()=>{
 let s=createSession('power',()=>0);s={...s,food:{x:0,y:0},pickup:{...s.pickup!,x:17,y:17}};const original=s.pickup;
 for(let i=1;i<30;i++){s=safeStep(s);expect(s.status).toBe('playing');expect(s.pickup).toEqual(original);}
 s=safeStep(s);expect(s.ticks).toBe(30);expect(s.pickup).toBeNull();
});
test('later spawns also receive the full thirty-turn window',()=>{const base=createSession('power',()=>0);const s=tickSession({...base,ticks:11,pickup:null},()=>0);expect(s.pickup!.expiresAt-s.ticks).toBe(30);});
