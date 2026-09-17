import { DEBUG_PIN, isDebugPinValid, DEBUG_MIN_SHOT_LIMIT, DEBUG_MAX_SHOT_LIMIT, DEBUG_DEFAULT_SHOT_LIMIT, DEBUG_ENEMY_LIMIT, DEBUG_SPAWN_INTERVAL_MS, parseDebugShotLimit } from './debug';

test('debug contract constants remain explicit', () => {
  expect(DEBUG_PIN).toBe('1337');
  expect([DEBUG_MIN_SHOT_LIMIT, DEBUG_MAX_SHOT_LIMIT, DEBUG_DEFAULT_SHOT_LIMIT, DEBUG_ENEMY_LIMIT, DEBUG_SPAWN_INTERVAL_MS]).toEqual([68,4096,96,28,500]);
});
test('PIN accepts only the exact string', () => {
  expect(isDebugPinValid('1337')).toBe(true);
  for (const value of ['', '1337 ', ' 1337', '1337\n', '01337', '１３３７', '1337x']) expect(isDebugPinValid(value)).toBe(false);
});
test.each(['68','96','4096','00068','0096'])('accepts ASCII integer %s', value => {
  expect(parseDebugShotLimit(value)).toBe(Number(value));
});
test.each(['','67','4097','0','-96','+96',' 96','96 ','96\n','96\r','96\t','96.0','9.6e1','0x60','96x','９６','٩٦','Infinity','NaN','99999999999999999999999999999999'])('rejects malformed or out-of-range input %j', value => {
  expect(parseDebugShotLimit(value)).toBeNull();
});
