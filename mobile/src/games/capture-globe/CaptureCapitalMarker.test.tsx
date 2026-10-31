import React from 'react';
import {render} from '@testing-library/react-native';
import {processColor} from 'react-native';
import {CaptureCapitalMarker} from './CaptureCapitalMarker';
test('occupied capital has original flag and a distinct crossed holder flag, without abbreviations',()=>{
 const view=render(<CaptureCapitalMarker territoryId="one" originalSeat={0} currentSeat={1} originalColor="#ffd666" currentColor="#123456" occupied/>);
 expect(view.getByTestId('capture-capital-origin-one').props.fill).toEqual({type:0,payload:processColor('#ffd666')});
 expect(view.getByTestId('capture-capital-occupation-one').props.fill).toEqual({type:0,payload:processColor('#123456')});
 expect(view.queryByText(/CAP|OCC/)).toBeNull();
 expect(view.getByTestId('capture-capital-flag-one').props.width).toBe(40);
});
test('recapture removes crossed occupation standard without changing permanent origin',()=>{
 const props={territoryId:'one',originalSeat:0,currentSeat:1,originalColor:'#ffd666',currentColor:'#123456'};
 const view=render(<CaptureCapitalMarker {...props} occupied/>);
 view.rerender(<CaptureCapitalMarker {...props} currentSeat={0} currentColor="#ffd666" occupied={false}/>);
 expect(view.queryByTestId('capture-capital-occupation-one')).toBeNull();expect(view.getByTestId('capture-capital-origin-one').props.fill).toEqual({type:0,payload:processColor('#ffd666')});
});
test('neutral holder keeps distinct flag and marker does not intercept map taps',()=>{
 const view=render(<CaptureCapitalMarker territoryId="one" originalSeat={2} currentSeat={-1} originalColor="#a00" currentColor="#68736c" occupied/>);
 expect(view.getByTestId('capture-capital-occupation-one').props.fill).toEqual({type:0,payload:processColor('#68736c')});expect(view.getByTestId('capture-capital-one').props.pointerEvents).toBe('none');
});
