import { closeWithin } from '../../src/lifecycle.js';
import { runProductionCli } from '../../src/cli.js';

setInterval(() => undefined, 60_000);
await runProductionCli([
  'start',
  '--config', '/unused/test/config.json',
  '--acknowledgement', 'I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING',
], async () => closeWithin(new Promise(() => undefined), 25, 'Injected transport shutdown'));
