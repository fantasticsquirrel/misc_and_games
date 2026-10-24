#!/usr/bin/env node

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

// Supported Node versions distinguish direct execution even through the
// installer's current-release symlink, without executing on import.
if (import.meta.main) {
  await runProductionCli(process.argv.slice(2));
}
