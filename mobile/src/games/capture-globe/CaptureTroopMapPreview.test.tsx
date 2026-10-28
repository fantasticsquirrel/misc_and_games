import React from 'react';
import { render } from '@testing-library/react-native';
import { createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { CaptureTroopMapPreview } from './CaptureTroopMapPreview';
const state=createCaptureGame({mapId:'archipelago',seed:23},['a','b','c'],{random:{integer:()=>23}}),map=getCaptureMap(state.mapId),[from,to]=map.territories;
test('confirmation inset shows map geometry and before/after counts on both territories',()=>{
 const territories={...state.territories,[from!.id]:{owner:'a',troops:8},[to!.id]:{owner:'b',troops:0}};
 const view=render(<CaptureTroopMapPreview mapId={state.mapId} territories={territories} troopPreviews={{[from!.id]:5,[to!.id]:3}}/>);
 expect(view.getByLabelText(`${from!.name}: 8 troops now, 5 left behind after confirmation`)).toBeTruthy();
 expect(view.getByLabelText(`${to!.name}: 0 troops now, 3 troops after confirmation`)).toBeTruthy();
 expect(view.queryAllByRole('button')).toHaveLength(0);
});
test('empty and invalid previews render no confirmation inset',()=>{
 const view=render(<CaptureTroopMapPreview mapId={state.mapId} territories={state.territories} troopPreviews={{missing:3,[from!.id]:NaN}}/>);
 expect(view.queryByTestId('capture-dialog-map-preview')).toBeNull();
});
