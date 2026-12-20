import { readdirSync, lstatSync, existsSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';

// Explicit discovery works on Node 22 without shell glob expansion. Bound file
// concurrency so subprocess deadline/memory regressions retain real CPU time.
const files = new Set();
const testName = /\.test\.(?:[cm]?js|tsx?)$/;
function discover(path) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    if (['helpers', 'node_modules'].includes(basename(path)) || basename(path).startsWith('.')) return;
    for (const entry of readdirSync(path).sort()) discover(resolve(path, entry));
  } else if (stat.isFile() && testName.test(path)) files.add(path);
}
try {
  const selections = process.argv.slice(2);
  for (const selection of selections.length ? selections : ['tests']) {
    const path = resolve(selection);
    if (!existsSync(path)) {
      if (!selections.length) continue;
      throw new Error(`Test selection does not exist: ${selection}`);
    }
    discover(path);
  }
  if (!files.size) throw new Error('No test files found in the selected paths.');
  const result = spawnSync(process.execPath, [
    '--import', import.meta.resolve('tsx'), '--test', `--test-concurrency=${Math.max(1, Math.min(4, availableParallelism()))}`, ...[...files].sort(),
  ], { stdio: 'inherit', env: process.env });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
