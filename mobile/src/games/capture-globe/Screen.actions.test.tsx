import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { applyCaptureAction, createCaptureGame, getCaptureMap, type CaptureState } from '@little-game-hub/game-capture-globe';
import { Button } from '../../components/ui';
import { createStore, emptyData } from '../../storage/store';
import { GlobeMap } from './GlobeMap';
import Screen from './Screen';

const random = { integer: () => 91 };
beforeEach(() => jest.useFakeTimers());
afterEach(() => { cleanup(); jest.restoreAllMocks(); jest.useRealTimers(); });
function fixture(options: { phase?: CaptureState['phase']; targetTroops?: number; fortified?:boolean; rngDraws?:number } = {}) {
  const base = createCaptureGame({ mapId: 'globe', seed: 91 }, ['seat_1', 'seat_2', 'seat_3'], { random });
  const map = getCaptureMap(base.mapId), from = map.territories[0]!, to = map.territories.find(item => item.id === from.adjacent[0])!;
  const distant = map.territories.find(item => item.id !== from.id && !from.adjacent.includes(item.id))!;
  let state: CaptureState = { ...base, phase: options.phase ?? 'trade', reinforcements: options.phase === 'attack'||options.phase==='fortify' ? 0 : 3, fortifiedThisTurn:options.fortified??false,rngDraws:options.rngDraws??base.rngDraws, territories: { ...base.territories,
    [from.id]: { owner: 'seat_1', troops: 10 }, [to.id]: { owner: options.phase==='fortify'?'seat_1':'seat_2', troops: options.targetTroops ?? 1 }, [distant.id]: { owner: 'seat_2', troops: 1 },
  } };
  // A legal saved state with a deterministic winning first roll, without a UI debug API.
  for (let seed = 1; seed < 100; seed += 1) {
    const candidate = { ...state, rngState: seed };
    const result = applyCaptureAction({ ...candidate, phase: 'attack', reinforcements: 0 }, 'seat_1', { type: 'attack', from: from.id, to: to.id, dice: 3 }, { commandId: 'fixture', nowMs: 0, random });
    if (result.accepted && result.state.phase === 'occupy') { state = candidate; break; }
  }
  const lone = map.territories.find(item => ![from.id, to.id, distant.id].includes(item.id))!;
  state = { ...state, territories: { ...state.territories, [lone.id]: { owner: 'seat_1', troops: 1 } } };
  const data = emptyData();
  data.sessions['capture-globe'] = { version: 1, state: { state, seats: [{ kind: 'human', level: 3 }, { kind: 'computer', level: 3 }, { kind: 'computer', level: 3 }], held: false } };
  const store = createStore({ getItem: async () => null, setItem: async () => undefined });
  return { view: render(<Screen store={store} data={data}/>), store, state, from, to, distant, lone };
}

test('guides a complete cards, split deployment, attack, occupation and fortification turn', () => {
  const { view, from, to, distant } = fixture();
  const press = (label: string) => fireEvent.press(view.getByRole('button', { name: label }));
  const territory = (id: string) => fireEvent.press(view.getByTestId(`territory-${id}`));
  expect(view.getByTestId('capture-seat-identity')).toHaveTextContent('Your turn · P1 · Rust');
  expect(view.getByTestId('selection-summary')).toHaveTextContent(/Select your territory to deploy/);
  expect(view.queryByRole('button', { name: 'Resign' })).toBeNull();
  territory(to.id);
  expect(view.getByTestId('selection-summary')).toHaveTextContent(new RegExp(to.name));
  expect(view.getByTestId('capture-next-action')).toHaveTextContent(/is not yours/);
  territory(to.id);
  expect(view.getByRole('button', { name: 'Choose amount' })).toBeDisabled();
  expect(view.getByTestId('capture-next-action')).toHaveTextContent(/is not yours/);
  territory(from.id); press('Choose amount');
  expect(view.getByText(`Deploy to ${from.name} · 10 troops now.`)).toBeTruthy();
  fireEvent.changeText(view.getByLabelText('troops amount'), '2');
  expect(view.getByText('12 troops after deployment; 1 reinforcements left to place.')).toBeTruthy();
  press('Confirm 2 troops');
  expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('12');
  expect(view.queryByRole('button', { name: 'Begin attacks' })).toBeNull();
  territory(from.id); press('Deploy all here');
  expect(view.queryByRole('button', { name: 'Begin attacks' })).toBeNull();
  expect(view.getByRole('button', { name: 'Finish attacks' })).toBeEnabled();
  territory(from.id);
  expect(view.getByTestId('capture-next-action')).toHaveTextContent(new RegExp(`From ${from.name}`));
  territory(distant.id);
  expect(view.getByTestId('capture-next-action')).toHaveTextContent(/is not adjacent/);
  expect(view.UNSAFE_getByType(GlobeMap).props.selected).toBe(from.id);
  territory(to.id);
  expect(view.getByText(`${from.name} (13 troops) → ${to.name} (1 troops).`)).toBeTruthy();
  press('Close');
  expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('13');
  territory(to.id); press('Confirm 3 dice');
  expect(view.getByRole('header',{name:'Choose occupation troops'})).toBeTruthy();
  press('Close');
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Attackers lost 0  ·  Defenders lost 1');
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Defences cleared — occupy to capture');
  expect(view.getByTestId('selection-summary')).toHaveTextContent(new RegExp(`Captured ${to.name}`));
  const occupation = view.getByRole('button', { name: /^Choose occupation/ });
  fireEvent.press(occupation);
  expect(view.getByText(`Occupy ${to.name} from ${from.name}.`)).toBeTruthy();
  press('Confirm 3 troops');
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain(`CAPTURED: ${to.name}`);
  expect(view.getByTestId('capture-battle-result').props.accessibilityLabel).toContain('Defenders lost 1');
  expect(view.getByTestId(`capture-owner-${to.id}`)).toHaveTextContent('P1');
  expect(view.getByTestId(`capture-troops-${to.id}`)).toHaveTextContent('3');
  press('Finish attacks'); territory(from.id); territory(to.id);
  expect(view.getByText(`Fortify: ${from.name} → ${to.name}.`)).toBeTruthy();
  expect(view.getByText(/Confirming this move ends your turn/)).toBeTruthy();
  press('Minimum'); press('Confirm 1 troops');
  expect(view.getByTestId(`capture-troops-${to.id}`)).toHaveTextContent('4');
  expect(view.getByText(/Turn 2 · Player 2/)).toBeTruthy();
  expect(view.getByRole('button', { name: 'Computer moving…' })).toBeDisabled();
});

test('cancel and repeated stale amount confirmations cannot deploy twice', () => {
  const { view, from } = fixture();
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  fireEvent.press(view.getByRole('button', { name: 'Choose amount' }));
  fireEvent.press(view.getByRole('button', { name: 'Close' }));
  expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('10');
  fireEvent.press(view.getByRole('button', { name: 'Choose amount' }));
  fireEvent.changeText(view.getByLabelText('troops amount'), '1');
  const confirm = view.UNSAFE_getAllByType(Button).find(button => button.props.label === 'Confirm 1 troops')!.props.onPress;
  act(() => { confirm(); confirm(); });
  expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('11');
  expect(view.getByText(/Deploy · 2 troops/)).toBeTruthy();
});

test('one-troop sources explain the rule and the player can skip attack and fortify', () => {
  const { view, from, lone } = fixture();
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  fireEvent.press(view.getByRole('button', { name: 'Deploy all here' }));
  fireEvent.press(view.getByTestId(`territory-${lone.id}`));
  expect(view.getByTestId('capture-next-action')).toHaveTextContent(/must keep its last troop/);
  expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([]);
  fireEvent.press(view.getByRole('button', { name: 'Finish attacks' }));
  expect(view.getByTestId('selection-summary')).toHaveTextContent(/End turn without moving/);
  fireEvent.press(view.getByRole('button', { name: 'End turn' }));
  if(view.queryByRole('button',{name:'End without fortifying'}))fireEvent.press(view.getByRole('button',{name:'End without fortifying'}));
  expect(view.getByText(/Turn 2 · Player 2/)).toBeTruthy();
  // Live computers start automatically; no human readiness or action is offered.
  expect(view.getByRole('button', { name: 'Computer moving…' })).toBeDisabled();
  expect(view.UNSAFE_getByType(GlobeMap).props.disabled).toBe(true);
  expect(view.queryByRole('button', { name: 'Deploy troops' })).toBeNull();
});


test('a surviving battle keeps the attacking source so the next roll needs only a target tap', () => {
  const { view, from, to } = fixture({ phase: 'attack', targetTroops: 3 });
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  fireEvent.press(view.getByTestId(`territory-${to.id}`));
  fireEvent.press(view.getByRole('button', { name: 'Confirm 3 dice' }));
  expect(view.UNSAFE_getByType(GlobeMap).props.selected).toBe(from.id);
  expect(view.getByTestId('capture-next-action')).toHaveTextContent(new RegExp(`From ${from.name}`));
  fireEvent.press(view.getByTestId(`territory-${to.id}`));
  expect(view.getByRole('header', { name: 'Choose attack dice' })).toBeTruthy();
});

test('territory popup exposes a legal deploy and opens amount choice without placing troops', () => {
  const {view,from,to}=fixture();
  fireEvent.press(view.getByTestId(`territory-${to.id}`));
  expect(view.UNSAFE_getByType(GlobeMap).props.territoryActions).toEqual([]);
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  const props=view.UNSAFE_getByType(GlobeMap).props;
  expect(props.territoryActions).toEqual(['deploy']);
  act(()=>props.onTerritoryAction('deploy'));
  expect(view.getByText(`Deploy to ${from.name} · 10 troops now.`)).toBeTruthy();
  expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('10');
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  act(()=>props.onTerritoryAction('deploy'));
  expect(view.queryByText(`Deploy to ${from.name} · 10 troops now.`)).toBeNull();
});

test('territory attack shortcut selects destinations and leaves dice confirmation explicit',()=>{
  const {view,from,to,lone}=fixture({phase:'attack'});
  fireEvent.press(view.getByTestId(`territory-${lone.id}`));
  expect(view.UNSAFE_getByType(GlobeMap).props.territoryActions).toEqual([]);
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  const props=view.UNSAFE_getByType(GlobeMap).props;
  expect(props.territoryActions).toEqual(['attack']);
  act(()=>props.onTerritoryAction('attack'));
  expect(view.queryByText(/Choose dice:/)).toBeNull();
  fireEvent.press(view.getByTestId(`territory-${to.id}`));
  expect(view.getByRole('button',{name:'Confirm 3 dice'})).toBeTruthy();
  expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('10');
});

 test('territory shortcut hides attack when RNG budget makes every roll illegal',()=>{
  const {view,from}=fixture({phase:'attack',rngDraws:Number.MAX_SAFE_INTEGER});
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  expect(view.UNSAFE_getByType(GlobeMap).props.territoryActions).toEqual([]);
  expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([]);
});

 test('fortify shortcut requires a legal connected move and opens no automatic transfer',()=>{
  const {view,from,to}=fixture({phase:'fortify'});
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  const props=view.UNSAFE_getByType(GlobeMap).props;
  expect(props.territoryActions).toEqual(['fortify']);
  act(()=>props.onTerritoryAction('fortify'));
  fireEvent.press(view.getByTestId(`territory-${to.id}`));
  expect(view.getByText(`Fortify: ${from.name} → ${to.name}.`)).toBeTruthy();
  expect(view.getByTestId(`capture-troops-${from.id}`,{includeHiddenElements:true})).toHaveTextContent('10');
});
 test('already-used fortification offers no territory shortcut',()=>{
  const {view,from}=fixture({phase:'fortify',fortified:true});
  fireEvent.press(view.getByTestId(`territory-${from.id}`));
  expect(view.UNSAFE_getByType(GlobeMap).props.territoryActions).toEqual([]);
  expect(view.UNSAFE_getByType(GlobeMap).props.legalTargets).toEqual([]);
});

test('offline attack result can be dismissed without changing confirmed troops, selection or saved feedback',()=>{
  const {view,from,to}=fixture({phase:'attack'});
  fireEvent.press(view.getByTestId(`territory-${from.id}`));fireEvent.press(view.getByTestId(`territory-${to.id}`));
  fireEvent.press(view.getByRole('button',{name:'Confirm 3 dice'}));
  // Occupation remains an explicit decision; close it before reading the banner.
  fireEvent.press(view.getByRole('button',{name:'Close'}));
  const before=view.UNSAFE_getByType(GlobeMap).props;
  expect(view.getByTestId('capture-battle-result')).toBeTruthy();
  fireEvent.press(view.getByRole('button',{name:'Dismiss attack result'}));
  expect(view.queryByTestId('capture-battle-result')).toBeNull();
  expect(view.UNSAFE_getByType(GlobeMap).props.territories).toEqual(before.territories);
  expect(view.UNSAFE_getByType(GlobeMap).props.selected).toBe(before.selected);
  expect(view.getByRole('button',{name:/Choose occupation/})).toBeEnabled();
});
