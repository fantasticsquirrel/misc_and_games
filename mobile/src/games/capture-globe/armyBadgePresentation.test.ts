import {captureArmyBadgeMetrics,captureBadgeTextColor} from './armyBadgePresentation';
import {CAPTURE_MAP_STYLES,CAPTURE_MAP_STYLE_THEMES} from './mapStyleTheme';
import {CAPTURE_SEAT_COLORS} from './actionGuidance';
function luminance(hex:string){const c=[1,3,5].map(i=>{const s=parseInt(hex.slice(i,i+2),16)/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;});return c[0]!*.2126+c[1]!*.7152+c[2]!*.0722;}
test('black or white text always selects the higher WCAG contrast for every player and neutral',()=>{
  for(const fill of [...CAPTURE_SEAT_COLORS,'#68736c','#334b53','#000000','#ffffff','#777777']){
    const text=captureBadgeTextColor(fill),a=luminance(fill),b=luminance(text);
    expect((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toBeGreaterThanOrEqual(4.5);
  }
  expect(captureBadgeTextColor('#fff')).toBe('#000000');expect(captureBadgeTextColor('#000')).toBe('#ffffff');
});
test('all shapes reserve full line heights and wide totals without reducing fonts',()=>{
  for(const style of CAPTURE_MAP_STYLES)for(const size of [24,30,34])for(const label of ['P1','P6','N','?'])for(const troops of [0,1,99,1000,Number.MAX_SAFE_INTEGER]){
    const m=captureArmyBadgeMetrics(size,label,troops,style);
    expect(m.height).toBeGreaterThanOrEqual(m.ownerLine+m.troopLine+6);
    expect(m.width).toBeGreaterThanOrEqual(String(troops).length*m.troopFont*.8+12);
    expect(m.ownerLine).toBeGreaterThan(m.ownerFont);expect(m.troopLine).toBeGreaterThan(m.troopFont);
  }
});
test('territory border colors have stronger contrast in all three themes',()=>{
  expect(CAPTURE_MAP_STYLE_THEMES.classic.edge).toBe('#fff1c8');
  expect(CAPTURE_MAP_STYLE_THEMES['coastal-atlas'].edge).toBe('#435e5b');
  expect(CAPTURE_MAP_STYLE_THEMES['night-command'].edge).toBe('#c7dbd5');
});
test('compact metrics have a real 18 dp single line and exact counts expand horizontally',()=>{
  for(const style of CAPTURE_MAP_STYLES)for(const label of ['P1','P6','N','?'])for(const troops of [0,1,127,99999,Number.MAX_SAFE_INTEGER]){
    const m=captureArmyBadgeMetrics(24,label,troops,style,true);
    expect(m.height).toBe(18);expect(m.troopFont).toBe(11);expect(m.troopLine).toBe(14);
    const prefix=label==='N'||label==='?'?m.ownerFont*.8+2:0;
    expect(m.width).toBeGreaterThanOrEqual(String(troops).length*m.troopFont*.8+prefix+(style==='night-command'?16:8));
  }
  expect(captureArmyBadgeMetrics(24,'P1',1,'coastal-atlas',true).width).toBe(18);
  expect(captureArmyBadgeMetrics(34,'P1',1,'coastal-atlas').height).toBe(38);
});
