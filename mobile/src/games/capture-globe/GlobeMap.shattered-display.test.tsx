import React from 'react';
import { cleanup, render } from '@testing-library/react-native';
import { Path } from 'react-native-svg';
import { captureGeometryPath, createCaptureGame, getCaptureMap } from '@little-game-hub/game-capture-globe';
import { GlobeMap } from './GlobeMap';
import { CaptureTroopMapPreview } from './CaptureTroopMapPreview';

afterEach(cleanup);

for (const mapId of ['shattered-reaches-v2', 'earth-classic-v1'] as const) {
  test(`${mapId} renders exact boundary-only geometry when present, preserving the Classic Earth path otherwise`, () => {
    const players = ['a', 'b'];
    const state = createCaptureGame({ mapId, seed: 91 }, players, { random: { integer: () => 0 } });
    const map = getCaptureMap(mapId), territory = map.territories[0]!;
    const path = captureGeometryPath(territory.displayGeometry ?? territory.geometry);
    if (mapId === 'shattered-reaches-v2') expect(path).not.toBe(captureGeometryPath(territory.geometry));
    else expect(territory.displayGeometry).toBeUndefined();
    const view = render(<GlobeMap mapId={mapId} territories={state.territories} players={players} selected={territory.id} onTerritory={jest.fn()}/>);
    expect(view.getByTestId(`capture-shape-${territory.id}`).props.d).toBe(path);
    expect(view.getByTestId('capture-selected-outline').props.d).toBe(path);
    view.unmount();
    const preview = render(<CaptureTroopMapPreview mapId={mapId} territories={state.territories} troopPreviews={{ [territory.id]: 2 }}/>);
    expect(preview.UNSAFE_getByType(Path).props.d).toBe(path);
  });
}
