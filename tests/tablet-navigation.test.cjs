const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = name => fs.readFileSync(path.join(__dirname, '../qa', `${name}-smoke.cjs`), 'utf8');

test('tablet fixture distinguishes empty-library Play from seeded/restored Continue', () => {
  const tablet = source('tablet');
  assert.equal((tablet.match(/name:'Play 2048'/g) || []).length, 1);
  assert.match(tablet, /name:'Play 2048'[\s\S]*localStorage\.setItem[\s\S]*page\.reload\(\)[\s\S]*name:'Continue 2048'/);
  assert.match(source('breakout'), /name:'Play Breakout'[\s\S]*page\.reload\(\)[\s\S]*name:'Continue Breakout'/);
  assert.match(source('sessions'), /let resume=id==='2048'/);
  assert.match(source('sessions'), /resume=true;\s*await button\(`Continue \$\{title\}`\)\.waitFor/);
});

test('board smoke explicitly chooses local setup rather than bypassing the intent chooser', () => {
  for (const name of ['board-games', 'board-ai']) {
    const script = source(name);
    assert.doesNotMatch(script, /button\('New game'\)\.click\(\);\s*await (?:radio\(|page\.getByRole\('radio'|button\('Start new game'\))/);
    assert.match(script, /button\('New game'\)\.click\(\);\s*await button\('Play locally'\)\.click\(\)/);
    assert.match(script, /button\(`Continue \$\{title\}`\)\.click\(\)/);
  }
});

test('legacy migration fixtures retain deliberate new-game labels', () => {
  // Armory seeds schema v4, which retires all session envelopes on migration.
  assert.match(source('armory'), /data\.version = 4;[\s\S]*name:'Play Polygon Panic'/);
  // Legacy 2048 seeds before modes retired Snake, but Breakout was played afterward.
  assert.match(source('modes'), /name:'Play Snake'/);
  assert.match(source('modes'), /name:'Continue Breakout'/);
});
