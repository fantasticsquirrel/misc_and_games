const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
test('native identity, bounded network permission, orientation and real icon', () => {
  assert.ok(fs.existsSync(path.join(root,'mobile/app.json')), 'native app config is required');
  const {expo:a} = read('mobile/app.json');
  assert.equal(a.name,'Little Game Hub'); assert.equal(a.slug,'misc-and-games');
  assert.equal(a.version,'0.1.14'); assert.equal(a.orientation,'default');
  assert.equal(a.android.package,'com.fantasticsquirrel.miscandgames'); assert.equal(a.android.versionCode,15);
  assert.deepEqual(a.android.permissions,['android.permission.INTERNET','android.permission.CAMERA','android.permission.VIBRATE']);
  assert.equal(a.android.usesCleartextTraffic,false);
  assert.ok(a.android.blockedPermissions.includes('android.permission.RECORD_AUDIO'));
  assert.equal(a.owner,'cabbageman2');
  assert.equal(a.extra?.eas?.projectId,'da0a47de-b432-43b9-8f69-5facc501f9ac');
  assert.equal(a.updates?.enabled,false);
  for(const asset of [a.icon,a.android.adaptiveIcon.foregroundImage]) {
    const png = fs.readFileSync(path.join(root,'mobile',asset));
    assert.equal(png.subarray(1,4).toString(),'PNG');
    assert.equal(png.readUInt32BE(16),1024); assert.equal(png.readUInt32BE(20),1024);
  }
});
test('root forwarding, pinned stack and legitimate Android profiles', () => {
  assert.ok(fs.existsSync(path.join(root,'package.json')), 'workspace manifest is required');
  const p = read('package.json'), m = read('mobile/package.json'), lock = read('package-lock.json'), e = read('mobile/eas.json');
  assert.deepEqual(p.workspaces,['mobile','server','packages/*']); assert.equal(p.private,true);
  assert.equal(lock.packages.server.name,'@little-game-hub/server');
  assert.equal(lock.packages.server.dependencies.pg,'8.23.1');
  assert.equal(lock.packages.server.dependencies.ws,'8.22.0');
  for (const manifest of [p, m, lock, lock.packages[''], lock.packages.mobile]) assert.equal(manifest.version,'0.1.14');
  assert.equal(p.scripts.typecheck,'npm run typecheck --workspaces --if-present');
  for(const script of ['test','check:expo','export:android','export:web']) assert.ok(p.scripts[script].includes('mobile'));
  assert.equal(e.cli.version,'21.4.0');
  assert.equal(m.dependencies.expo,'~56.0.24');
  assert.equal(lock.packages.mobile.dependencies.expo,'~56.0.24');
  assert.equal(lock.packages['node_modules/expo'].version,'56.0.24');
  assert.equal(m.dependencies['react-native'],'0.85.3');
  assert.equal(m.dependencies.react,'19.2.3'); assert.equal(m.devDependencies.typescript,'6.0.3');
  assert.equal(e.build.preview.distribution,'internal'); assert.equal(e.build.preview.android.buildType,'apk');
  assert.equal(e.build.production.android.buildType,'app-bundle');
  assert.ok(!Object.values(e.build).some(p => p.developmentClient));
});
test('CI, one lockfile, no-network test setup and generated output hygiene', () => {
  assert.ok(fs.existsSync(path.join(root,'.github/workflows/ci.yml')), 'CI is required');
  const ci=fs.readFileSync(path.join(root,'.github/workflows/ci.yml'),'utf8');
  assert.match(ci,/timeout-minutes: 40\b/,'full eight-viewport AI matrix has enough CI time');
  for(const step of ['runs-on: ubuntu-24.04',"node-version: 22.22.0","java-version: '17'",'postgresql-16','openssl','/usr/lib/postgresql/16/bin/initdb','npm ci','npm run typecheck','npm test','npm run check:expo','npm run export:android','npm run export:web']) assert.ok(ci.includes(step),step);
  const ignore=fs.readFileSync(path.join(root,'.gitignore'),'utf8');
  for(const value of ['node_modules/','android/','ios/','builds/','evidence/','artifacts/','.expo/']) assert.ok(ignore.includes(value),value);
  const jest=fs.readFileSync(path.join(root,'mobile/jest.config.cjs'),'utf8');
  assert.ok(jest.includes('setupFiles:')); assert.ok(jest.includes('no-network.cjs'));
  const setup=fs.readFileSync(path.join(root,'mobile/test/no-network.cjs'),'utf8');
  assert.ok(setup.includes('global.WebSocket = class')); assert.ok(setup.includes('http://127.0.0.1:8081/index.bundle'));
  assert.ok(!fs.existsSync(path.join(root,'mobile/package-lock.json')));
});
