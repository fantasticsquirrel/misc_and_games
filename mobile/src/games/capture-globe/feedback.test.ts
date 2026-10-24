import { captureBattleFeedback, captureNextAction } from './feedback';

test('guidance explains each required next action and the selected-target step',()=>{
  expect(captureNextAction('trade',3,false,5)).toMatch(/Trade required/);
  expect(captureNextAction('deploy',12,false)).toMatch(/Select your territory.*12/);
  expect(captureNextAction('deploy',12,true)).toMatch(/Choose an amount/);
  expect(captureNextAction('deploy',0,false)).toMatch(/Begin attacks/);
  expect(captureNextAction('attack',0,false)).toMatch(/2\+ troops/);
  expect(captureNextAction('attack',0,true)).toMatch(/highlighted neighbor/);
  expect(captureNextAction('occupy',0,false)).toMatch(/Conquest won.*occupy/);
  expect(captureNextAction('fortify',0,true)).toMatch(/friendly destination/);
});

test('public battle feedback exposes both dice, losses, and tie rule, never private events',()=>{
  const event={type:'battle.rolled',actorId:'seat_1',from:'boreal-1',to:'boreal-2',attackerDice:[6,4,2],defenderDice:[4,4],attackerLosses:1,defenderLosses:1};
  const result=captureBattleFeedback(event,'globe')!;
  expect(result.summary).toBe('Battle: attackers lost 1; defenders lost 1.');
  expect(result.detail).toMatch(/Attacker dice: 6, 4, 2. Defender dice: 4, 4/);
  expect(result.detail).toMatch(/Defenders win tied dice/);
  expect(captureBattleFeedback({type:'card.drawn',card:{symbol:'wild'}},'globe')).toBeNull();
  expect(captureBattleFeedback({...event,attackerDice:[NaN]},'globe')).toBeNull();
});
