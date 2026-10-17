import type { Server as HttpServer } from 'node:http';

export interface CleanupStage {
  readonly name: string;
  readonly run: () => Promise<unknown> | unknown;
}

export async function closeHttp(server: Pick<HttpServer, 'close'>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close(error => {
      if (error) reject(error);
      else resolve();
    });
  });
}

export async function cleanupResources(stages: readonly CleanupStage[], timeoutMs: number): Promise<void> {
  const errors: unknown[] = [];
  for (const stage of stages) {
    const startedAt = Date.now();
    process.stdout.write(`[capture lifecycle] cleanup · ${stage.name} · start\n`);
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        Promise.resolve().then(stage.run),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(
            `Capture lifecycle cleanup stage "${stage.name}" timed out after ${timeoutMs}ms`,
          )), timeoutMs);
        }),
      ]);
      process.stdout.write(`[capture lifecycle] cleanup · ${stage.name} · complete (${Date.now() - startedAt}ms)\n`);
    } catch (error) {
      errors.push(error);
      process.stdout.write(`[capture lifecycle] cleanup · ${stage.name} · failed (${Date.now() - startedAt}ms)\n`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, 'Capture lifecycle resource cleanup failed');
}

export function combineTestAndCleanupErrors(testError: unknown, cleanupError: unknown): unknown {
  if (testError === undefined) return cleanupError;
  return new AggregateError(
    [testError, cleanupError],
    'Capture lifecycle assertions and resource cleanup both failed',
  );
}
