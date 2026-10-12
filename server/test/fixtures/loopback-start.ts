import { checkDatabaseReadiness, LoopbackTlsTransport, registerShutdownSignals } from '../../src/index.js';
import { createServices, tlsMaterial } from '../helpers.js';

const shutdown = registerShutdownSignals();
if (process.env.TEST_STARTUP_SIGNAL_PROBE === '1') {
  process.stdout.write(`${JSON.stringify({ event: 'fixture-starting' })}\n`);
}
const services = await createServices();
const tls = await tlsMaterial();
const transport = new LoopbackTlsTransport({
  tls,
  allowedOrigin: 'https://app.test',
  identities: services.identities,
  lobby: services.lobby,
  coordinator: services.coordinator,
  readiness: () => checkDatabaseReadiness(services.pool),
});

try {
  const startupDelayMs = Number(process.env.TEST_STARTUP_DELAY_MS ?? 0);
  if (Number.isInteger(startupDelayMs) && startupDelayMs > 0 && !shutdown.requestedSignal) {
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, startupDelayMs);
      void shutdown.wait.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  if (shutdown.requestedSignal) {
    process.stdout.write(`${JSON.stringify({ event: 'fixture-signal', signal: shutdown.requestedSignal })}\n`);
  } else {
    const listener = await transport.listen();
    process.stdout.write(`${JSON.stringify({ event: 'fixture-ready', ...listener })}\n`);
    const signal = shutdown.requestedSignal ?? await shutdown.wait;
    process.stdout.write(`${JSON.stringify({ event: 'fixture-signal', signal })}\n`);
  }
  await transport.close();
  await services.pool.end();
  process.stdout.write(`${JSON.stringify({ event: 'fixture-closed' })}\n`);
} catch (error) {
  await transport.close().catch(() => undefined);
  await services.pool.end().catch(() => undefined);
  throw error;
} finally {
  shutdown.dispose();
}
