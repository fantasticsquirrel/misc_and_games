import type { CampaignAttack } from './campaign';
import type { Shot } from './engine';

interface VolleyShot { angle: number; options: Partial<Shot> & { weapon: CampaignAttack } }

/** Campaign count upgrades change the family pattern, never its per-hit damage. */
export function campaignVolley(attack: CampaignAttack, count: number, aimAngle: number, phaseMs: number, shotSpeed: number): VolleyShot[] {
  if (attack === 'arc' || attack === 'orbital') return [];
  return Array.from({length:count},(_,index) => {
    const spread = attack === 'scatter' ? 1.04 : attack === 'trident' ? 0.48 : Math.min(0.5,(count - 1) * 0.1);
    const angle = attack === 'nova' ? aimAngle + index * Math.PI * 2 / count
      : attack === 'spinLaser' ? phaseMs / 210 + index * Math.PI * 2 / count
        : aimAngle + (count > 1 ? (index / (count - 1) - 0.5) * spread : 0);
    const options: VolleyShot['options'] = {weapon:attack,kind:'pulse',damage:1};
    if (attack === 'seeker') options.kind = 'seeker';
    if (attack === 'piercer') Object.assign(options,{kind:'piercer',pierces:3});
    if (attack === 'rocket') Object.assign(options,{kind:'rocket',radius:7.65,damage:2,explosionRadius:72,vx:Math.cos(angle)*shotSpeed*0.72,vy:Math.sin(angle)*shotSpeed*0.72});
    if (attack === 'spinLaser') Object.assign(options,{kind:'laser',radius:8,lifeMs:130,laserLength:150});
    return {angle,options};
  });
}
