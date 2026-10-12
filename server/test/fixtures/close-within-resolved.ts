import { closeWithin } from '../../src/lifecycle.js';

await closeWithin(Promise.resolve(), 30_000, 'Resolved fixture close');
process.stdout.write('closed\n');
