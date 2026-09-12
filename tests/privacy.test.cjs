const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../mobile/app.json').expo;
test('local-only game progress is excluded from Android automatic cloud backup', () => {
  assert.equal(app.android.allowBackup, false);
});
