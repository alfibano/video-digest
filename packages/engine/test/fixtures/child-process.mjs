import { writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [mode, ...args] = process.argv.slice(2);

if (mode === 'echo-args') {
  process.stdout.write(JSON.stringify(args));
} else if (mode === 'sleep') {
  setInterval(() => {}, 1_000);
} else if (mode === 'stderr') {
  process.stderr.write('sentinel'.repeat(20_000));
} else if (mode === 'tree') {
  const grandchild = spawn(process.execPath, [fileURLToPath(import.meta.url), 'sleep'], {
    stdio: 'ignore',
  });
  if (grandchild.pid === undefined) throw new Error('grandchild did not start');
  await writeFile(args[0], String(grandchild.pid));
  setInterval(() => {}, 1_000);
}
