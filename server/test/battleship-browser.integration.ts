import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { once } from 'node:events';
import { chromium, type Page, type Request } from 'playwright';
import { battleshipGameModule, cellsForPlacement, type BattleshipCell, type BattleshipState } from '@little-game-hub/game-battleship';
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

function assertCleanTelemetry(telemetry: BrowserTelemetry, maxSuperseded = 8, maxSupersededMutations = 1) {
  assert.deepEqual(telemetry.errors, []);
  assert(telemetry.superseded.length <= maxSuperseded,
    `bounded navigation supersessions (${telemetry.superseded.length}/${maxSuperseded}): ${JSON.stringify(telemetry.superseded)}`);
  assert(telemetry.superseded.every(({ request, elapsedMs }) => /^[A-Z]+ \/v1\//.test(request)
    && elapsedMs >= 0 && elapsedMs < 9_000 && !/[?&](?:token|credential|code|proof)=/i.test(request)),
  `superseded requests must be fast API cancellations with no URL secrets: ${JSON.stringify(telemetry.superseded)}`);
  const supersededMutations = telemetry.superseded.filter(({ request }) => /POST \/v1\/matches\/[0-9a-f-]+\/(?:actions|commands)$/.test(request));
  assert(supersededMutations.length <= maxSupersededMutations,
    `already-confirmed match mutation supersessions stay within rendered submissions (${supersededMutations.length}/${maxSupersededMutations}): ${JSON.stringify(supersededMutations)}`);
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

async function refresh(page: Page) {
  await options(page);
  await click(page, 'Refresh match');
  await closeDialog(page);
}
async function options(page: Page) { await click(page, /Match options/); }
async function closeDialog(page: Page) { await click(page, 'Close'); }

async function captureSpectatorBoards(page: Page, label: 'before' | 'after') {
  const captureRoot = process.env.LGH_BATTLESHIP_WATCHER_CAPTURE_DIR;
  if (!captureRoot) return;
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 851, height: 393 });
  await page.waitForTimeout(250);
  const first = page.getByTestId('battleship-target-board-slot');
  const second = page.getByTestId('battleship-player-2-target-board-slot');
  const [firstBounds, secondBounds] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  assert(firstBounds && secondBounds, 'both spectator boards expose screenshot bounds');
  const x = Math.min(firstBounds.x, secondBounds.x);
  const y = Math.min(firstBounds.y, secondBounds.y);
  const right = Math.max(firstBounds.x + firstBounds.width, secondBounds.x + secondBounds.width);
  const bottom = Math.max(firstBounds.y + firstBounds.height, secondBounds.y + secondBounds.height);
  mkdirSync(captureRoot, { recursive: true });
  await page.screenshot({ path: join(captureRoot, `${label}-full.png`), fullPage: true });
  await page.screenshot({
    path: join(captureRoot, `${label}-component-boards.png`),
    clip: { x, y, width: right - x, height: bottom - y },
  });
  writeFileSync(join(captureRoot, `${label}-bounds.json`), `${JSON.stringify({
    viewport: page.viewportSize(),
    document: await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    })),
    boards: { player1: firstBounds, player2: secondBounds },
  }, null, 2)}\n`, { mode: 0o600 });
  if (originalViewport) await page.setViewportSize(originalViewport);
}

async function auditSpectatorLandscapeMatrix(page: Page, label: 'before' | 'after') {
  const captureRoot = process.env.LGH_BATTLESHIP_WATCHER_MATRIX_DIR;
  if (!captureRoot) return;
  const originalViewport = page.viewportSize();
  const cases = [
    { name: 'phone-851x393', width: 851, height: 393, zoom: 1 },
    { name: 'tablet-1024x600', width: 1024, height: 600, zoom: 1 },
    { name: 'large-type-125-800x340', width: 800, height: 340, zoom: 1.25 },
  ];
  const results = [];
  mkdirSync(captureRoot, { recursive: true });
  for (const testCase of cases) {
    await page.setViewportSize({ width: testCase.width, height: testCase.height });
    await page.evaluate(zoom => { document.documentElement.style.zoom = String(zoom); }, testCase.zoom);
    await page.waitForTimeout(250);
    const measured = await page.evaluate(() => {
      const bounds = (selector: string) => {
        const node = document.querySelector(selector);
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
      };
      const publicCells = [...document.querySelectorAll('[data-testid="battleship-board-target"] [aria-label], [data-testid="battleship-board-player-2-targets"] [aria-label]')];
      return {
        viewport: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
        document: { scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
        root: bounds('[data-testid="remote-battleship-root"]'),
        boards: {
          player1: bounds('[data-testid="battleship-board-target"]'),
          player2: bounds('[data-testid="battleship-board-player-2-targets"]'),
        },
        slots: {
          player1: bounds('[data-testid="battleship-target-board-slot"]'),
          player2: bounds('[data-testid="battleship-player-2-target-board-slot"]'),
        },
        labels: {
          player1: document.querySelector('[data-testid="battleship-player-1-board-label"]')?.textContent ?? null,
          player2: document.querySelector('[data-testid="battleship-player-2-board-label"]')?.textContent ?? null,
        },
        privacy: {
          ownBoards: document.querySelectorAll('[data-testid="battleship-board-own"], [data-testid="battleship-board-setup"]').length,
          intactShipCells: document.querySelectorAll('[aria-label$=", ship"]').length,
          confirms: [...document.querySelectorAll('[role="button"]')].filter(node => /^Confirm(?: |$)/.test(node.getAttribute('aria-label') ?? node.textContent ?? '')).length,
          selectedTargets: document.querySelectorAll('[data-testid^="battleship-selection-"]').length,
          invalidPublicCells: publicCells.filter(node => !/, (?:unknown|miss|hit|sunk)$/.test(node.getAttribute('aria-label') ?? '')).map(node => node.getAttribute('aria-label')),
        },
      };
    });
    const first = measured.boards.player1, second = measured.boards.player2;
    assert(first && second && measured.root && measured.slots.player1 && measured.slots.player2, `${testCase.name} exposes both board bounds`);
    assert(Math.abs(first.width - second.width) <= 1 && Math.abs(first.height - second.height) <= 1,
      `${testCase.name} gives both public boards equal prominence: ${JSON.stringify(measured.boards)}`);
    assert(Math.abs(first.y - second.y) <= 2 && second.x >= first.right,
      `${testCase.name} keeps both public boards side by side: ${JSON.stringify(measured.boards)}`);
    for (const board of [first, second]) assert(board.x >= -1 && board.y >= -1
      && board.right <= measured.viewport.width + 1 && board.bottom <= measured.viewport.height + 1,
    `${testCase.name} board stays inside the visual viewport: ${JSON.stringify({ board, viewport: measured.viewport })}`);
    assert(measured.document.scrollWidth <= measured.viewport.width + 1 && measured.document.scrollHeight <= measured.viewport.height + 1,
      `${testCase.name} has no document scroll: ${JSON.stringify({ document: measured.document, viewport: measured.viewport })}`);
    assert.deepEqual(measured.labels, testCase.zoom > 1 ? {
      player1: 'P1 shots → P2',
      player2: 'P2 shots → P1',
    } : {
      player1: 'Player 1 shots · Player 2 target board',
      player2: 'Player 2 shots · Player 1 target board',
    });
    assert.deepEqual(measured.privacy, { ownBoards: 0, intactShipCells: 0, confirms: 0, selectedTargets: 0, invalidPublicCells: [] });
    const x = Math.min(measured.slots.player1.x, measured.slots.player2.x);
    const y = Math.min(measured.slots.player1.y, measured.slots.player2.y);
    const right = Math.max(measured.slots.player1.right, measured.slots.player2.right);
    const bottom = Math.max(measured.slots.player1.bottom, measured.slots.player2.bottom);
    await page.screenshot({ path: join(captureRoot, `${label}-matrix-${testCase.name}-full.png`), fullPage: true });
    await page.screenshot({ path: join(captureRoot, `${label}-matrix-${testCase.name}-boards.png`), clip: { x, y, width: right - x, height: bottom - y } });
    results.push({ ...testCase, ...measured });
  }
  writeFileSync(join(captureRoot, `${label}-matrix-results.json`), `${JSON.stringify(results, null, 2)}\n`, { mode: 0o600 });
  await page.evaluate(() => { document.documentElement.style.zoom = '1'; });
  if (originalViewport) await page.setViewportSize(originalViewport);
}

function coordinate(cell: BattleshipCell) {
  return `${String.fromCharCode(65 + cell.col)}${cell.row + 1}`;
}

async function fireRendered(page: Page, cell: BattleshipCell, expectedShots: number) {
  await page.getByText('Your turn', { exact: true }).waitFor({ timeout: 15_000 });
  await page.getByTestId(`battleship-cell-${coordinate(cell)}`).tap();
  const accepted = page.waitForResponse(response => response.request().method() === 'POST'
    && /\/v1\/matches\/[0-9a-f-]+\/actions$/.test(new URL(response.url()).pathname)
    && response.ok());
  await click(page, `Confirm ${coordinate(cell)}`);
  await accepted;
  await page.waitForFunction(expected => {
    const board = document.querySelector('[data-testid="battleship-board-target"]');
    return [...(board?.querySelectorAll('[aria-label]') ?? [])]
      .filter(node => /, (?:miss|hit|sunk)$/.test(node.getAttribute('aria-label') ?? '')).length >= expected;
  }, expectedShots, { timeout: 15_000 });
}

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
    await host.getByRole('radio', { name: 'Classic · 10×10 · five ships' }).click();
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
    await host.getByTestId('battleship-board-own').waitFor();
    await refresh(guest);
    await click(guest, 'Ready Player 2');
    await guest.getByTestId('battleship-board-own').waitFor();
    await refresh(host);
    await Promise.all([host.getByTestId('battleship-board-target').waitFor(), guest.getByTestId('battleship-board-target').waitFor()]);
    for (const page of [host, guest]) {
      assert.equal(await page.getByTestId('battleship-board-target').locator('[aria-label$=", ship"]').count(), 0, 'target board reveals no ship cells');
      assert(await page.getByTestId('battleship-board-own').locator('[aria-label$=", ship"]').count() > 0, 'actor simultaneously sees their own fleet after explicit reveal');
      assert.equal(await page.getByRole('tab').count(), 0, 'combat has no target/fleet tabs');
    }

    const hostTurn = await host.getByText('Your turn', { exact: true }).count() > 0;
    const shooter = hostTurn ? host : guest, other = hostTurn ? guest : host;
    await shooter.getByTestId('battleship-cell-A1').tap();
    assert(await button(shooter, 'Confirm A1').isEnabled(), 'selected shot is enabled for the authoritative current actor');
    await click(shooter, 'Confirm A1');
    await shooter.waitForTimeout(500);
    await refresh(shooter);
    await refresh(other);
    try {
      await shooter.getByTestId('battleship-board-target').getByRole('button', { name: /^A1, (?:miss|hit|sunk)$/ }).waitFor({ timeout: 10_000 });
    } catch (error) {
      const rendered = await shooter.locator('body').innerText();
      const persisted = await services.pool.query<{ revision: number; lifecycle: string }>('SELECT revision,lifecycle FROM matches ORDER BY created_at DESC LIMIT 1');
      throw new Error(`Confirmed shot did not appear after reconciliation. Durable match: ${JSON.stringify(persisted.rows[0])}. Rendered text:\n${rendered}`, { cause: error });
    }
    await other.getByTestId('battleship-board-own').getByRole('button', { name: /^A1, (?:miss|hit|sunk)$/ }).waitFor();
    await Promise.all([host.screenshot({ path: join(evidence, 'host-after-shot.png') }), guest.screenshot({ path: join(evidence, 'guest-after-shot.png') })]);

    await spectator.getByLabel('Room code').fill(code);
    await click(spectator, 'Watch room');
    await spectator.getByTestId('battleship-board-target').waitFor();
    await spectator.getByTestId('battleship-board-player-2-targets').waitFor();
    await spectator.getByLabel('Player 1 shots at Player 2, public target board, 10 by 10', { exact: true }).waitFor();
    await spectator.getByLabel('Player 2 shots at Player 1, public target board, 10 by 10', { exact: true }).waitFor();
    assert.equal(await spectator.getByTestId('battleship-board-own').count(), 0);
    assert.equal(await spectator.getByTestId('remote-battleship-privacy-cover').count(), 0);
    assert.equal(await spectator.locator('[aria-label$=", ship"]').count(), 0);
    await click(spectator, 'Shot history');
    await spectator.getByRole('heading', { name: 'Shot history', exact: true }).waitFor();
    await click(spectator, hostTurn ? 'Player 1' : 'Player 2');
    await spectator.getByText(/Player [12] confirmed shots · 1/, { exact: false }).waitFor();
    await closeDialog(spectator);
    await spectator.screenshot({ path: join(evidence, 'spectator-public-boards.png') });
    const watcherCaptureLabel = process.env.LGH_BATTLESHIP_WATCHER_CAPTURE_LABEL === 'after' ? 'after' : 'before';
    await captureSpectatorBoards(spectator, watcherCaptureLabel);
    await auditSpectatorLandscapeMatrix(spectator, watcherCaptureLabel);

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
    await spectator.getByTestId('battleship-board-target').waitFor();
    await spectator.getByTestId('battleship-board-player-2-targets').waitFor();
    await spectator.getByLabel('Player 1 shots at Player 2, public target board, 10 by 10', { exact: true }).waitFor();
    await spectator.getByLabel('Player 2 shots at Player 1, public target board, 10 by 10', { exact: true }).waitFor();
    assert.equal(await spectator.getByTestId('remote-battleship-privacy-cover').count(), 0);
    await Promise.all([host.screenshot({ path: join(evidence, 'host-rematch-cover.png') }), spectator.screenshot({ path: join(evidence, 'spectator-rematch.png') })]);

    const durable = await services.pool.query<{ matches: string; links: string }>(
      `SELECT count(*)::text AS matches,(SELECT count(*) FROM rematch_links)::text AS links FROM matches WHERE game_id='battleship.naval.v1'`,
    );
    assert.deepEqual(durable.rows[0], { matches: '2', links: '1' });
    // Explicit refreshes around placement, draw, and rematch can supersede one
    // in-flight long poll each. Keep the allowance bounded to those navigations;
    // mutation cancellations retain the stricter default below.
    const maximumClassicLifecycleSupersessions = 12;
    // This journey renders exactly three action submissions: two fleet
    // placements and one shot. A refresh can make CDP report the settled fetch
    // as aborted, but the bound must never exceed the submissions made.
    const maximumClassicLifecycleMutationSupersessions = 3;
    for (const telemetry of [hostTelemetry, guestTelemetry, spectatorTelemetry]) {
      assertCleanTelemetry(telemetry, maximumClassicLifecycleSupersessions, maximumClassicLifecycleMutationSupersessions);
    }
    writeFileSync(join(evidence, 'network-telemetry.json'), `${JSON.stringify({ host: hostTelemetry, guest: guestTelemetry, spectator: spectatorTelemetry }, null, 2)}\n`, { mode: 0o600 });
  } finally {
    await Promise.allSettled(contexts.map(context => context.close()));
    await browser?.close();
    await transport?.close();
    await services.pool.end();
    await closeServer(site.server);
  }
});

test('rendered Quick Fleet retains help focus across an opponent update and reaches a natural sunk-fleet win', { timeout: 240_000 }, async () => {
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
      tls, allowedOrigin: site.origin, serverName: 'Battleship natural-win QA', identities: services.identities,
      lobby: new LobbyService(services.pool, services.identities, registry, services.identities.hasher),
      coordinator: new MatchCoordinator(services.pool, services.identities, registry, services.identities.hasher),
      limits: { rateLimitPerMinute: 10_000 },
    });
    const listener = await transport.listen();
    const leaf = new X509Certificate(tls.cert);
    const pin = `sha256/${createHash('sha256').update(leaf.publicKey.export({ type: 'spki', format: 'der' })).digest('base64')}`;
    const pairings = await Promise.all(['Natural host', 'Natural guest'].map(label => services.identities.issuePairingCode(label)));
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (let index = 0; index < 2; index += 1) contexts.push(await browser.newContext({
      viewport: { width: 1024, height: 768 }, ignoreHTTPSErrors: true, hasTouch: true, reducedMotion: 'reduce',
    }));
    const [host, guest] = await Promise.all([contexts[0]!.newPage(), contexts[1]!.newPage()]);
    const [hostTelemetry, guestTelemetry] = await Promise.all([telemetryFor(host), telemetryFor(guest)]);
    await Promise.all([
      enterNetwork(host, site.origin, listener.port, pin, pairings[0]!.pairingCode, 'Natural host'),
      enterNetwork(guest, site.origin, listener.port, pin, pairings[1]!.pairingCode, 'Natural guest'),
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
    await Promise.all([click(host, 'Reveal my board'), click(guest, 'Reveal my board')]);
    await Promise.all([click(host, 'Randomize fleet'), click(guest, 'Randomize fleet')]);
    await host.screenshot({ path: join(evidence, 'natural-setup-full.png'), fullPage: true });
    await host.getByTestId('battleship-setup-root').screenshot({ path: join(evidence, 'natural-setup-component.png') });
    await click(host, 'Ready Player 1');
    await host.getByTestId('battleship-board-own').waitFor();
    await refresh(guest);
    await click(guest, 'Ready Player 2');
    await guest.getByTestId('battleship-board-own').waitFor();
    await refresh(host);
    await Promise.all([host.getByText(/(?:Your turn|Player \d to fire)/).waitFor(), guest.getByText(/(?:Your turn|Player \d to fire)/).waitFor()]);

    const stored = await services.pool.query<{ canonical_state: unknown }>(
      `SELECT canonical_state FROM matches WHERE game_id='battleship.naval.v1' ORDER BY created_at DESC LIMIT 1`,
    );
    const decoded = battleshipGameModule.deserializeState(stored.rows[0]!.canonical_state);
    assert(decoded.valid, 'rendered setup persisted a valid authoritative Battleship state');
    const state: BattleshipState = decoded.state;
    assert.equal(state.phase, 'combat');
    const pages = [host, guest] as const;
    const winnerIndex = state.starterIndex;
    const loserIndex = winnerIndex === 0 ? 1 : 0;
    const winner = pages[winnerIndex]!;
    const loser = pages[loserIndex]!;
    const target = state.players[loserIndex]!;
    const winnerState = state.players[winnerIndex]!;
    assert(target.fleet && winnerState.fleet);
    const winningShots = target.fleet.flatMap(placement => {
      const rule = state.rules.ships.find(ship => ship.id === placement.id);
      assert(rule);
      return cellsForPlacement(placement, rule);
    });
    const winnerFleet = new Set(winnerState.fleet.flatMap(placement => {
      const rule = state.rules.ships.find(ship => ship.id === placement.id);
      assert(rule);
      return cellsForPlacement(placement, rule).map(cell => `${cell.row}:${cell.col}`);
    }));
    const losingMisses: BattleshipCell[] = [];
    for (let row = 0; row < state.rules.boardSize; row += 1) for (let col = 0; col < state.rules.boardSize; col += 1) {
      if (!winnerFleet.has(`${row}:${col}`)) losingMisses.push({ row, col });
    }
    assert(losingMisses.length >= winningShots.length - 1);

    await click(loser, 'Shot history');
    const history = loser.getByTestId('board-game-dialog');
    await history.waitFor();
    const close = button(loser, 'Close');
    await close.focus();
    assert.equal(await loser.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close');
    await fireRendered(winner, winningShots[0]!, 1);
    const firstCoordinate = coordinate(winningShots[0]!);
    await loser.getByTestId('battleship-board-own').getByRole('button', { name: new RegExp(`^${firstCoordinate}, (?:hit|sunk)$`) }).waitFor({ timeout: 15_000 });
    assert(await history.isVisible(), 'shot history remains open after the authoritative opponent update');
    assert.equal(await loser.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close', 'dialog focus survives the opponent update');
    assert(await loser.getByTestId('battleship-board-own').isVisible(), 'own fleet remains rendered after the opponent update');
    assert(await loser.getByTestId('battleship-board-target').isVisible(), 'target board remains rendered simultaneously after the opponent update');
    await loser.screenshot({ path: join(evidence, 'opponent-update-history-full.png'), fullPage: true });
    await history.screenshot({ path: join(evidence, 'opponent-update-history-component.png') });
    await closeDialog(loser);
    await loser.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Shot history');

    for (let index = 0; index < winningShots.length; index += 1) {
      if (index > 0) await fireRendered(winner, winningShots[index]!, index + 1);
      if (index === state.rules.ships[0]!.length - 1) {
        const sunkCoordinate = coordinate(winningShots[index]!);
        await winner.getByTestId('battleship-board-target').getByRole('button', { name: `${sunkCoordinate}, sunk`, exact: true }).waitFor();
        await click(winner, 'Shot history');
        await winner.getByText(`${sunkCoordinate} · sunk · ${state.rules.ships[0]!.id} sunk`, { exact: true }).waitFor();
        await closeDialog(winner);
        await winner.screenshot({ path: join(evidence, 'natural-first-sink-full.png'), fullPage: true });
        await winner.getByTestId('battleship-match-root').screenshot({ path: join(evidence, 'natural-first-sink-component.png') });
      }
      if (index < winningShots.length - 1) {
        await fireRendered(loser, losingMisses[index]!, index + 1);
      }
    }

    await Promise.all([
      winner.getByText('You win · fleet destroyed', { exact: true }).waitFor({ timeout: 15_000 }),
      loser.getByText('You lose · fleet destroyed', { exact: true }).waitFor({ timeout: 15_000 }),
    ]);
    assert.equal(await winner.getByRole('button', { name: /Confirm (?:shot|[A-Z]\d+)/ }).count(), 0);
    await winner.screenshot({ path: join(evidence, 'natural-win-full.png'), fullPage: true });
    await winner.getByTestId('battleship-match-root').screenshot({ path: join(evidence, 'natural-win-component.png') });
    await loser.screenshot({ path: join(evidence, 'natural-loss-full.png'), fullPage: true });
    await loser.getByTestId('battleship-match-root').screenshot({ path: join(evidence, 'natural-loss-component.png') });

    const durable = await services.pool.query<{ lifecycle: string; revision: number; canonical_state: unknown }>(
      `SELECT lifecycle,revision,canonical_state FROM matches WHERE game_id='battleship.naval.v1' ORDER BY created_at DESC LIMIT 1`,
    );
    assert.equal(durable.rows[0]!.lifecycle, 'completed');
    assert.equal(durable.rows[0]!.revision, 2 + winningShots.length + winningShots.length - 1);
    const terminal = battleshipGameModule.deserializeState(durable.rows[0]!.canonical_state);
    assert(terminal.valid);
    assert.deepEqual(terminal.state.outcome, {
      status: 'completed', reason: 'fleet-destroyed',
      winnerId: state.players[winnerIndex]!.actorId, loserId: state.players[loserIndex]!.actorId,
    });
    writeFileSync(join(evidence, 'natural-network-telemetry.json'), `${JSON.stringify({ host: hostTelemetry, guest: guestTelemetry }, null, 2)}\n`, { mode: 0o600 });
    // The original eight-request bound covers navigation/setup. A full natural game adds
    // one possible fast poll cancellation for each of its 2n-1 rendered actions.
    const maximumNaturalGameSupersessions = 8 + (2 * winningShots.length) - 1;
    // Each browser sends one placement and at most n shots. A CDP-level abort
    // reported after the fetch has already reconciled must never exceed those submissions.
    const maximumNaturalGameMutationSupersessions = winningShots.length + 1;
    for (const telemetry of [hostTelemetry, guestTelemetry]) {
      assertCleanTelemetry(telemetry, maximumNaturalGameSupersessions, maximumNaturalGameMutationSupersessions);
    }
  } finally {
    await Promise.allSettled(contexts.map(context => context.close()));
    await browser?.close();
    await transport?.close();
    await services.pool.end();
    await closeServer(site.server);
  }
});
