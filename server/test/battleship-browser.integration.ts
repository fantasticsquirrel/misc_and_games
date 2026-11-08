import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { once } from 'node:events';
import { chromium, type Page, type Request } from 'playwright';
import { createProductionRegistry, LobbyService, LoopbackTlsTransport, MatchCoordinator } from '../src/index.js';
import { createServices, resetDatabase, tlsMaterial } from './helpers.js';

const root = resolve(process.cwd(), '..');
const webRoot = join(root, 'mobile', 'dist-web');
const evidence = process.env.LGH_BATTLESHIP_EVIDENCE_DIR ?? join(tmpdir(), 'battleship-browser-evidence');
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.ico': 'image/x-icon' };

async function closeServer(server: Server | undefined) {
  if (!server?.listening) return;
  server.close();
  await once(server, 'close');
}

async function serveExport() {
  assert(existsSync(join(webRoot, 'index.html')), 'mobile/dist-web must be freshly exported before rendered LAN QA');
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = normalize(resolve(webRoot, relative));
    if (!file.startsWith(`${webRoot}${sep}`) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404); response.end('not found'); return;
    }
    response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(response);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
async function click(page: Page, name: string | RegExp) { await button(page, name).click(); }
type BrowserTelemetry = { errors: string[]; superseded: Array<{ request: string; elapsedMs: number }> };
async function telemetryFor(page: Page): Promise<BrowserTelemetry> {
  const errors: string[] = [];
  const superseded: BrowserTelemetry['superseded'] = [];
  const started = new WeakMap<Request, number>();
  page.on('request', request => started.set(request, Date.now()));
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`); });
  page.on('requestfailed', request => {
    const failure = request.failure()?.errorText ?? 'unknown failure';
    const elapsedMs = Date.now() - (started.get(request) ?? Date.now());
    if (failure === 'net::ERR_ABORTED' && elapsedMs < 9_000) {
      const url = new URL(request.url());
      superseded.push({ request: `${request.method()} ${url.pathname}${url.search}`, elapsedMs });
    } else errors.push(`${request.method()} ${request.url()}: ${failure}`);
  });
  return { errors, superseded };
}

function assertCleanTelemetry(telemetry: BrowserTelemetry) {
  assert.deepEqual(telemetry.errors, []);
  assert(telemetry.superseded.length <= 8, 'bounded navigation supersessions');
  assert(telemetry.superseded.every(({ request, elapsedMs }) => /^[A-Z]+ \/v1\//.test(request)
    && elapsedMs >= 0 && elapsedMs < 9_000 && !/[?&](?:token|credential|code|proof)=/i.test(request)),
  `superseded requests must be fast API cancellations with no URL secrets: ${JSON.stringify(telemetry.superseded)}`);
  assert(telemetry.superseded.filter(({ request }) => /POST \/v1\/matches\/[0-9a-f-]+\/(?:actions|commands)$/.test(request)).length <= 1,
    'at most one already-confirmed match mutation may be superseded by navigation');
}

async function enterNetwork(page: Page, origin: string, port: number, pin: string, pairingCode: string, label: string) {
  await page.goto(origin);
  await click(page, 'Play Battleship');
  await page.getByTestId('battleship-board-setup').waitFor();
  await button(page, 'New game').click({ force: true });
  await click(page, 'Join a game');
  await page.getByTestId('lan-setup').waitFor();
  await page.getByLabel('Private IPv4 address').fill('127.0.0.1');
  await page.getByLabel('HTTPS port').fill(String(port));
  await page.getByLabel('Certificate identity (SHA-256 PIN)').fill(pin);
  await page.getByLabel('Device name').fill(label);
  await page.getByLabel('One-time pairing code (optional)').fill(pairingCode);
  await click(page, 'Connect securely');
  try {
    await page.getByRole('tab', { name: 'Create room', exact: true }).waitFor({ timeout: 20_000 });
  } catch (error) {
    const body = await page.locator('body').innerText().catch(() => '<body unavailable>');
    throw new Error(`Battleship network entry did not reach the connected home screen. Rendered text:\n${body}`, { cause: error });
  }
}

async function roomCode(page: Page) {
  const values = await page.locator('div').evaluateAll(nodes => nodes.map(node => node.textContent?.trim() ?? '')
    .filter(text => /^(?:[A-HJ-NP-Z2-9]{4}|[A-HJ-NP-Z2-9]{10})$/.test(text)));
  assert(values.length > 0, 'host lobby exposes one room code');
  return values[0]!;
}

async function refresh(page: Page) { await click(page, 'Refresh'); }
async function options(page: Page) { await click(page, /Match options/); }
async function closeDialog(page: Page) { await click(page, 'Close'); }

test('rendered Battleship uses two private actors and a public spectator through authoritative PostgreSQL/TLS draw and rematch', { timeout: 180_000 }, async () => {
  mkdirSync(evidence, { recursive: true });
  const site = await serveExport();
  const services = await createServices();
  let transport: LoopbackTlsTransport | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const contexts: Awaited<ReturnType<Awaited<ReturnType<typeof chromium.launch>>['newContext']>>[] = [];
  try {
    await resetDatabase(services.pool);
    const registry = createProductionRegistry(), tls = await tlsMaterial();
    transport = new LoopbackTlsTransport({
      tls, allowedOrigin: site.origin, serverName: 'Battleship browser QA', identities: services.identities,
      lobby: new LobbyService(services.pool, services.identities, registry, services.identities.hasher),
      coordinator: new MatchCoordinator(services.pool, services.identities, registry, services.identities.hasher),
      limits: { rateLimitPerMinute: 10_000 },
    });
    const listener = await transport.listen();
    const leaf = new X509Certificate(tls.cert);
    const pin = `sha256/${createHash('sha256').update(leaf.publicKey.export({ type: 'spki', format: 'der' })).digest('base64')}`;
    const pairings = await Promise.all(['Host browser', 'Guest browser', 'Spectator browser'].map(label => services.identities.issuePairingCode(label)));
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (let index = 0; index < 3; index += 1) contexts.push(await browser.newContext({ viewport: { width: 1024, height: 768 }, ignoreHTTPSErrors: true, hasTouch: true, reducedMotion: 'reduce' }));
    const [host, guest, spectator] = await Promise.all([
      contexts[0]!.newPage(), contexts[1]!.newPage(), contexts[2]!.newPage(),
    ]);
    const [hostTelemetry, guestTelemetry, spectatorTelemetry] = await Promise.all([telemetryFor(host), telemetryFor(guest), telemetryFor(spectator)]);
    await Promise.all([
      enterNetwork(host, site.origin, listener.port, pin, pairings[0]!.pairingCode, 'Host browser'),
      enterNetwork(guest, site.origin, listener.port, pin, pairings[1]!.pairingCode, 'Guest browser'),
      enterNetwork(spectator, site.origin, listener.port, pin, pairings[2]!.pairingCode, 'Spectator browser'),
    ]);

    await host.getByRole('tab', { name: 'Create room', exact: true }).click();
    await host.getByRole('radio', { name: 'Quick Fleet · 7×7 · three ships' }).click();
    await click(host, 'Create Battleship room');
    await click(host, 'Play as Player 1');
    const code = await roomCode(host);
    await guest.getByLabel('Room code').fill(code);
    await click(guest, 'Join room');
    await click(guest, 'Play as Player 2');
    await click(host, 'I’m ready');
    await click(guest, 'I’m ready');
    await host.waitForFunction(() => {
      const node = [...document.querySelectorAll('[role="button"]')].find(item => item.getAttribute('aria-label') === 'Start match') as HTMLButtonElement | undefined;
      return !!node && !node.disabled && node.getAttribute('aria-disabled') !== 'true';
    });
    await click(host, 'Start match');
    await Promise.all([host.getByTestId('remote-battleship-privacy-cover').waitFor(), guest.getByTestId('remote-battleship-privacy-cover').waitFor()]);
    assert.equal(await host.locator('[data-testid^="battleship-cell-"]').count(), 0);
    assert.equal(await guest.locator('[data-testid^="battleship-cell-"]').count(), 0);
    await Promise.all([host.screenshot({ path: join(evidence, 'host-private-cover.png') }), guest.screenshot({ path: join(evidence, 'guest-private-cover.png') })]);
    await Promise.all([click(host, 'Reveal my board'), click(guest, 'Reveal my board')]);
    await Promise.all([click(host, 'Randomize fleet'), click(guest, 'Randomize fleet')]);
    await click(host, 'Ready Player 1');
    await host.getByRole('button', { name: 'My fleet' }).waitFor();
    await refresh(guest);
    await click(guest, 'Ready Player 2');
    await guest.getByRole('button', { name: 'My fleet' }).waitFor();
    await refresh(host);
    await Promise.all([host.getByRole('button', { name: 'My fleet' }).waitFor(), guest.getByRole('button', { name: 'My fleet' }).waitFor()]);
    for (const page of [host, guest]) {
      assert.equal(await page.locator('[aria-label$=", ship"]').count(), 0, 'target board reveals no ship cells');
      await click(page, 'My fleet');
      assert(await page.locator('[aria-label$=", ship"]').count() > 0, 'actor sees their own fleet after explicit reveal');
      await click(page, 'Targets');
    }

    const hostTurn = await host.getByText('Your turn · select a target', { exact: true }).count() > 0;
    const shooter = hostTurn ? host : guest, other = hostTurn ? guest : host;
    await shooter.getByTestId('battleship-cell-A1').click();
    assert(await button(shooter, 'Confirm A1').isEnabled(), 'selected shot is enabled for the authoritative current actor');
    await click(shooter, 'Confirm A1');
    await shooter.waitForTimeout(500);
    await refresh(shooter);
    await refresh(other);
    try {
      await shooter.getByText('Confirmed shots · 1', { exact: true }).waitFor({ timeout: 10_000 });
    } catch (error) {
      const rendered = await shooter.locator('body').innerText();
      const persisted = await services.pool.query<{ revision: number; lifecycle: string }>('SELECT revision,lifecycle FROM matches ORDER BY created_at DESC LIMIT 1');
      throw new Error(`Confirmed shot did not appear after reconciliation. Durable match: ${JSON.stringify(persisted.rows[0])}. Rendered text:\n${rendered}`, { cause: error });
    }
    await click(other, 'My fleet');
    await other.getByRole('button', { name: /^A1, (?:miss|hit|sunk)$/ }).waitFor();
    await Promise.all([host.screenshot({ path: join(evidence, 'host-after-shot.png') }), guest.screenshot({ path: join(evidence, 'guest-after-shot.png') })]);

    await spectator.getByLabel('Room code').fill(code);
    await click(spectator, 'Watch room');
    await spectator.getByRole('button', { name: 'Player 1 targets' }).waitFor();
    assert.equal(await spectator.getByRole('button', { name: 'My fleet' }).count(), 0);
    assert.equal(await spectator.getByTestId('remote-battleship-privacy-cover').count(), 0);
    await click(spectator, 'Player 2 targets');
    assert.equal(await spectator.locator('[aria-label$=", ship"]').count(), 0);
    await spectator.screenshot({ path: join(evidence, 'spectator-public-boards.png') });

    await options(host); await click(host, 'Offer draw'); await closeDialog(host);
    await refresh(guest); await options(guest); await click(guest, 'Accept draw');
    await closeDialog(guest); await refresh(host);
    await Promise.all([host.getByText('Draw · agreed', { exact: true }).waitFor(), guest.getByText('Draw · agreed', { exact: true }).waitFor()]);
    assert.equal(await host.getByRole('button', { name: /Confirm (?:shot|[A-Z]\d+)/ }).count(), 0);
    await options(host); await button(host, 'Offer rematch').waitFor(); await closeDialog(host);
    await host.screenshot({ path: join(evidence, 'agreed-draw-rematch-ready.png') });

    await options(host); await click(host, 'Offer rematch'); await closeDialog(host);
    await refresh(guest); await options(guest);
    const rematchAccepted = guest.waitForResponse(response => response.request().method() === 'POST'
      && /\/v1\/matches\/[0-9a-f-]+\/commands$/.test(new URL(response.url()).pathname)
      && response.ok());
    await click(guest, 'Accept rematch'); await rematchAccepted;
    await click(guest, 'Open rematch');
    await guest.getByTestId('remote-battleship-privacy-cover').waitFor();
    await refresh(host); await options(host); await click(host, 'Open rematch');
    await host.getByTestId('remote-battleship-privacy-cover').waitFor();
    await refresh(spectator); await options(spectator); await click(spectator, 'Watch rematch');
    await spectator.getByRole('heading', { name: 'Match options', exact: true }).waitFor({ state: 'hidden' });
    await spectator.getByRole('button', { name: 'Player 1 targets' }).waitFor();
    assert.equal(await spectator.getByTestId('remote-battleship-privacy-cover').count(), 0);
    await Promise.all([host.screenshot({ path: join(evidence, 'host-rematch-cover.png') }), spectator.screenshot({ path: join(evidence, 'spectator-rematch.png') })]);

    const durable = await services.pool.query<{ matches: string; links: string }>(
      `SELECT count(*)::text AS matches,(SELECT count(*) FROM rematch_links)::text AS links FROM matches WHERE game_id='battleship.naval.v1'`,
    );
    assert.deepEqual(durable.rows[0], { matches: '2', links: '1' });
    for (const telemetry of [hostTelemetry, guestTelemetry, spectatorTelemetry]) assertCleanTelemetry(telemetry);
    writeFileSync(join(evidence, 'network-telemetry.json'), `${JSON.stringify({ host: hostTelemetry, guest: guestTelemetry, spectator: spectatorTelemetry }, null, 2)}\n`, { mode: 0o600 });
  } finally {
    await Promise.allSettled(contexts.map(context => context.close()));
    await browser?.close();
    await transport?.close();
    await services.pool.end();
    await closeServer(site.server);
  }
});
