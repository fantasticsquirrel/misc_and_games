import React, { useState } from 'react';
import { act, render } from '@testing-library/react-native';
import {
  rulesForPreset,
  type BattleshipPlacement,
  type BattleshipPreset,
} from '@little-game-hub/game-battleship';
import { BattleshipBoard } from './BattleshipBoard';
import { FleetSetup } from './FleetSetup';

const PRESETS: readonly BattleshipPreset[] = ['classic', 'quick-fleet'];
let nextNativeTag = 700;

type NativeTouch = {
  identifier: number;
  locationX: number;
  locationY: number;
  pageX: number;
  pageY: number;
  target: number;
  timestamp: number;
};

type ResponderEvent = {
  currentTarget: number;
  target: number;
  nativeEvent: NativeTouch & {
    changedTouches: readonly NativeTouch[];
    touches: readonly NativeTouch[];
  };
  persist: jest.Mock<void, []>;
  preventDefault: jest.Mock<void, []>;
  stopPropagation: jest.Mock<void, []>;
  isDefaultPrevented: () => boolean;
  isPropagationStopped: () => boolean;
};

type ResponderHost = ReturnType<ReturnType<typeof render>['getByTestId']>;

function responderEvent(timestamp: number, nativeTag: number, touching: boolean): ResponderEvent {
  const touch: NativeTouch = {
    identifier: 1,
    locationX: 8,
    locationY: 9,
    pageX: 108,
    pageY: 209,
    target: nativeTag,
    timestamp,
  };
  return {
    currentTarget: nativeTag,
    target: nativeTag,
    nativeEvent: {
      ...touch,
      changedTouches: [touch],
      touches: touching ? [touch] : [],
    },
    persist: jest.fn(),
    preventDefault: jest.fn(),
    stopPropagation: jest.fn(),
    isDefaultPrevented: () => false,
    isPropagationStopped: () => false,
  };
}

function nativeContact(host: ResponderHost, terminal: 'release' | 'terminate', terminalTimestamp: number) {
  const nativeTag = nextNativeTag++;
  const grant = responderEvent(terminalTimestamp - 40, nativeTag, true);
  const end = responderEvent(terminalTimestamp, nativeTag, false);

  expect(host.type).toBe('View');
  expect(host.props.onStartShouldSetResponder()).toBe(true);
  act(() => { host.props.onResponderGrant(grant); });
  expect(grant.persist).toHaveBeenCalledTimes(1);

  if (terminal === 'terminate') {
    expect(host.props.onResponderTerminationRequest()).toBe(true);
    act(() => { host.props.onResponderTerminate(end); });
  } else {
    act(() => { host.props.onResponderRelease(end); });
  }
  return { grant, end };
}

function Harness({ preset, onDraft, onReady }: {
  preset: BattleshipPreset;
  onDraft: jest.Mock;
  onReady: jest.Mock;
}) {
  const [draft, setDraft] = useState<readonly BattleshipPlacement[]>([]);
  return <FleetSetup
    playerNumber={1}
    rules={rulesForPreset(preset)}
    draft={draft}
    size={300}
    onChange={next => {
      onDraft(next);
      setDraft(next);
    }}
    onReady={onReady}
  />;
}

describe.each(PRESETS)('%s native Pressability responder path', preset => {
  test('terminated board contact is suppressed; a released contact preserves its native-only timestamp', () => {
    const onPress = jest.fn();
    const view = render(<BattleshipBoard rules={rulesForPreset(preset)} mode="setup" size={300} onPress={onPress} />);
    const cell = view.getByTestId('battleship-cell-B2');

    const canceled = nativeContact(cell, 'terminate', 1_040);
    expect('timeStamp' in canceled.end).toBe(false);
    expect(onPress).not.toHaveBeenCalled();

    const completed = nativeContact(cell, 'release', 2_040);
    expect('timeStamp' in completed.end).toBe(false);
    expect(completed.end.nativeEvent.timestamp).toBe(2_040);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenLastCalledWith({ row: 1, col: 1 }, { timestamp: 2_040 });
  });

  test('cancellation leaves preview and draft untouched; the next release previews without commit', () => {
    const onDraft = jest.fn(), onReady = jest.fn();
    const view = render(<Harness preset={preset} onDraft={onDraft} onReady={onReady} />);

    nativeContact(view.getByTestId('battleship-cell-C3'), 'terminate', 3_040);
    expect(view.getByText('Draft · A1 · horizontal')).toBeTruthy();
    expect(onDraft).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();

    nativeContact(view.getByTestId('battleship-cell-D2'), 'release', 4_040);
    expect(view.getByText('Draft · D2 · horizontal')).toBeTruthy();
    expect(onDraft).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
    expect(view.getByText(`0 of ${rulesForPreset(preset).ships.length} ships saved`)).toBeTruthy();
  });

  test('same-cell releases rotate only the preview; fast different-cell releases only move it', () => {
    const sameDraft = jest.fn(), sameReady = jest.fn();
    const same = render(<Harness preset={preset} onDraft={sameDraft} onReady={sameReady} />);
    nativeContact(same.getByTestId('battleship-cell-B2'), 'release', 5_000);
    nativeContact(same.getByTestId('battleship-cell-B2'), 'release', 5_220);
    expect(same.getByText('Draft · B2 · vertical')).toBeTruthy();
    expect(sameDraft).not.toHaveBeenCalled();
    expect(sameReady).not.toHaveBeenCalled();

    same.unmount();
    const differentDraft = jest.fn(), differentReady = jest.fn();
    const different = render(<Harness preset={preset} onDraft={differentDraft} onReady={differentReady} />);
    nativeContact(different.getByTestId('battleship-cell-B2'), 'release', 6_000);
    nativeContact(different.getByTestId('battleship-cell-C2'), 'release', 6_080);
    expect(different.getByText('Draft · C2 · horizontal')).toBeTruthy();
    expect(differentDraft).not.toHaveBeenCalled();
    expect(differentReady).not.toHaveBeenCalled();
  });

  test('a terminated contact between completed same-cell taps is not counted as a tap', () => {
    const onDraft = jest.fn(), onReady = jest.fn();
    const view = render(<Harness preset={preset} onDraft={onDraft} onReady={onReady} />);
    const cell = view.getByTestId('battleship-cell-C2');

    const first = nativeContact(cell, 'release', 9_000);
    expect('timeStamp' in first.end).toBe(false);
    expect(view.getByText('Draft · C2 · horizontal')).toBeTruthy();
    const canceled = nativeContact(cell, 'terminate', 9_100);
    expect('timeStamp' in canceled.end).toBe(false);
    expect(view.getByText('Draft · C2 · horizontal')).toBeTruthy();
    const second = nativeContact(cell, 'release', 9_220);
    expect('timeStamp' in second.end).toBe(false);
    expect(view.getByText('Draft · C2 · vertical')).toBeTruthy();
    expect(onDraft).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
  });
});
