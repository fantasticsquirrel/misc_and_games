export type ShutdownSignal = 'SIGINT' | 'SIGTERM';

export interface SignalEmitter {
  once(event: ShutdownSignal, listener: () => void): unknown;
  off(event: ShutdownSignal, listener: () => void): unknown;
}

export interface ShutdownSignalRegistration {
  readonly wait: Promise<ShutdownSignal>;
  readonly requestedSignal: ShutdownSignal | undefined;
  dispose(): void;
}

const MAX_DEADLINE_MS = 5 * 60_000;

export class ShutdownDeadlineError extends Error {
  constructor(readonly operation: string, readonly timeoutMs: number) {
    super(`${operation} exceeded its shutdown deadline`);
    this.name = 'ShutdownDeadlineError';
  }
}

export function registerShutdownSignals(emitter: SignalEmitter = process): ShutdownSignalRegistration {
  let requestedSignal: ShutdownSignal | undefined;
  let resolveWait!: (signal: ShutdownSignal) => void;
  let disposed = false;
  const wait = new Promise<ShutdownSignal>(resolve => { resolveWait = resolve; });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    emitter.off('SIGINT', onInterrupt);
    emitter.off('SIGTERM', onTerminate);
  };
  const finish = (signal: ShutdownSignal) => {
    if (requestedSignal || disposed) return;
    requestedSignal = signal;
    dispose();
    resolveWait(signal);
  };
  const onInterrupt = () => finish('SIGINT');
  const onTerminate = () => finish('SIGTERM');
  emitter.once('SIGINT', onInterrupt);
  emitter.once('SIGTERM', onTerminate);
  return {
    wait,
    get requestedSignal() { return requestedSignal; },
    dispose,
  };
}

export function waitForShutdownSignal(emitter: SignalEmitter = process): Promise<ShutdownSignal> {
  return registerShutdownSignals(emitter).wait;
}

export async function closeWithin(task: Promise<unknown>, timeoutMs: number, label: string): Promise<void> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_DEADLINE_MS) {
    throw new Error(`Shutdown deadline must be an integer between 1 and ${MAX_DEADLINE_MS} milliseconds`);
  }
  if (!label || label.length > 128) throw new Error('Shutdown deadline label must be nonempty and bounded');
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new ShutdownDeadlineError(label, timeoutMs)), timeoutMs);
  });
  try {
    await Promise.race([task, deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
