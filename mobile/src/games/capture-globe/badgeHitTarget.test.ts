import {captureBadgeHitTarget} from './badgeHitTarget';
const markers=[{id:'a',x:0,y:0,width:18,height:18},{id:'b',x:30,y:0,width:18,height:18}];
test('overlapping invisible hit target cannot hijack a neighbor visible badge or land',()=>{
 expect(captureBadgeHitTarget({x:23,y:0},markers,'a')).toBe('b');
 expect(captureBadgeHitTarget({x:18,y:0},markers,'a')).toBe('a');
 expect(captureBadgeHitTarget({x:18,y:0},[...markers].reverse(),'a')).toBe('a');
});
test('water beside small islands chooses nearest 48dp target independent of painting order',()=>{
 expect(captureBadgeHitTarget({x:18,y:15},markers,null)).toBe('b');
 expect(captureBadgeHitTarget({x:18,y:15},[...markers].reverse(),null)).toBe('b');
 expect(captureBadgeHitTarget({x:100,y:100},markers,null)).toBeNull();
});
test('long exact-count capsule remains selectable across its visible width',()=>{
 expect(captureBadgeHitTarget({x:32,y:0},[{id:'a',x:0,y:0,width:70,height:18}],null)).toBe('a');
});
