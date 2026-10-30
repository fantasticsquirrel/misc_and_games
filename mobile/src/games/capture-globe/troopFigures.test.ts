import {decomposeTroopFigures,MAX_TROOP_FIGURES,TROOP_FIGURE_PARTS,troopDisplayLayout} from './troopFigures';

test('denominations show 17 as one cannon, one cavalry and two soldiers',()=>{
  expect(decomposeTroopFigures(17)).toEqual([{kind:'cannon',value:10,quantity:1},{kind:'cavalry',value:5,quantity:1},{kind:'soldier',value:1,quantity:1},{kind:'soldier',value:1,quantity:1}]);
});
test('counts are exact and nodes bounded for zero through 2000 and maximum supported integers',()=>{
  for(const count of [...Array.from({length:2001},(_,index)=>index),99999,Number.MAX_SAFE_INTEGER]){
    const pieces=decomposeTroopFigures(count);
    expect(pieces.reduce((sum,piece)=>sum+piece.value*piece.quantity,0)).toBe(count);
    expect(pieces.length).toBeLessThanOrEqual(MAX_TROOP_FIGURES);
    expect(pieces.every(piece=>Number.isSafeInteger(piece.quantity)&&piece.quantity>=1)).toBe(true);
  }
});
test('large armies use an exact cannon multiplier, not an enormous node list',()=>{
  expect(decomposeTroopFigures(127)).toEqual([{kind:'cannon',value:10,quantity:12},{kind:'cavalry',value:5,quantity:1},{kind:'soldier',value:1,quantity:1},{kind:'soldier',value:1,quantity:1}]);
  expect(troopDisplayLayout(127).figures[0]!.badge).toBe('×12');
});
test.each([NaN,Infinity,-1,1.5,Number.MAX_SAFE_INTEGER+1])('invalid count %s cannot invent troops',count=>expect(decomposeTroopFigures(count)).toEqual([]));
test('layout is bounded, centered and contains each icon and multiplier',()=>{
  for(let count=1;count<=199;count++){
    const layout=troopDisplayLayout(count,24);
    expect(layout.width).toBeLessThanOrEqual(80);
    expect(layout.height).toBeLessThanOrEqual(64);
    for(const piece of layout.figures){expect(piece.x).toBeGreaterThanOrEqual(0);expect(piece.y).toBeGreaterThanOrEqual(0);expect(piece.x+layout.size).toBeLessThanOrEqual(layout.width+.001);expect(piece.y+layout.size*1.27).toBeLessThanOrEqual(layout.height+.001);}
  }
  expect(troopDisplayLayout(0)).toMatchObject({width:0,height:0,figures:[]});
});
test('size is bounded and artwork is distinct original vector geometry',()=>{
  expect(troopDisplayLayout(10,1).size).toBe(1);expect(troopDisplayLayout(10,0).size).toBe(.1);expect(troopDisplayLayout(10,26/6).size).toBe(26/6);expect(troopDisplayLayout(10,100).size).toBe(40);expect(troopDisplayLayout(10,NaN).size).toBe(24);
  const paths=Object.values(TROOP_FIGURE_PARTS).map(parts=>parts.map(part=>part.path).join(''));
  expect(new Set(paths).size).toBe(3);
  for(const parts of Object.values(TROOP_FIGURE_PARTS)){expect(parts.some(part=>part.paint==='owner')).toBe(true);expect(parts.some(part=>part.paint==='cream')).toBe(true);}
});

test('fractional local sizes preserve constant screen extent through camera zoom',()=>{
  const normal=troopDisplayLayout(127,26);
  for(const zoom of [1,2,4,6,8]){const scaled=troopDisplayLayout(127,26/zoom);expect(scaled.width*zoom).toBeCloseTo(normal.width);expect(scaled.height*zoom).toBeCloseTo(normal.height);}
});
