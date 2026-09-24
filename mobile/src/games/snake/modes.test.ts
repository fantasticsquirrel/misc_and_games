import { createSnake, tick, turn, type Cell } from './engine';
import { createSession, turnSession, tickSession, snakeScoreKey, getTickMs, RIVAL_TARGET, type Session, type SnakeMode, type SnakePower } from './modes';
const c = (x: number, y: number): Cell => ({ x, y });
const s = (patch: Partial<Session> = {}): Session => ({ ...createSession('power', () => 0), size: 8, body: [c(3,3), c(2,3), c(1,3)], direction: 'right', pending: null, food: c(7,7), pickup: null, ...patch });
const obstacle = (x: number, y: number, activeAt = 0, expiresAt = 100) => ({ x, y, activeAt, expiresAt });
const rival = (body = [c(5,1), c(6,1), c(7,1)], direction: 'left' | 'right' | 'up' | 'down' = 'left', score = 0) => ({ body, direction, score });
const collect = (type: SnakePower, patch: Partial<Session> = {}) => tickSession(s({ pickup: { ...c(4,3), type, expiresAt: 10 }, ...patch }), () => 0);
function expectFree(state: Session) {
  const bodies = [...state.body, ...(state.rival?.body ?? [])];
  if (state.food) expect(bodies).not.toContainEqual(state.food);
  if (state.pickup) {
    const cell = c(state.pickup.x, state.pickup.y);
    expect(bodies).not.toContainEqual(cell);
    expect(state.food).not.toEqual(cell);
    expect(state.obstacles.map(o => c(o.x,o.y))).not.toContainEqual(cell);
  }
}

describe('classic compatibility and session contract', () => {
  test('classic creation and movement delegate unchanged rules', () => {
    const base = createSnake(18, () => 0);
    const session = createSession('classic', () => 0);
    expect(session).toMatchObject(base);
    expect(tickSession(turnSession(session, 'up'), () => 0)).toMatchObject(tick(turn(base,'up'), () => 0));
    expect(tickSession(session).ticks).toBe(1);
    expect(session.pickup).toBeNull(); expect(session.rival).toBeNull(); expect(session.obstacles).toEqual([]);
  });
  test.each([
    ['classic','easy','snake:classic:easy'],['classic','normal','snake:classic:normal'],['classic','quick','snake:classic:quick'],
    ['power','easy','snake:power:easy'],['power','normal','snake:power:normal'],['power','quick','snake:power:quick'],
    ['survival','easy','snake:survival:easy'],['survival','normal','snake:survival:normal'],['survival','quick','snake:survival:quick'],
    ['rival','easy','snake:rival:easy'],['rival','normal','snake:rival:normal'],['rival','quick','snake:rival:quick'],
  ] as const)('separate score key: %s at %s', (mode,difficulty,scoreKey) => {
    expect(snakeScoreKey(mode,difficulty)).toBe(scoreKey);
  });
  test('turn queue prevents reversal and more than one turn', () => {
    const state = s(); expect(turnSession(state,'left')).toBe(state);
    const queued = turnSession(state,'up'); expect(queued.pending).toBe('up');
    expect(turnSession(queued,'left')).toBe(queued);
    expect(tickSession(queued).body[0]).toEqual(c(3,2));
  });
  test('terminal tick and turn are exact no-ops', () => {
    const state = s({ status: 'lost', outcome: 'player-crash' });
    expect(tickSession(state)).toBe(state); expect(turnSession(state,'up')).toBe(state);
  });
  test.each([0,1,0.999999])('safe deterministic creation at RNG edge %s', value => {
    for (const mode of ['power','survival','rival'] as const) {
      const state = createSession(mode, () => value); expectFree(state);
      expect(state.pickup?.type).toBe('slow');
      expect(state.pickup).toMatchObject(c(10,9));
      if (mode === 'rival') {
        expect(state.rival?.body).toHaveLength(3);
        state.rival!.body.forEach(cell => expect(state.body).not.toContainEqual(cell));
      } else expect(state.rival).toBeNull();
    }
  });
});

describe('power pickups', () => {
  test('slow lasts twenty subsequent ticks and changes pace only', () => {
    const next = collect('slow'); expect(next.effects.slow).toBe(20);
    expect(getTickMs(next,180)).toBe(270); expect(next.body).toHaveLength(3);
    const last = tickSession(s({ effects: { slow: 1, shield: false, double: 1 } }));
    expect(last.effects).toEqual({slow:0,shield:false,double:0}); expect(getTickMs(last,180)).toBe(180);
  });
  test('double adds two food points but only one segment', () => {
    const acquired = collect('double'); expect(acquired.effects.double).toBe(20);
    const next = tickSession({ ...acquired, food: c(5,3) }, () => 1);
    expect(next.score).toBe(2); expect(next.body).toHaveLength(4); expectFree(next);
  });
  test.each(['slow','double'] as const)('%s refresh is capped, not stacked', type => {
    expect(collect(type, { effects: { slow: 19, shield: false, double: 19 } }).effects[type]).toBe(20);
  });
  test('shield pickup grants one charge', () => { expect(collect('shield').effects.shield).toBe(true); });
  test('shield rejects wall collision with unchanged valid body then allows escape turn', () => {
    const state = s({body:[c(7,3),c(6,3),c(5,3)],effects:{slow:0,shield:true,double:0}});
    const saved = tickSession(state); expect(saved.status).toBe('playing'); expect(saved.body).toEqual(state.body);
    expect(saved.effects.shield).toBe(false); expect(saved.pending).toBeNull();
    expect(tickSession(turnSession(saved,'up')).body[0]).toEqual(c(7,2));
    expect(tickSession(saved).status).toBe('lost');
  });
  test('shield rejects self and active obstacle collisions', () => {
    const body = [c(3,3),c(3,4),c(4,4),c(4,3),c(5,3)];
    for (const patch of [{body}, {mode:'survival' as const, obstacles:[obstacle(4,3)]}]) {
      const state = s({...patch,effects:{slow:0,shield:true,double:0}});
      const next = tickSession(state); expect(next.body).toEqual(state.body); expect(next.effects.shield).toBe(false);
    }
  });
  test('trim removes two tail cells but never shrinks below three', () => {
    expect(collect('trim').body).toHaveLength(3);
    expect(collect('trim',{body:[c(3,3),c(2,3),c(1,3),c(0,3),c(0,4),c(0,5)]}).body).toHaveLength(4);
  });
  test.each<SnakePower>(['slow','shield','double','trim'])('%s pickup preserves an accumulated score', type => {
    const next = tickSession(s({
      score: 7,
      body: [c(3,3),c(2,3),c(1,3),c(0,3),c(0,4)],
      pickup: { ...c(4,3), type, expiresAt: 10 },
    }));
    expect(next.score).toBe(7);
    if (type === 'trim') expect(next.body).toHaveLength(3);
  });
  test('expired pickup cannot be collected', () => {
    const next = collect('double',{ticks:9}); expect(next.effects.double).toBe(0); expect(next.pickup).toBeNull();
  });
  test.each([[11,'shield'],[23,'double'],[35,'trim'],[47,'slow']] as const)('cadence rotates at %i', (ticks,type) => {
    const next = tickSession(s({ticks}), () => 1); expect(next.pickup?.type).toBe(type); expectFree(next);
    expect(next.pickup!.expiresAt).toBe(next.ticks+30);
    expect(next.obstacles).toEqual([]); expect(next.rival).toBeNull();
  });
  test('food allocation excludes pickups and hazards', () => {
    const next = tickSession(s({mode:'survival',food:c(4,3),pickup:{...c(0,0),type:'slow',expiresAt:10},obstacles:[obstacle(1,0)]}),()=>0);
    expect(next.food).toEqual(c(2,0)); expectFree(next);
  });
  test('full board terminates without an allocation retry', () => {
    const next = tickSession(s({size:2,body:[c(0,0),c(0,1),c(1,1)],food:c(1,0),ticks:11}),()=>1);
    expect(next.status).toBe('won'); expect(next.food).toBeNull(); expect(next.pickup).toBeNull();
  });
  test('food takes priority over a pickup in the last free cell', () => {
    const next = tickSession(s({size:2,body:[c(0,0),c(0,1)],food:c(1,0),pickup:{...c(1,1),type:'trim',expiresAt:10}}),()=>0);
    expect(next.status).toBe('playing'); expect(next.food).toEqual(c(1,1)); expect(next.pickup).toBeNull();
  });
  test('missing free pickup space is skipped without a retry or false win', () => {
    const rng = jest.fn(() => 1);
    const next = tickSession(s({size:3,ticks:11,body:[c(0,0),c(0,1),c(0,2),c(1,2),c(2,2),c(2,1),c(2,0),c(1,0)],food:c(1,1)}),rng);
    expect(next.status).toBe('playing'); expect(next.body[0]).toEqual(c(1,0));
    expect(next.pickup).toBeNull(); expect(rng).toHaveBeenCalledTimes(1);
  });
  test('tick does not mutate nested input', () => {
    const state = s({pickup:{...c(4,3),type:'shield',expiresAt:10}}); const before = JSON.stringify(state);
    tickSession(state); expect(JSON.stringify(state)).toBe(before);
  });
});

describe('survival warnings and safe obstacle lifecycle', () => {
  test('cadence creates a warning at least four ticks ahead', () => {
    const next = tickSession(s({mode:'survival',ticks:7}),()=>0);
    expect(next.obstacles).toHaveLength(1);
    const o = next.obstacles[0]!; expect(o.activeAt-next.ticks).toBeGreaterThanOrEqual(4);
    expect(o.expiresAt-o.activeAt).toBe(36);
    expect([...next.body,next.food,next.pickup,c(5,3)]).not.toContainEqual(c(o.x,o.y));
  });
  test('warning cells do not collide', () => {
    const next = tickSession(s({mode:'survival',obstacles:[obstacle(4,3,5)]}));
    expect(next.status).toBe('playing'); expect(next.body[0]).toEqual(c(4,3));
  });
  test('safe warning activates exactly at its active tick', () => {
    const next = tickSession(s({mode:'survival',ticks:3,obstacles:[obstacle(0,0,4)]}));
    expect(next.obstacles).toEqual([obstacle(0,0,4)]); expect(next.obstacles[0]!.activeAt).toBe(next.ticks);
  });
  test('active obstacles collide until expiration', () => {
    const state = s({mode:'survival',obstacles:[obstacle(4,3,0,4)]});
    expect(tickSession({...state,ticks:2}).status).toBe('lost');
    const expired = tickSession({...state,ticks:3}); expect(expired.status).toBe('playing'); expect(expired.obstacles).toEqual([]);
  });
  test.each([c(3,3),c(2,3),c(4,3),c(7,7),c(0,0)])('activation cancels occupied or immediate-front warning %j', cell => {
    const next = tickSession(s({mode:'survival',ticks:3,pickup:{...c(0,0),type:'slow',expiresAt:10},obstacles:[{...cell,activeAt:4,expiresAt:40}]}));
    expect(next.status).toBe('playing'); expect(next.obstacles).toEqual([]);
  });
  test('activation cannot disconnect food through a one-cell bridge', () => {
    const wall = [0,1,3,4].map(y=>obstacle(2,y));
    const next = tickSession(s({mode:'survival',size:5,ticks:3,body:[c(0,1),c(0,0),c(1,0)],direction:'down',food:c(4,2),obstacles:[...wall,obstacle(2,2,4)]}));
    expect(next.obstacles.map(o=>c(o.x,o.y))).not.toContainEqual(c(2,2));
  });
  test('spawn does not disconnect food and falls back from unsafe RNG cell', () => {
    const wall = [0,1,3,4].map(y=>obstacle(2,y));
    const next = tickSession(s({mode:'survival',size:5,ticks:7,body:[c(0,1),c(0,0),c(1,0)],direction:'down',food:c(4,2),obstacles:wall}),()=>12/25);
    expect(next.obstacles.filter(o=>o.activeAt>next.ticks).map(o=>c(o.x,o.y))).not.toContainEqual(c(2,2));
  });
  test('new food cannot land beyond an impassable obstacle wall', () => {
    const next = tickSession(s({mode:'survival',size:5,body:[c(0,1),c(0,0),c(1,0)],direction:'down',food:c(0,2),obstacles:[0,1,2,3,4].map(y=>obstacle(2,y))}),()=>1);
    expect(next.food!.x).toBeLessThan(2); expect(next.status).toBe('playing');
  });
  test('warning traversed by the body is cancelled on activation', () => {
    let state = s({mode:'survival',obstacles:[obstacle(4,3,3)]});
    state = tickSession(state); state = tickSession(turnSession(state,'down')); state = tickSession(state);
    expect(state.status).toBe('playing'); expect(state.obstacles).toEqual([]);
  });
  test('obstacle list stays capped at six', () => {
    const obstacles = [0,1,2,3,4,5].map(x=>obstacle(x,0));
    expect(tickSession(s({mode:'survival',ticks:7,obstacles})).obstacles).toHaveLength(6);
  });
});

describe('rival simultaneous grid rules', () => {
  test('AI moves only on every second player tick and eats shared food', () => {
    const state = s({mode:'rival',rival:rival(),food:c(4,1)});
    const first = tickSession(state); expect(first.rival!.body).toEqual(state.rival!.body);
    const next = tickSession(turnSession(first,'down'),()=>0);
    expect(next.rival!.body[0]).toEqual(c(4,1)); expect(next.rival!.body).toHaveLength(4);
    expect(next.rival!.score).toBe(1); expect(next.score).toBe(0); expectFree(next);
  });
  test('AI chooses a legal detour around obstacles rather than teleporting', () => {
    const state = s({mode:'rival',ticks:1,rival:rival(),food:c(3,1),obstacles:[obstacle(4,1)]});
    const next = tickSession(state); const head = next.rival!.body[0]!;
    expect(Math.abs(head.x-5)+Math.abs(head.y-1)).toBe(1); expect(head).not.toEqual(c(4,1)); expect(next.status).toBe('playing');
  });
  test('player hitting stationary rival body loses', () => {
    const next = tickSession(s({mode:'rival',rival:rival([c(4,3),c(5,3),c(6,3)])}));
    expect(next.status).toBe('lost'); expect(next.outcome).toBe('player-crash');
  });
  test('head-on shared-food collision is a terminal draw without scores or overlap', () => {
    const state = s({mode:'rival',ticks:1,body:[c(2,3),c(1,3),c(0,3)],rival:rival([c(4,3),c(5,3),c(6,3)]),food:c(3,3)});
    const next = tickSession(state); expect(next.status).toBe('lost'); expect(next.outcome).toBe('draw');
    expect(next.body).toEqual(state.body); expect(next.rival!.body).toEqual(state.rival!.body);
    expect(next.score).toBe(0); expect(next.rival!.score).toBe(0); expect(tickSession(next)).toBe(next);
  });
  test('forced head swap crashes both snakes deterministically', () => {
    const next = tickSession(s({mode:'rival',ticks:1,body:[c(2,3),c(1,3),c(0,3)],rival:rival([c(3,3),c(4,3),c(5,3)]),obstacles:[obstacle(3,2),obstacle(3,4)]}));
    expect(next.status).toBe('lost'); expect(next.outcome).toBe('draw');
  });
  test('rival with no safe move crashes; player wins', () => {
    const next = tickSession(s({mode:'rival',ticks:1,rival:rival([c(0,0),c(1,0),c(1,1)]),obstacles:[obstacle(0,1)]}));
    expect(next.status).toBe('won'); expect(next.outcome).toBe('rival-crash');
  });
  test('both independently crashing is a draw', () => {
    const next = tickSession(s({mode:'rival',ticks:1,body:[c(7,3),c(6,3),c(5,3)],rival:rival([c(0,0),c(1,0),c(1,1)]),obstacles:[obstacle(0,1)]}));
    expect(next.status).toBe('lost'); expect(next.outcome).toBe('draw');
  });
  test('player race ends at ten with double points and normal growth', () => {
    const next = tickSession(s({mode:'rival',score:8,food:c(4,3),rival:rival(),effects:{slow:0,shield:false,double:3}}));
    expect(next.status).toBe('won'); expect(next.outcome).toBe('player-race'); expect(next.score).toBe(10); expect(next.body).toHaveLength(4);
  });
  test('Double score caps at the Rival target instead of displaying an overshoot', () => {
    const next = tickSession(s({mode:'rival',score:9,food:c(4,3),rival:rival(),effects:{slow:0,shield:false,double:3}}));
    expect(next.status).toBe('won'); expect(next.outcome).toBe('player-race');
    expect(next.score).toBe(RIVAL_TARGET); expect(next.body).toHaveLength(4);
  });
  test('rival reaching ten ends the race', () => {
    const next = tickSession(s({mode:'rival',ticks:1,rival:rival(undefined,'left',9),food:c(4,1)}));
    expect(next.status).toBe('lost'); expect(next.outcome).toBe('rival-race'); expect(next.rival!.score).toBe(10); expectFree(next);
  });
  test('shared full board resolves scores without food in either body', () => {
    const next = tickSession(s({mode:'rival',size:3,body:[c(0,0),c(0,1),c(0,2)],food:c(1,0),rival:rival([c(2,0),c(2,1),c(2,2),c(1,2),c(1,1)],'down',1)}),()=>1);
    expect(next.food).toBeNull(); expect(next.status).not.toBe('playing'); expect(next.outcome).toBe('draw'); expectFree(next);
  });
});
