#!/usr/bin/env node
import { cp, mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const [repositoryArgument, runtimeArgument] = process.argv.slice(2);
if (!repositoryArgument || !runtimeArgument) {
  throw new Error('Usage: assemble-runtime.mjs REPOSITORY_ROOT RUNTIME_DIRECTORY');
}
const repository = await realpath(repositoryArgument);
const runtime = resolve(runtimeArgument);
if (runtime === repository || runtime.startsWith(`${repository}${sep}`)) {
  throw new Error('Runtime directory must be outside the source repository');
}
await mkdir(runtime, { recursive: true });
if (await realpath(runtime) !== runtime || !(await stat(runtime)).isDirectory() || (await readdir(runtime)).length !== 0) {
  throw new Error('Runtime directory must be one empty canonical directory');
}

const packageLock = JSON.parse(await readFile(join(repository, 'package-lock.json'), 'utf8'));
if (packageLock.lockfileVersion !== 3 || typeof packageLock.packages !== 'object') {
  throw new Error('The reviewed npm lockfile must use lockfileVersion 3');
}

const internalLocations = new Map([
  ['@little-game-hub/game-core', 'packages/game-core'],
  ['@little-game-hub/game-battleship', 'packages/game-battleship'],
  ['@little-game-hub/game-chess', 'packages/game-chess'],
  ['@little-game-hub/game-checkers', 'packages/game-checkers'],
  ['@little-game-hub/game-capture-globe', 'packages/game-capture-globe'],
  ['@little-game-hub/protocol', 'packages/protocol'],
]);
const assembled = new Map();

function packagePath(base, name) {
  return join(base, 'node_modules', ...name.split('/'));
}

async function findInstalledPackage(name, fromDirectory) {
  let current = fromDirectory;
  while (true) {
    const candidate = packagePath(current, name);
    try {
      if ((await stat(join(candidate, 'package.json'))).isFile()) return await realpath(candidate);
    } catch {
      // Continue toward the repository root.
    }
    if (current === repository) break;
    const parent = dirname(current);
    if (parent === current || !parent.startsWith(repository)) break;
    current = parent;
  }
  throw new Error(`Locked runtime dependency is unavailable after npm ci: ${name}`);
}

async function copyPackageFiles(source, destination) {
  await cp(source, destination, {
    recursive: true,
    dereference: true,
    filter(path) {
      const part = relative(source, path).split(sep)[0];
      return part !== 'node_modules';
    },
  });
}

async function compileInternalPackage(name, source, manifest) {
  const destination = packagePath(runtime, name);
  await mkdir(destination, { recursive: true });
  const sourceRoot = join(source, 'src');
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
        const output = join(destination, 'dist', relative(sourceRoot, path).replace(/\.ts$/, '.js'));
        const input = await readFile(path, 'utf8');
        const transpiled = ts.transpileModule(input, {
          fileName: path,
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ES2022,
            verbatimModuleSyntax: true,
          },
          reportDiagnostics: true,
        });
        const errors = transpiled.diagnostics?.filter(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error) ?? [];
        if (errors.length > 0) throw new Error(`TypeScript emission failed for ${path}`);
        await mkdir(dirname(output), { recursive: true });
        await writeFile(output, transpiled.outputText, 'utf8');
      }
    }
  }
  await walk(sourceRoot);
  const replaceTarget = value => typeof value === 'string' ? value.replace(/^\.\/src\/(.*)\.ts$/, './dist/$1.js') : value;
  const exports = Object.fromEntries(Object.entries(manifest.exports ?? { '.': './src/index.ts' }).map(([key, value]) => [
    key,
    typeof value === 'string'
      ? replaceTarget(value)
      : { ...value, default: replaceTarget(value.default ?? value.types) },
  ]));
  const runtimeManifest = {
    name: manifest.name,
    version: manifest.version,
    private: true,
    type: 'module',
    main: './dist/index.js',
    exports,
    dependencies: manifest.dependencies ?? {},
  };
  await writeFile(join(destination, 'package.json'), `${JSON.stringify(runtimeManifest, null, 2)}\n`, 'utf8');
}

async function addPackage(name, requestedFrom) {
  if (assembled.has(name)) return;
  const internal = internalLocations.get(name);
  if (internal) {
    const source = join(repository, internal);
    const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
    const locked = packageLock.packages[internal];
    if (manifest.name !== name || !locked || manifest.version !== locked.version) {
      throw new Error(`Unexpected or unlocked internal package identity: ${name}`);
    }
    assembled.set(name, { name, version: manifest.version, source: internal, integrity: 'local-reviewed-source' });
    await compileInternalPackage(name, source, manifest);
    for (const dependency of Object.keys(manifest.dependencies ?? {}).sort()) await addPackage(dependency, source);
    return;
  }

  const source = await findInstalledPackage(name, requestedFrom);
  const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  if (manifest.name !== name || typeof manifest.version !== 'string') throw new Error(`Unexpected installed package identity: ${name}`);
  const previous = assembled.get(name);
  if (previous && previous.version !== manifest.version) throw new Error(`Multiple runtime versions are unsupported: ${name}`);
  if (previous) return;
  const lockKey = `node_modules/${name}`;
  const locked = packageLock.packages[lockKey];
  if (!locked || locked.version !== manifest.version || typeof locked.integrity !== 'string') {
    throw new Error(`Runtime dependency does not match the reviewed lockfile: ${name}@${manifest.version}`);
  }
  assembled.set(name, { name, version: manifest.version, source: lockKey, integrity: locked.integrity });
  await copyPackageFiles(source, packagePath(runtime, name));
  const dependencies = { ...(manifest.dependencies ?? {}), ...(manifest.optionalDependencies ?? {}) };
  for (const dependency of Object.keys(dependencies).sort()) {
    try {
      await addPackage(dependency, source);
    } catch (error) {
      if (Object.hasOwn(manifest.optionalDependencies ?? {}, dependency)) continue;
      throw error;
    }
  }
}

await mkdir(join(runtime, 'server'), { recursive: true });
await cp(join(repository, 'server', 'dist', 'src'), join(runtime, 'server', 'dist', 'src'), {
  recursive: true,
  dereference: true,
});
await cp(join(repository, 'server', 'migrations'), join(runtime, 'server', 'migrations'), {
  recursive: true,
  dereference: true,
});
await cp(join(repository, 'server', 'package.json'), join(runtime, 'server', 'package.json'));

const serverManifest = JSON.parse(await readFile(join(repository, 'server', 'package.json'), 'utf8'));
for (const dependency of Object.keys(serverManifest.dependencies ?? {}).sort()) {
  await addPackage(dependency, join(repository, 'server'));
}

const schemaModule = await import(`file://${join(repository, 'server', 'dist', 'src', 'schema.js')}`);
const migrationNames = schemaModule.SCHEMA_MIGRATIONS;
if (!Array.isArray(migrationNames) || migrationNames.some(name => !/^[0-9]{3}_[a-z0-9_]+\.sql$/.test(name))) {
  throw new Error('Compiled schema exports an invalid migration ledger');
}
const migrationFiles = (await readdir(join(runtime, 'server', 'migrations'))).filter(name => name.endsWith('.sql')).sort();
if (JSON.stringify(migrationFiles) !== JSON.stringify([...migrationNames].sort())) {
  throw new Error('Migration files do not exactly match the production schema ledger');
}
await writeFile(join(runtime, 'schema-migrations.json'), `${JSON.stringify(migrationNames, null, 2)}\n`, 'utf8');
const modules = await import(`file://${join(runtime, 'server', 'dist', 'src', 'modules.js')}`);
const gameIds = modules.createProductionRegistry().manifests().map(manifest => manifest.gameId).sort();
if (JSON.stringify(gameIds) !== JSON.stringify(['battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1'])) {
  throw new Error('Production game registry differs from the reviewed LAN release set');
}
await writeFile(join(runtime, 'runtime-games.json'), `${JSON.stringify(gameIds, null, 2)}\n`, 'utf8');
const { PROTOCOL_VERSION } = await import(`file://${join(runtime, 'node_modules', '@little-game-hub', 'protocol', 'dist', 'index.js')}`);
if (PROTOCOL_VERSION !== 3) throw new Error('Runtime wire protocol differs from the reviewed paired app/server release');
await writeFile(join(runtime, 'runtime-protocol.json'), `${JSON.stringify({ protocolVersion: PROTOCOL_VERSION })}\n`, 'utf8');
await writeFile(
  join(runtime, 'runtime-dependencies.json'),
  `${JSON.stringify([...assembled.values()].sort((left, right) => left.name.localeCompare(right.name)), null, 2)}\n`,
  'utf8',
);

await import(`file://${join(runtime, 'server', 'dist', 'src', 'production-config.js')}`);
await import(`file://${join(runtime, 'server', 'dist', 'src', 'admin-cli.js')}`);
await import(`file://${join(runtime, 'server', 'dist', 'src', 'pairing-requests-cli.js')}`);
await import(`file://${join(runtime, 'server', 'dist', 'src', 'device-status.js')}`);
await import(`file://${join(runtime, 'server', 'dist', 'src', 'device-status-cli.js')}`);
await import(`file://${join(runtime, 'server', 'dist', 'src', 'repair-check-cli.js')}`);
