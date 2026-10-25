const test = require('node:test');
const assert = require('node:assert/strict');
const root = require('../package.json');
const mobile = require('../mobile/package.json');
const app = require('../mobile/app.json').expo;
const eas = require('../mobile/eas.json');

const template = 'expo-template-bare-minimum@56.0.37';
const prebuildCommand = `prebuild --no-install --template ${template}`;

test('local and EAS prebuilds select the same exact SDK-56 template', () => {
  assert.equal(mobile.scripts['prebuild:android'],
    `expo prebuild --platform android --no-install --template ${template}`);
  assert.equal(eas.build.preview.prebuildCommand, prebuildCommand);
  assert.equal(eas.build.production.prebuildCommand, prebuildCommand);
  assert.equal(mobile.dependencies.expo, '~56.0.23');
  assert.equal(mobile.dependencies['react-native'], '0.85.3');
  assert.equal(mobile.dependencies.react, '19.2.3');
});

test('template pin preserves provider CLI, signing defaults and distribution profiles', () => {
  assert.deepEqual(eas, {
    cli: { version: '21.4.0', appVersionSource: 'local' },
    build: {
      preview: {
        distribution: 'internal', environment: 'preview', prebuildCommand,
        android: { buildType: 'apk' },
      },
      production: {
        environment: 'production', prebuildCommand,
        android: { buildType: 'app-bundle' },
      },
    },
  });
});

test('native prebuild pin does not advance the approved app identity or release version', () => {
  assert.equal(root.version, '0.1.14');
  assert.equal(mobile.version, root.version);
  assert.equal(app.version, root.version);
  assert.equal(app.android.versionCode, 15);
  assert.equal(app.android.package, 'com.fantasticsquirrel.miscandgames');
  assert.equal(app.owner, 'cabbageman2');
  assert.equal(app.extra.eas.projectId, 'da0a47de-b432-43b9-8f69-5facc501f9ac');
});

test('native build configuration preserves the application privacy and security boundary', () => {
  assert.equal(app.orientation, 'default');
  assert.equal(app.updates.enabled, false);
  assert.equal(app.android.allowBackup, false);
  assert.equal(app.android.usesCleartextTraffic, false);
  assert.deepEqual(app.android.permissions, ['android.permission.INTERNET', 'android.permission.CAMERA']);
  assert.equal(mobile.dependencies['expo-camera'], '56.0.8');
  assert.deepEqual(app.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-camera'), [
    'expo-camera', {cameraPermission: 'Allow Game Hub to scan the pairing QR on your computer.', recordAudioAndroid: false, barcodeScannerEnabled: true, microphonePermission: false},
  ]);
  assert.deepEqual([...app.android.blockedPermissions].sort(), [
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.RECORD_AUDIO',
    'android.permission.SYSTEM_ALERT_WINDOW',
    'android.permission.USE_BIOMETRIC',
    'android.permission.USE_FINGERPRINT',
    'android.permission.VIBRATE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
  ]);
});
