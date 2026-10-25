const { withAndroidManifest } = require('expo/config-plugins');

const REQUIRED_OPTIONAL_FEATURES = ['android.hardware.camera', 'android.hardware.camera.autofocus'];

function setOptionalCameraFeature(androidManifest) {
  const features = androidManifest.manifest['uses-feature'] ??= [];
  // CAMERA implies rear-camera/autofocus support to store filters unless overridden.
  // Also neutralize any/front entries supplied by dependencies, without adding them.
  for (const feature of features) {
    if (/^android\.hardware\.camera(?:\.(?:autofocus|any|front))?$/.test(feature.$?.['android:name'] ?? '')) {
      feature.$['android:required'] = 'false';
    }
  }
  for (const name of REQUIRED_OPTIONAL_FEATURES) {
    if (!features.some(feature => feature.$?.['android:name'] === name)) {
      features.push({ $: { 'android:name': name, 'android:required': 'false' } });
    }
  }
  return androidManifest;
}

function withOptionalCameraFeature(config) {
  return withAndroidManifest(config, mod => {
    // QR pairing can use the camera, but manual entry remains available on devices
    // without one. Do not exclude camera-less tablets from installation.
    mod.modResults = setOptionalCameraFeature(mod.modResults);
    return mod;
  });
}

module.exports = withOptionalCameraFeature;
module.exports.setOptionalCameraFeature = setOptionalCameraFeature;
