const assert=require('node:assert/strict');
/** Normalize the real SVG group projection into the camera's zoom/pan coordinates. */
function normalizeCaptureCamera({a,d,e,f,viewportWidth,viewportHeight,projectedWidth,projectedHeight}){
  for(const value of [a,d,e,f,viewportWidth,viewportHeight,projectedWidth,projectedHeight])assert(Number.isFinite(value),'finite SVG projection');
  assert(a>0&&d>0&&viewportWidth>0&&viewportHeight>0&&projectedWidth>0&&projectedHeight>0,'nonzero SVG viewport/projection');
  const mapWidth=projectedWidth/a,mapHeight=projectedHeight/d,fit=Math.min(viewportWidth/mapWidth,viewportHeight/mapHeight);
  return {a:a/fit,d:d/fit,e:e+projectedWidth/2-viewportWidth/2,f:f+projectedHeight/2-viewportHeight/2};
}
module.exports={normalizeCaptureCamera};
