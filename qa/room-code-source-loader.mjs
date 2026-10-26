// Test-only in-memory TypeScript loader; no package dist or app/server build is
// emitted. Use --conditions=react-native so shared packages resolve to source.
import { readFile, access } from 'node:fs/promises';
import ts from 'typescript';

export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); }
  catch (error) {
    if (specifier.startsWith('.') && (specifier.endsWith('.js') || !/\.[a-z]+$/.test(specifier))) {
      const target = new URL(specifier.endsWith('.js') ? specifier.slice(0, -3) + '.ts' : specifier + '.ts', context.parentURL);
      try { await access(target); return { url: target.href, shortCircuit: true }; } catch {}
    }
    throw error;
  }
}

export async function load(url, context, next) {
  if (url.endsWith('.ts')) return {
    format: 'module', shortCircuit: true,
    source: ts.transpileModule(await readFile(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  };
  return next(url, context);
}
