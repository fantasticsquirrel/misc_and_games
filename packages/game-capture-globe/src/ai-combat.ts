/** Full-battle estimates for maximum attack/defense dice and defender-wins-ties. */
export interface CaptureCombatEstimate {
  readonly win: number;
  /** Expected surviving attacking troops, including zero on a failed conquest. */
  readonly survivors: number;
  readonly loss: number;
}

// Exact one-round probabilities, independently checked against all 6^(a+d) rolls.
const ROUND_LOSSES: Readonly<Record<string, readonly (readonly [number, number, number])[]>> = {
  '1:1': [[1, 0, 21 / 36], [0, 1, 15 / 36]],
  '2:1': [[1, 0, 91 / 216], [0, 1, 125 / 216]],
  '3:1': [[1, 0, 441 / 1296], [0, 1, 855 / 1296]],
  '1:2': [[1, 0, 161 / 216], [0, 1, 55 / 216]],
  '2:2': [[2, 0, 581 / 1296], [1, 1, 420 / 1296], [0, 2, 295 / 1296]],
  '3:2': [[2, 0, 2275 / 7776], [1, 1, 2611 / 7776], [0, 2, 2890 / 7776]],
};
const COMBAT_LIMIT = 64;
const combatTables = new Map<string,CaptureCombatEstimate[][]>();
const commanderRounds = new Map<string,readonly (readonly [number,number,number])[]>();
/** Exhaustive tiny dice distributions. Cached once for each dice/commander combination. */
function roundLosses(attackDice:number,defenseDice:number,attackCommander:boolean,defenseCommander:boolean,defenseFortress:boolean):readonly (readonly [number,number,number])[]{
  if(!attackCommander&&!defenseCommander&&!defenseFortress)return ROUND_LOSSES[`${attackDice}:${defenseDice}`]!;
  const key=`${attackDice}:${defenseDice}:${attackCommander}:${defenseCommander}:${defenseFortress}`,cached=commanderRounds.get(key);if(cached)return cached;
  const counts=new Map<string,number>(),total=6**(attackDice+defenseDice);
  for(let roll=0;roll<total;roll+=1){
    let word=roll;const a:number[]=[],d:number[]=[];
    for(let i=0;i<attackDice+defenseDice;i+=1){(i<attackDice?a:d).push(word%6+1);word=Math.floor(word/6);}
    a.sort((x,y)=>y-x);d.sort((x,y)=>y-x);if(attackCommander)a[0]!+=1;if(defenseCommander)d[0]!+=1;if(defenseFortress)d[d.length-1]!+=1;d.sort((x,y)=>y-x);
    let lost=0,defeated=0;for(let i=0;i<Math.min(a.length,d.length);i+=1){if(a[i]!>d[i]!)defeated+=1;else lost+=1;}
    const outcome=`${lost}:${defeated}`;counts.set(outcome,(counts.get(outcome)??0)+1);
  }
  const result=[...counts].map(([outcome,count]):readonly [number,number,number]=>{const [a,d]=outcome.split(':').map(Number);return[a!,d!,count/total];});
  commanderRounds.set(key,result);return result;
}

function exactTable(attackCommander:boolean,defenseCommander:boolean,defenseFortress:boolean): CaptureCombatEstimate[][] {
  const key=`${attackCommander}:${defenseCommander}:${defenseFortress}`,cached=combatTables.get(key);if(cached)return cached;
  const combatTable:CaptureCombatEstimate[][] = Array.from({ length: COMBAT_LIMIT + 1 }, () => []);
  for (let attackers = 0; attackers <= COMBAT_LIMIT; attackers += 1) {
    for (let defenders = 0; defenders <= COMBAT_LIMIT; defenders += 1) {
      if (defenders === 0) {
        combatTable[attackers]![defenders] = { win: 1, survivors: attackers, loss: 0 };
        continue;
      }
      if (attackers === 0) {
        combatTable[attackers]![defenders] = { win: 0, survivors: 0, loss: 0 };
        continue;
      }
      let win = 0, survivors = 0;
      for (const [lost, defeated, chance] of roundLosses(Math.min(3, attackers),Math.min(2, defenders),attackCommander,defenseCommander,defenseFortress)) {
        const next = combatTable[attackers - lost]![defenders - defeated]!;
        win += chance * next.win;
        survivors += chance * next.survivors;
      }
      combatTable[attackers]![defenders] = { win, survivors, loss: attackers - survivors };
    }
  }
  combatTables.set(key,combatTable);
  return combatTable;
}

/**
 * Input is a nonnegative integer army count; attackers excludes the source reserve.
 * Up to 64x64 the estimate is exact. Larger armies are ratio-normalized into that
 * fixed table, bilinearly interpolated, and survivors scaled back to army size.
 * This is an approximation, not large-army exact odds: it deliberately retains
 * the smaller battle's uncertainty instead of claiming extra confidence from
 * enormous stacks. It also smooths the 64/65 boundary rather than making a
 * stronger army abruptly lose expected survivors. Memory and work are bounded
 * independently of imported troop counts (at most eight 65x65 tables, four lookups/call).
 */
export function estimateCaptureCombat(attackers: number, defenders: number, attackCommander=false, defenseCommander=false, defenseFortress=false): CaptureCombatEstimate {
  if (attackers <= 0) return { win: 0, survivors: 0, loss: 0 };
  if (defenders <= 0) return { win: 1, survivors: attackers, loss: 0 };
  const table = exactTable(attackCommander,defenseCommander,defenseFortress);
  if (attackers <= COMBAT_LIMIT && defenders <= COMBAT_LIMIT) return table[attackers]![defenders]!;

  const scale = Math.max(attackers / COMBAT_LIMIT, defenders / COMBAT_LIMIT, 1);
  const a = Math.min(COMBAT_LIMIT, attackers / scale), d = Math.min(COMBAT_LIMIT, defenders / scale);
  const a0 = Math.floor(a), d0 = Math.floor(d), a1 = Math.min(COMBAT_LIMIT, a0 + 1), d1 = Math.min(COMBAT_LIMIT, d0 + 1);
  const blend = (key: 'win' | 'survivors') => {
    const low = table[a0]![d0]![key] * (1 - (a - a0)) + table[a1]![d0]![key] * (a - a0);
    const high = table[a0]![d1]![key] * (1 - (a - a0)) + table[a1]![d1]![key] * (a - a0);
    return low * (1 - (d - d0)) + high * (d - d0);
  };
  const win = Math.max(0, Math.min(1, blend('win')));
  const survivors = Math.max(0, Math.min(attackers, blend('survivors') * scale));
  return { win, survivors, loss: attackers - survivors };
}
