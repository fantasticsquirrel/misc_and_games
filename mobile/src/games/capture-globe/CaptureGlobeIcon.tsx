import React from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';

export const CAPTURE_GLOBE_ICON_COLORS = {
  ink: '#24302b', paper: '#f5f0e1', ocean: '#b8c7c2',
  olive: '#788454', gold: '#9d8249', rust: '#b7624e',
} as const;
const { ink, paper, ocean, olive, gold, rust } = CAPTURE_GLOBE_ICON_COLORS;

/** Original, code-native hub artwork. Geography is intentionally simplified,
 * not a playable map. Bold coastlines and the flag survive small icon sizes. */
export function CaptureGlobeIcon({ size = 164 }: { size?: number }) {
  return <Svg testID="capture-globe-icon" width={size} height={size} viewBox="0 0 160 160"
    accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
    <Circle cx={77} cy={87} r={59} fill={ocean}/>
    <G fill="none" stroke="#718b83" strokeWidth={1.5} opacity={0.7}>
      <Path d="M23 65Q77 43 131 65M19 91Q77 113 135 91M30 123Q77 139 124 123"/>
      <Path d="M77 28C48 51 48 122 77 146M77 28C106 51 106 122 77 146"/>
    </G>

    <G stroke={ink} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round">
      <Path testID="capture-globe-north-america" fill={olive}
        d="M30 52L39 42 51 37 62 39 65 46 58 52 62 59 54 66 53 75 46 79 41 72 32 68 27 60Z"/>
      <Path fill={gold} d="M66 34L78 32 83 37 79 48 72 52 67 45Z"/>
      <Path testID="capture-globe-south-america" fill={olive}
        d="M49 80L61 82 71 89 78 94 76 104 70 111 66 124 58 135 54 128 55 115 49 106 46 92Z"/>
      <Path testID="capture-globe-eurasia" fill={gold}
        d="M89 43L98 39 112 42 122 50 130 61 125 69 116 66 112 73 104 72 98 66 89 67 85 60 91 53Z"/>
      <Path testID="capture-globe-africa" fill={rust}
        d="M91 73L107 72 117 82 116 93 110 100 105 114 98 120 93 109 92 100 84 93 83 82Z"/>
    </G>

    <G fill="none" stroke={paper} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">
      <Path d="M32 58L44 56 50 62 58 60M44 56L47 42M50 62L46 73"/>
      <Path d="M49 96L61 98 71 89M61 98L65 109 55 115"/>
      <Path d="M92 54L103 56 107 46M103 56L112 66"/>
      <Path d="M86 86L101 89 113 84M101 89L100 106 107 109"/>
    </G>

    <Circle cx={77} cy={87} r={59} fill="none" stroke={ink} strokeWidth={3.5}/>
    {/* A planted pennant says "capture" without lettering or tiny troop counts. */}
    <Path d="M117 61V16" fill="none" stroke={paper} strokeWidth={8} strokeLinecap="round"/>
    <Path testID="capture-globe-flag" d="M117 17C128 10 136 26 149 19L145 43C134 50 127 34 117 41Z"
      fill={rust} stroke={paper} strokeWidth={7} strokeLinejoin="round"/>
    <Path d="M117 17C128 10 136 26 149 19L145 43C134 50 127 34 117 41Z"
      fill={rust} stroke={ink} strokeWidth={3} strokeLinejoin="round"/>
    <Path d="M117 61V16" fill="none" stroke={ink} strokeWidth={3.5} strokeLinecap="round"/>
  </Svg>;
}
