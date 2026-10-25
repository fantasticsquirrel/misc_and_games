#!/usr/bin/env node
import { readDeviceStatus } from './device-status.js';

export async function runDeviceStatusCli(arguments_: readonly string[]): Promise<void> {
  try {
    if (arguments_.length) throw new Error('Devices accepts no arguments');
    if (process.geteuid?.() === 0) throw new Error('Devices reader must run as the service account, not root');
    process.stdout.write(await readDeviceStatus());
  } catch {
    // Never echo query output, request contents, database records, or paths.
    process.stderr.write('Devices snapshot unavailable. The server must be running and the private local reader authorized.\n');
    process.exitCode = 1;
  }
}

if (import.meta.main) await runDeviceStatusCli(process.argv.slice(2));
