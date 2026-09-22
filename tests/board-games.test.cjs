const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root=path.resolve(__dirname,'..');
const text=p=>fs.readFileSync(path.join(root,p),'utf8');
test('board-game journeys are wired into the existing CI browser runner',()=>{
  const runner=text('qa/tablet-smoke.cjs');
  assert.match(runner,/require\('\.\/board-games-smoke\.cjs'\)/);
  assert.match(runner,/await boardGamesSmoke\(page,viewport,output,gameFits\)/);
  assert.match(runner,/boardGames,errors/);
});
test('chess dependency is exact-pinned and its complete license accompanies the source',()=>{
  const mobile=JSON.parse(text('mobile/package.json'));
  assert.equal(mobile.dependencies['chess.js'],'1.4.0');
  assert.ok(text('THIRD_PARTY_NOTICES.md').includes(text('node_modules/chess.js/LICENSE').trim()));
});
