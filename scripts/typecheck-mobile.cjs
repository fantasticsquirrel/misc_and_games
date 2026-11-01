#!/usr/bin/env node
'use strict';

const path = require('node:path');
const {spawnSync} = require('node:child_process');

const mobileRoot = path.resolve(__dirname, '../mobile');

// The mobile graph needs more than Node's default heap on CI. Keep the 4 GiB
// allowance scoped to this compiler process, not tests, builds or other workspaces.
function typecheckMobile(args = [], spawn = spawnSync) {
  const compiler = require.resolve('typescript/bin/tsc', {paths: [mobileRoot]});
  const result = spawn(process.execPath, ['--max-old-space-size=4096', compiler, '--noEmit', ...args], {
    cwd: mobileRoot,
    stdio: 'inherit',
  });
  if (result.error) console.error(`Unable to start mobile typecheck: ${result.error.message}`);
  return result.status ?? 1;
}

module.exports = {typecheckMobile};
if (require.main === module) process.exitCode = typecheckMobile(process.argv.slice(2));
