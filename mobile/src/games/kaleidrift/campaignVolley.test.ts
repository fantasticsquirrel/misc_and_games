import * as pattern from './campaignVolley';
import { CAMPAIGN_ATTACKS, campaignWeaponSpec, createCampaignProgress } from './campaign';

test.each(CAMPAIGN_ATTACKS.filter(a=>a!=='arc'&&a!=='orbital'))('%s maps each count upgrade to distinct actual projectiles without damage inflation',attack=>{
  expect(pattern.campaignVolley).toEqual(expect.any(Function));
  for(let rank=0;rank<=5;rank++){
    const spec=campaignWeaponSpec({...createCampaignProgress(),techRanks:{[`${attack}-count`]:rank}},attack);
    const shots=pattern.campaignVolley(attack,spec.projectileCount,0.2,500,630);
    expect(shots).toHaveLength(spec.projectileCount);
    expect(new Set(shots.map(s=>s.angle)).size).toBe(shots.length);
    expect(shots.every(s=>s.options.weapon===attack)).toBe(true);
    expect(shots.every(s=>s.options.damage===(attack==='rocket'?2:1))).toBe(true);
    for(const shot of shots) expect(Number.isFinite(shot.angle)).toBe(true);
  }
});
test('special families retain seekers, rocket blasts, piercers and rotating laser rays',()=>{
  expect(pattern.campaignVolley('seeker',1,0,0,630)[0]?.options.kind).toBe('seeker');
  const rocket=pattern.campaignVolley('rocket',1,0,0,630)[0]?.options;
  expect(rocket).toMatchObject({kind:'rocket',explosionRadius:72,vy:0});
  expect(rocket?.vx).toBeCloseTo(453.6);
  expect(pattern.campaignVolley('piercer',1,0,0,630)[0]?.options).toMatchObject({kind:'piercer',pierces:3});
  expect(pattern.campaignVolley('spinLaser',2,0,210,630)[0]).toMatchObject({angle:1,options:{kind:'laser',lifeMs:130,laserLength:150}});
  expect(pattern.campaignVolley('arc',3,0,0,630)).toEqual([]);
  expect(pattern.campaignVolley('orbital',3,0,0,630)).toEqual([]);
});
