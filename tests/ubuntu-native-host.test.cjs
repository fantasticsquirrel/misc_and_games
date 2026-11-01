const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

test('root gates execute the native host Python controller/helper/package regressions', () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts;
  assert.match(scripts['test:ubuntu-host'] || '', /python3 -m unittest discover -s deploy\/lan-server\/test -p '\*_test\.py' -v/);
  assert.match(scripts.test, /npm run test:ubuntu-host/);
  assert.match(scripts.test, /^npm run build --workspaces --if-present && node --test/);
});

test('privileged host fixtures are explicit and run under sudo in CI, not ordinary npm test', () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts;
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.match(scripts['test:ubuntu-host-admin'] || '', /python3 -m unittest discover -s deploy\/lan-server\/test -p '\*_privileged\.py' -v/);
  assert.doesNotMatch(scripts.test, /test:ubuntu-host-admin/);
  assert.match(workflow, /sudo env PATH="\$PATH"[\s\S]*?npm run test:ubuntu-host-admin/);
  assert.ok(fs.existsSync(path.join(root, 'deploy/lan-server/test/admin_privileged.py')));
  assert.ok(fs.existsSync(path.join(root, 'deploy/lan-server/test/preview_privileged.py')));
});

test('privileged repair gate obtains the independently pinned predecessor and executable root-private fixtures', () => {
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.match(workflow, /gh release download little-game-hub-host-v0\.1\.14-test\.2/);
  assert.ok(workflow.includes('2b69f086d4554ad41b7acf42a4551d1b42e90657eb2dfa5e395c137e4f0040cb'));
  assert.match(workflow, /sha256sum --check --strict/);
  assert.match(workflow, /dpkg-deb --extract/);
  assert.match(workflow, /LGH_TEST_LEGACY_BUNDLE=/);
  assert.match(workflow, /LGH_TEST_REPAIR_INSTALL=/);
  assert.ok(workflow.includes("42ed14c2e89e509706c8ba4313538c65ddc8b42f"));
  assert.ok(workflow.includes("95b5e5c8f5f2016d93fbe28e4e71349cc61d093d3a1283ca71915f54505d3ee1"));
  assert.match(workflow, /LGH_TEST_PRIVILEGED_TMPDIR=/);
  assert.match(workflow, /\/var\/lib\/lgh-installer-fixtures/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /permissions:\s*write-all/);
});

test('desktop onboarding points to one current package and labels old archives historical', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'installers/lan/README.md'), 'utf8');
  const guide = fs.readFileSync(path.join(root, 'docs/multiplayer/UBUNTU-HOST.md'), 'utf8');
  assert.match(readme, /docs\/multiplayer\/UBUNTU-HOST\.md/);
  assert.match(index, /Current source: protocol 3/);
  assert.match(index, /Historical Chess\/Checkers download \(not for new Capture setup\)/);
  assert.match(index, /Existing protocol-3 test release/);
  assert.match(guide, /no terminal or source build/i);
  assert.match(guide, /Removing the graphical app is not deleting the server/);
  assert.match(guide, /no destructive force\/reinstall shortcut/);
});
