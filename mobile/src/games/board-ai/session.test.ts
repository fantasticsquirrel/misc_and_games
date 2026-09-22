import { decodeMatchOptions } from './session';

test.each(['human','computer'] as const)('preserves all five levels and sides for %s',opponent=>{
  for(const level of [1,2,3,4,5])for(const humanFirst of [true,false])
    expect(decodeMatchOptions({opponent,level,humanFirst,ignored:'drop'})).toEqual({opponent,level,humanFirst});
});
test.each([null,[],{}, {opponent:'online',level:1,humanFirst:true}, {opponent:'computer',level:6,humanFirst:true}, {opponent:'computer',level:1,humanFirst:1}])('rejects malformed match options %#',value=>{
  expect(decodeMatchOptions(value)).toBeNull();
});
