const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { AndroidConfig, withStaticPlugin, XML } = require('expo/config-plugins');
const { setOptionalCameraFeature } = require('../mobile/plugins/withOptionalCameraFeature');
const app = require('../mobile/app.json').expo;

const cameraName = 'android.hardware.camera';
const optionalCamera = { $: { 'android:name': cameraName, 'android:required': 'false' } };
const optionalFocus = { $: { 'android:name': 'android.hardware.camera.autofocus', 'android:required': 'false' } };
const pluginPath = './plugins/withOptionalCameraFeature';
const projectRoot = path.resolve(__dirname, '../mobile');

function fixture() {
  return {
    manifest: {
      $: {
        'xmlns:android': 'http://schemas.android.com/apk/res/android',
        'xmlns:tools': 'http://schemas.android.com/tools',
        package: app.android.package,
      },
      'uses-permission': [{ $: { 'android:name': 'android.permission.INTERNET' } }],
      'uses-feature': [{ $: { 'android:glEsVersion': '0x00020000', 'android:required': 'true' } }],
      application: [{
        $: { 'android:name': '.MainApplication', 'android:allowBackup': 'false', 'android:usesCleartextTraffic': 'false' },
        activity: [{ $: { 'android:name': '.MainActivity', 'android:screenOrientation': 'unspecified' } }],
      }],
      queries: [{ package: [{ $: { 'android:name': 'com.example.visible' } }] }],
    },
  };
}

test('optional camera helper adds optional rear-camera and autofocus features when absent', () => {
  for (const manifest of [{}, { 'uses-feature': [] }]) {
    const input = { manifest };
    assert.equal(setOptionalCameraFeature(input), input);
    assert.deepEqual(input, { manifest: { 'uses-feature': [optionalCamera, optionalFocus] } });
    const once = structuredClone(input);
    setOptionalCameraFeature(input);
    assert.deepEqual(input, once, 'reapplying the helper must not duplicate the feature');
    assert.equal(input.manifest['uses-permission'], undefined, 'a feature must not grant permission');
  }
});

test('existing optional, required and implicitly required camera declarations become optional in place', () => {
  for (const required of ['false', 'true', undefined]) {
    const input = fixture();
    const camera = { $: { 'android:name': cameraName, 'android:version': '1' } };
    if (required !== undefined) camera.$['android:required'] = required;
    input.manifest['uses-feature'].push(camera);
    const expected = structuredClone(input);
    expected.manifest['uses-feature'][1].$['android:required'] = 'false';
    expected.manifest['uses-feature'].push(optionalFocus);

    setOptionalCameraFeature(input);
    assert.deepEqual(input, expected);
    assert.equal(input.manifest['uses-feature'][1], camera, 'preserve the existing node');
    setOptionalCameraFeature(input);
    assert.deepEqual(input, expected, 'existing declarations remain idempotent');
  }
});

test('duplicate existing camera declarations cannot leave a required camera entry behind', () => {
  const input = { manifest: { 'uses-feature': [
    { $: { 'android:name': cameraName, 'android:required': 'true' } },
    structuredClone(optionalCamera),
  ] } };
  setOptionalCameraFeature(input);
  assert.deepEqual(input.manifest['uses-feature'], [optionalCamera, optionalCamera, optionalFocus]);
  const once = structuredClone(input);
  setOptionalCameraFeature(input);
  assert.deepEqual(input, once);
});

test('helper preserves unrelated features, permissions, application settings and manifest entries', () => {
  const input = fixture();
  AndroidConfig.Permissions.addBlockedPermissions(input, app.android.blockedPermissions);
  const expected = structuredClone(input);
  expected.manifest['uses-feature'].push(optionalCamera, optionalFocus);

  setOptionalCameraFeature(input);
  assert.deepEqual(input, expected);
  assert.deepEqual(input.manifest['uses-permission'].filter(entry => entry.$['tools:node'] !== 'remove'), [
    { $: { 'android:name': 'android.permission.INTERNET' } },
  ]);
});

test('app config resolves and runs the real local Android manifest plugin idempotently', async () => {
  assert.deepEqual(app.plugins.filter(plugin=>typeof plugin === 'string'), ['expo-status-bar', 'expo-secure-store', pluginPath]);
  const config = withStaticPlugin(structuredClone(app), {
    projectRoot,
    plugin: app.plugins.find(entry => entry === pluginPath),
  });
  const { mods, ...unchangedConfig } = config;
  assert.deepEqual(unchangedConfig, app, 'plugin registration must not alter app settings');
  assert.deepEqual(Object.keys(mods), ['android']);
  assert.deepEqual(Object.keys(mods.android), ['manifest']);

  const original = fixture();
  AndroidConfig.Permissions.addBlockedPermissions(original, app.android.blockedPermissions);
  const expected = structuredClone(original);
  expected.manifest['uses-feature'].push(optionalCamera, optionalFocus);
  const request = {
    ...config,
    modRequest: { projectRoot, platformProjectRoot: path.join(projectRoot, 'android'), platform: 'android', modName: 'manifest' },
    modResults: original,
  };
  const once = await mods.android.manifest(request);
  assert.deepEqual(once.modResults, expected);
  const twice = await mods.android.manifest(once);
  assert.deepEqual(twice.modResults, expected);

  const xml = XML.format(twice.modResults);
  assert.match(xml, /<uses-feature android:name="android.hardware.camera" android:required="false"\s*\/>/);
  for (const name of app.android.blockedPermissions) {
    const entries = twice.modResults.manifest['uses-permission'].filter(entry => entry.$['android:name'] === name);
    assert.deepEqual(entries, [{ $: { 'android:name': name, 'tools:node': 'remove' } }]);
  }
});


test('dependency any/front declarations stay optional alongside rear camera and autofocus', () => {
  const input = {manifest: {'uses-feature': [
    {$: {'android:name': 'android.hardware.camera.any', 'android:required': 'true'}},
    {$: {'android:name': 'android.hardware.camera.front'}},
  ]}};
  setOptionalCameraFeature(input);
  assert.equal(input.manifest['uses-feature'].length, 4);
  assert.ok(input.manifest['uses-feature'].every(feature=>feature.$['android:required'] === 'false'));
  const once = structuredClone(input);setOptionalCameraFeature(input);assert.deepEqual(input, once);
});
