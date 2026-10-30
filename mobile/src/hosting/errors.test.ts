import {hostActionFailure} from './errors';
test('known native diagnostics explain foreground failure without echoing native text',()=>{
 expect(hostActionFailure({code:'ERR_HOST_BACKGROUND',message:'secret pair_token'})).toBe('Keep Game Hub open in the foreground, then try hosting again. (HOST_BACKGROUND)');
});
test('only an exact known code can influence a public diagnostic',()=>{
 for(const value of [null,undefined,'secret',{code:'pair_secret',message:'secret'},{code:'constructor'},{code:'__proto__'},new Error('secret')]){
  expect(hostActionFailure(value)).toContain('(HOST_ACTION_FAILED)');
  expect(hostActionFailure(value)).not.toContain('secret');
 }
});
test.each(['ERR_HOST_TIMEOUT','ERR_HOST_DISCONNECTED','ERR_HOST_DETACHED','ERR_HOST_REQUEST'])('safe support code for %s',code=>{
 expect(hostActionFailure({code,message:'secret'})).not.toContain('secret');
 expect(hostActionFailure({code})).not.toContain('HOST_ACTION_FAILED');
});
