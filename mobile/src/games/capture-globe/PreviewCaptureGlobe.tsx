import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CaptureGlobeIcon } from './CaptureGlobeIcon';

/** The title and play button label the card; its artwork is decorative. */
export function PreviewCaptureGlobe() {
  return <View testID="capture-globe-preview" accessible={false} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" aria-hidden pointerEvents="none" style={styles.preview}>
    <CaptureGlobeIcon/>
  </View>;
}

const styles = StyleSheet.create({
  preview: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
