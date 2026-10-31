import React,{useState} from 'react';
import {act,fireEvent,render} from '@testing-library/react-native';
import {RoomCodeEntry,normalizeRoomCodeDraft} from './RoomCodeEntry';

function Fixture({join=jest.fn(),watch=jest.fn(),initial=''}:{join?:(code:string)=>void;watch?:(code:string)=>void;initial?:string}){
  const [value,setValue]=useState(initial);
  return <RoomCodeEntry value={value} onChange={setValue} onJoin={join} onWatch={watch}/>;
}

test.each(['AB23','ab23',' \tAb23\u00a0','FAMLY7K2QX'])('normalizes only valid protocol code %p',raw=>{
  expect(normalizeRoomCodeDraft(raw)).toBe(raw.trim().toUpperCase());
});
test.each(['','ABC','ABCDE','AB 23','AB-23','AB01','ABIO','ＡＢ23','áb23','AB23extra','AB23\u200b','SSSß','AB23\nCD'])('rejects rather than repairs invalid code %p',raw=>{
  expect(normalizeRoomCodeDraft(raw)).toBeNull();
});
test('typing, backspace, cursor replacement and repeated native events preserve the raw buffer',()=>{
  const join=jest.fn(),view=render(<Fixture join={join}/>);
  for(const raw of ['a','ab','ab2','ab23','ab2','ac2','ac23','ac23']){
    fireEvent.changeText(view.getByLabelText('Room code'),raw);
    expect(view.getByLabelText('Room code').props.value).toBe(raw);
  }
  expect(join).not.toHaveBeenCalled();
  fireEvent.press(view.getByRole('button',{name:'Join room'}));expect(join).toHaveBeenCalledWith('AC23');
  expect(view.getByLabelText('Room code').props.value).toBe('ac23');
});
test('composition-like intermediate strings are not replaced and valid paste is normalized only on action',()=>{
  const watch=jest.fn(),view=render(<Fixture watch={watch}/>);
  for(const raw of ['a','á','ab',' \tab23\u00a0']){
    fireEvent.changeText(view.getByLabelText('Room code'),raw);expect(view.getByLabelText('Room code').props.value).toBe(raw);
  }
  fireEvent.press(view.getByRole('button',{name:'Watch room'}));expect(watch).toHaveBeenCalledWith('AB23');
});
test('long or invalid paste is never silently truncated into a valid room',()=>{
  const join=jest.fn(),view=render(<Fixture join={join}/>);
  const raw='AB23 '.repeat(30);fireEvent.changeText(view.getByLabelText('Room code'),raw);
  expect(view.getByLabelText('Room code').props.value).toBe(raw);
  fireEvent.press(view.getByRole('button',{name:'Join room'}));expect(join).not.toHaveBeenCalled();
  expect(view.getByText(/Enter the 4-character room code/)).toBeTruthy();
  fireEvent.changeText(view.getByLabelText('Room code'),'AB23');expect(view.queryByText(/Enter the 4-character room code/)).toBeNull();
});
test('keyboard submit uses native final text, not an earlier controlled render; blur never resubmits',()=>{
  const join=jest.fn(),onChange=jest.fn(),view=render(<RoomCodeEntry value="ab2" onChange={onChange} onJoin={join} onWatch={jest.fn()}/>);
  fireEvent(view.getByLabelText('Room code'),'submitEditing',{nativeEvent:{text:'ab23'}});
  expect(join).toHaveBeenCalledTimes(1);expect(join).toHaveBeenCalledWith('AB23');
  expect(view.getByLabelText('Room code').props.onEndEditing).toBeUndefined();
});
test('a button action in the same event batch reads the latest edit before parent rerender',()=>{
  const join=jest.fn(),onChange=jest.fn(),view=render(<RoomCodeEntry value="ab2" onChange={onChange} onJoin={join} onWatch={jest.fn()}/>);
  act(()=>{view.getByLabelText('Room code').props.onChangeText('ab23');fireEvent.press(view.getByRole('button',{name:'Join room'}));});
  expect(join).toHaveBeenCalledWith('AB23');expect(onChange).toHaveBeenCalledWith('ab23');
});
test('external reset updates submit draft, and disabled state cannot submit with keyboard',()=>{
  const join=jest.fn(),change=jest.fn(),watch=jest.fn(),view=render(<RoomCodeEntry value="ab23" onChange={change} onJoin={join} onWatch={watch}/>);
  view.rerender(<RoomCodeEntry value="cd45" onChange={change} onJoin={join} onWatch={watch}/>);
  fireEvent.press(view.getByRole('button',{name:'Join room'}));expect(join).toHaveBeenLastCalledWith('CD45');
  view.rerender(<RoomCodeEntry value="cd45" onChange={change} onJoin={join} onWatch={watch} disabled/>);
  fireEvent(view.getByLabelText('Room code'),'submitEditing',{nativeEvent:{text:'cd45'}});expect(join).toHaveBeenCalledTimes(1);
});
test('keyboard configuration does not transform, truncate, autocorrect or force selection',()=>{
  const view=render(<Fixture/>),props=view.getByLabelText('Room code').props;
  expect(props.autoCapitalize).toBe('none');expect(props.autoCorrect).toBe(false);expect(props.spellCheck).toBe(false);
  expect(props.maxLength).toBeUndefined();expect(props.selection).toBeUndefined();
});
