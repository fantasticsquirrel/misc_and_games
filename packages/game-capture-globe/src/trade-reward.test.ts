import {captureTradeReward,CAPTURE_TRADE_REWARDS} from './engine';
test('public trade preview uses the canonical increasing trade reward schedule',()=>{
  expect(CAPTURE_TRADE_REWARDS.map((_,index)=>captureTradeReward(index))).toEqual([4,6,8,10,12,15]);
  expect([6,7,25,999999].map(captureTradeReward)).toEqual([20,25,115,4999985]);
});
