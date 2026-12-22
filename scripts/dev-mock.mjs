import net from 'node:net';
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4399;
const HEALTH_TIMEOUT_MS = 10_000;
const HEALTH_POLL_INTERVAL_MS = 50;

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptsDir, '..');
const mockServerScript = resolve(scriptsDir, 'mock-torn-api.mjs');
const astroBin = resolve(rootDir, 'node_modules/astro/bin/astro.mjs');

function tryBindPort(port) {
  return new Promise((resolvePort, rejectPort) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', (err) => rejectPort(err));
    tester.listen(port, HOST, () => {
      const addr = tester.address();
      const chosenPort = typeof addr === 'object' && addr ? addr.port : port;
      tester.close((closeErr) => {
        if (closeErr) rejectPort(closeErr);
        else resolvePort(chosenPort);
      });
    });
  });
}

async function findFreePort(preferredPort) {
  try {
    return await tryBindPort(preferredPort);
  } catch {
    return await tryBindPort(0);
  }
}

async function waitForHealth(port, mockProc) {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  const healthUrl = `http://${HOST}:${port}/health`;

  while (Date.now() < deadline) {
    if (mockProc.exitCode !== null) {
      throw new Error(`Mock Torn API server exited early with code ${mockProc.exitCode}.`);
    }
    try {
      const res = await fetch(healthUrl);
      if (res.ok) {
        const body = await res.json();
        if (body && body.ok === true) {
          return;
        }
      }
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, HEALTH_POLL_INTERVAL_MS));
  }

  throw new Error(`Timed out waiting for mock Torn API server health check at ${healthUrl}.`);
}

async function main() {
  const envPort = Number.parseInt(process.env.MOCK_TORN_PORT ?? String(DEFAULT_PORT), 10);
  const preferredPort = Number.isSafeInteger(envPort) && envPort > 0 ? envPort : DEFAULT_PORT;
  const mockPort = await findFreePort(preferredPort);

  const mockProc = spawn(process.execPath, [mockServerScript], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      MOCK_TORN_PORT: String(mockPort),
    },
  });

  let astroProc = null;
  let shuttingDown = false;

  const cleanup = (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;

    const pending = [];
    if (astroProc && astroProc.exitCode === null) {
      pending.push(new Promise((r) => astroProc.once('exit', r)));
      astroProc.kill('SIGTERM');
    }
    if (mockProc.exitCode === null) {
      pending.push(new Promise((r) => mockProc.once('exit', r)));
      mockProc.kill('SIGTERM');
    }

    const forceTimer = setTimeout(() => {
      if (astroProc && astroProc.exitCode === null) astroProc.kill('SIGKILL');
      if (mockProc.exitCode === null) mockProc.kill('SIGKILL');
      process.exit(exitCode);
    }, 2000);
    forceTimer.unref();

    Promise.all(pending).finally(() => {
      clearTimeout(forceTimer);
      process.exit(exitCode);
    });
  };

  process.once('SIGINT', () => cleanup(0));
  process.once('SIGTERM', () => cleanup(0));
  process.once('exit', () => {
    if (mockProc.exitCode === null) mockProc.kill('SIGTERM');
    if (astroProc && astroProc.exitCode === null) astroProc.kill('SIGTERM');
  });

  try {
    await waitForHealth(mockPort, mockProc);
  } catch (err) {
    console.error('[dev:mock]', err instanceof Error ? err.message : err);
    cleanup(1);
    return;
  }

  console.log('');
  console.log('[dev:mock] Local mock Torn API is ready!');
  console.log(`[dev:mock] Proxy target: http://${HOST}:${mockPort} (proxied at /__mock_torn_api)`);
  console.log('[dev:mock] Paste any API key in the app (for example: MOCK_DEV_KEY_1234)');
  console.log('');

  const extraAstroArgs = process.argv.slice(2);
  const astroArgs = ['dev', ...extraAstroArgs];
  if (!extraAstroArgs.includes('--background') && !extraAstroArgs.includes('--ignore-lock')) {
    astroArgs.push('--ignore-lock');
  }
  astroProc = spawn(process.execPath, [astroBin, ...astroArgs], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      TORN_MOCK_API: '1',
      MOCK_TORN_PORT: String(mockPort),
    },
  });

  astroProc.once('exit', (code, signal) => {
    cleanup(signal ? 0 : (code ?? 0));
  });

  mockProc.once('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[dev:mock] Mock Torn API server stopped unexpectedly (code ${code ?? 'unknown'}).`);
      cleanup(code || 1);
    }
  });
}

main().catch((err) => {
  console.error('[dev:mock] Fatal error:', err);
  process.exit(1);
});
