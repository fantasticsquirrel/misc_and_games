'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const {typecheckMobile} = require('../scripts/typecheck-mobile.cjs');

test('mobile typecheck scopes heap allowance to the resolved compiler and preserves checks', () => {
  let call;
  const status = typecheckMobile(['--pretty', 'false'], (...args) => { call = args; return {status: 0}; });
  assert.equal(status, 0);
  assert.equal(call[0], process.execPath);
  assert.equal(call[1][0], '--max-old-space-size=4096');
  assert.match(call[1][1], /typescript[/\\]bin[/\\]tsc$/);
  assert.deepEqual(call[1].slice(2), ['--noEmit', '--pretty', 'false']);
  assert.deepEqual(call[2], {cwd: path.resolve(__dirname, '../mobile'), stdio: 'inherit'});
});

test('mobile compiler failure or termination cannot be reported as success', () => {
  assert.equal(typecheckMobile([], () => ({status: 2})), 2);
  assert.equal(typecheckMobile([], () => ({status: null, signal: 'SIGKILL'})), 1);
});

test('npm workspace entry point uses the cross-platform launcher', () => {
  assert.equal(require('../mobile/package.json').scripts.typecheck, 'node ../scripts/typecheck-mobile.cjs');
  assert.equal(require('../package.json').scripts.typecheck, 'npm run typecheck --workspaces --if-present');
});

test('a compiler startup error is visible and fails the command', t => {
  const diagnostic = t.mock.method(console, 'error', () => {});
  assert.equal(typecheckMobile([], () => ({status: null, error: new Error('spawn failed')})), 1);
  assert.match(diagnostic.mock.calls[0].arguments[0], /Unable to start mobile typecheck: spawn failed/);
});
