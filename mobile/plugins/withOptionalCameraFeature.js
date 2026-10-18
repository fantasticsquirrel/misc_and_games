const { withAndroidManifest } = require('expo/config-plugins');

const CAMERA_FEATURE = 'android.hardware.camera';

function setOptionalCameraFeature(androidManifest) {
  const features = androidManifest.manifest['uses-feature'] ??= [];
  const cameraFeatures = features.filter(feature => feature.$?.['android:name'] === CAMERA_FEATURE);

  if (cameraFeatures.length === 0) {
    features.push({ $: { 'android:name': CAMERA_FEATURE, 'android:required': 'false' } });
  } else {
    for (const feature of cameraFeatures) feature.$['android:required'] = 'false';
  }

  return androidManifest;
}

function withOptionalCameraFeature(config) {
  return withAndroidManifest(config, mod => {
    // CAMERA stays blocked in app.json. Lint also inspects its generated removal
    // marker, so declare that camera hardware is optional without granting access.
    mod.modResults = setOptionalCameraFeature(mod.modResults);
    return mod;
  });
}

module.exports = withOptionalCameraFeature;
module.exports.setOptionalCameraFeature = setOptionalCameraFeature;
