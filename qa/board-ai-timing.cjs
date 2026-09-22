// Host-runtime regression, NOT Android/Hermes device performance evidence.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText, file);
const root = path.resolve(__dirname, '..');
const chess = require(path.join(root, 'mobile/src/games/chess/engine.ts'));
const checkers = require(path.join(root, 'mobile/src/games/checkers/engine.ts'));
const {searchChess} = require(path.join(root, 'mobile/src/games/chess/ai.ts'));
const {searchCheckers} = require(path.join(root, 'mobile/src/games/checkers/ai.ts'));
const timerDelayMs = 16;
const limitMs = 4000;
function scheduled(task) {
  const started = performance.now();
  let maxStepMs = 0, slices = 0;
  return new Promise((resolve, reject) => {
    function slice() {
      try {
        slices++;
        const from = performance.now();
        for (let steps = 0; steps < 32; steps++) {
          const stepStart = performance.now();
          const next = task.next();
          maxStepMs = Math.max(maxStepMs, performance.now() - stepStart);
          const elapsedMs = performance.now() - started;
          assert(elapsedMs <= limitMs, `Expert reply exceeded ${limitMs}ms (${elapsedMs.toFixed(0)}ms)`);
          if (next.done) {resolve({...next.value, elapsedMs, maxStepMs, slices}); return;}
          if (performance.now() - from >= 6) break;
        }
        setTimeout(slice, timerDelayMs);
      } catch (error) {
        task.return({move:null,nodes:0,depth:0});
        reject(error);
      }
    }
    setTimeout(slice, 100);
  });
}
(async () => {
  const results = [];
  const checkersOpening = checkers.createCheckers();
  for (const [game, side, state, search] of [
    ['chess','black',chess.moveChess(chess.createChess(),{from:'d2',to:'d3'}),searchChess],
    ['chess','white',chess.createChess(),searchChess],
    ['checkers','red',checkers.moveCheckers(checkersOpening,42,35),searchCheckers],
    ['checkers','black',checkersOpening,searchCheckers],
  ]) {
    const before = JSON.stringify(state);
    const result = await scheduled(search(state,5,()=>0.25));
    assert.equal(JSON.stringify(state),before,'caller state preserved');
    assert(result.move);
    if (game === 'chess') {
      assert(chess.analyzeChess(state).legalMoves.some(m=>JSON.stringify(m)===JSON.stringify(result.move)));
    } else {
      let next = state;
      for (const move of result.move) {
        assert.equal(next.turn,state.turn);
        assert(checkers.legalCheckersMoves(next).some(m=>JSON.stringify(m)===JSON.stringify(move)));
        next = checkers.moveCheckers(next,move.from,move.to);
      }
      assert.equal(next.forcedFrom,null);
      assert.notEqual(next.turn,state.turn);
    }
    results.push({game,side,level:5,legal:true,...result});
  }
  console.log(JSON.stringify({kind:'Host Node simulation, not native-device proof',node:process.version,jitless:process.execArgv.includes('--jitless'),timerDelayMs,limitMs,results},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
