import {captureCapitalStatus} from './capitalStatus';
const players=['a','b','c'];
describe('public capital status',()=>{
  test('ordinary territories have no capital status',()=>{
    expect(captureCapitalStatus(undefined,players,'x','a')).toBeNull();
    expect(captureCapitalStatus({a:'y'},players,'x','a')).toBeNull();
  });
  test('held capital identifies its original owner and current holder',()=>{
    expect(captureCapitalStatus({a:'x'},players,'x','a')).toEqual({originalOwner:'a',originalSeat:0,currentSeat:0,occupied:false,label:'Capital · Original owner: Player 1 · Held by: Player 1'});
  });
  test('capture distinguishes original owner and occupier, recapture restores held state',()=>{
    const capitals={a:'x'};
    expect(captureCapitalStatus(capitals,players,'x','b')).toMatchObject({originalSeat:0,currentSeat:1,occupied:true,label:'Occupied capital · Original owner: Player 1 · Held by: Player 2'});
    expect(captureCapitalStatus(capitals,players,'x','a')?.occupied).toBe(false);
    expect(capitals).toEqual({a:'x'});
  });
  test('neutral occupation and absent historical players never render Player 0',()=>{
    expect(captureCapitalStatus({a:'x'},players,'x','neutral')?.label).toBe('Occupied capital · Original owner: Player 1 · Held by: Neutral');
    expect(captureCapitalStatus({old:'x'},players,'x','b')?.label).toBe('Occupied capital · Original owner: original player · Held by: Player 2');
    expect(captureCapitalStatus({a:'x'},players,'x','unclaimed')?.label).toContain('Held by: unclaimed');
  });
  test('eliminated owners retain seat identity when player roster is unchanged',()=>{
    expect(captureCapitalStatus({c:'x'},players,'x','a')).toMatchObject({originalSeat:2,currentSeat:0,occupied:true});
  });
});
