#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { ShutdownDeadlineError } from './lifecycle.js';
import { parseProductionStartArguments, startProductionServer } from './production.js';

type ProductionStarter = typeof startProductionServer;

export async function runProductionCli(
  arguments_: readonly string[],
  start: ProductionStarter = startProductionServer,
): Promise<void> {
  try {
    await start(parseProductionStartArguments(arguments_));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown startup failure';
    process.stderr.write(`Production startup refused: ${message}\n`);
    if (error instanceof ShutdownDeadlineError) {
      // A timed-out close can retain sockets or pool handles indefinitely.
      // This is the terminal escalation after the graceful deadline expires.
      process.exit(1);
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await runProductionCli(process.argv.slice(2));
}
