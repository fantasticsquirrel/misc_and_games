/** Pure, fail-closed parsers. Never evaluate getters or retain input references. */
export type Parser<T> = (value: unknown) => T;
export function requireValid(condition: unknown): asserts condition { if (!condition) throw new Error('Invalid snapshot'); }
export const number = (min = 0, max = Number.MAX_SAFE_INTEGER): Parser<number> => value => {
  requireValid(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max); return value;
};
export const integer = (min = 0, max = Number.MAX_SAFE_INTEGER): Parser<number> => value => {
  const n = number(min,max)(value); requireValid(Number.isSafeInteger(n)); return n;
};
export const boolean: Parser<boolean> = value => { requireValid(typeof value === 'boolean'); return value; };
export const oneOf = <T extends string | number | boolean | null>(values: readonly T[]): Parser<T> => value => {
  requireValid(values.includes(value as T)); return value as T;
};
export const nullable = <T>(parse: Parser<T>): Parser<T|null> => value => value === null ? null : parse(value);
export const optional = <T>(parse: Parser<T>): Parser<T|undefined> => value => value === undefined ? undefined : parse(value);
export function plain(value: unknown): Record<string, unknown> {
  requireValid(value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype);
  const keys = Reflect.ownKeys(value); requireValid(keys.length <= 100);
  for (const key of keys) {
    requireValid(typeof key === 'string' && !['__proto__','prototype','constructor'].includes(key));
    const descriptor = Object.getOwnPropertyDescriptor(value,key)!;
    requireValid('value' in descriptor && descriptor.enumerable);
  }
  return value as Record<string,unknown>;
}
export function object<S extends Record<string,Parser<unknown>>>(shape:S): Parser<{[K in keyof S]:ReturnType<S[K]>}> {
  return value => {
    const source=plain(value); requireValid(Object.keys(source).every(key=>Object.hasOwn(shape,key)));
    const result:Record<string,unknown>={};
    for(const key of Object.keys(shape)) { const parsed=shape[key]!(Object.getOwnPropertyDescriptor(source,key)?.value); if(parsed!==undefined) result[key]=parsed; }
    return result as {[K in keyof S]:ReturnType<S[K]>};
  };
}
export function array<T>(parse:Parser<T>,max:number,min=0):Parser<T[]> {
  return value => {
    requireValid(Array.isArray(value) && Object.getPrototypeOf(value)===Array.prototype && value.length>=min && value.length<=max);
    requireValid(Reflect.ownKeys(value).length===value.length+1);
    const result:T[]=[];
    for(let i=0;i<value.length;i++) { const descriptor=Object.getOwnPropertyDescriptor(value,String(i)); requireValid(descriptor && 'value' in descriptor); result.push(parse(descriptor.value)); }
    return result;
  };
}
export function unique<T>(items:readonly T[],key:(item:T)=>unknown = item=>item):void { requireValid(new Set(items.map(key)).size===items.length); }
export function decode<T>(value:unknown,parse:Parser<T>):T|null { try { return parse(value); } catch { return null; } }
