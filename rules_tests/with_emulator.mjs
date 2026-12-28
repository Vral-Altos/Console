// Runs a command beside emulators of its own, on free ports:
//   node with_emulator.mjs node --test firestore.rules.test.mjs
// The Storage tests (storage.rules, project_files.rules, soc_files.rules) get the Storage emulator, all others Firestore.
// Runs may overlap. A run that is stopped (SIGINT, SIGTERM, SIGHUP) takes everything it started with it.
// Both need Java 21 and a jar of firebase-tools': `npx firebase setup:emulators:firestore` (or `:storage`).
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { constants, homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const STORAGE_TEST = /(^|\/)(storage|project_files|soc_files)\.rules\.test\.mjs$/;
const dir = process.env.FIREBASE_EMULATORS_PATH ?? join(homedir(), '.cache/firebase/emulators');
const root = fileURLToPath(new URL('..', import.meta.url));
const running = [];
let ending, exitCode;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { exitCode = 128 + constants.signals[signal]; end(); });
const work = mkdtempSync(join(tmpdir(), 'rules-emulator-'));

// All are held until the last is known, so they differ.
async function freePorts(count) {
  const servers = await Promise.all(Array.from({ length: count }, () => new Promise((resolve, reject) => {
    const s = createServer().on('error', reject).listen(0, '127.0.0.1', () => resolve(s));
  })));
  const ports = servers.map((s) => s.address().port);
  await Promise.all(servers.map((s) => new Promise((resolve) => { s.close(resolve); })));
  return ports;
}

function launch(command, args, options) {
  if (ending) throw new Error('Stopped.');
  const child = spawn(command, args, options);
  const exited = new Promise((resolve, reject) => { child.on('error', reject).on('exit', (code) => resolve(code ?? 1)); });
  running.push({ child, exited });
  return exited;
}

// Everything this process started, and what that started: the emulators have processes of their own.
function family() {
  const all = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const found = running.map((r) => r.child.pid).filter((pid) => all.some(([p, parent]) => p === pid && parent === process.pid));
  for (const pid of found) found.push(...all.filter(([, parent]) => parent === pid).map(([p]) => p));
  return found;
}

const alive = (pid) => { try { return process.kill(pid, 0); } catch { return false; } };

// Asks first, then kills what is left. Not by process group: the emulators stay in ours, so that killing it takes them too.
async function stopAll() {
  const before = family();
  for (const { child } of running) child.kill();
  await Promise.race([Promise.allSettled(running.map((r) => r.exited)), new Promise((r) => setTimeout(r, 5000))]);
  const left = [...new Set([...before, ...family()])].filter(alive);
  for (const pid of left) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  for (let i = 0; i < 40 && left.some(alive); i++) await new Promise((r) => setTimeout(r, 50));
}

const end = () => ending ??= stopAll()
  .catch((e) => { console.error(e); exitCode ||= 1; for (const { child } of running) child.kill('SIGKILL'); })
  .finally(() => { rmSync(work, { recursive: true, force: true, maxRetries: 5 }); process.exit(exitCode); });

async function start(name, port, command, args, options) {
  const log = join(work, `${name}.log`);
  const fd = openSync(log, 'w');
  let gone = false;
  launch(command, args, { stdio: ['ignore', fd, fd], ...options }).catch(() => {}).then(() => { gone = true; });
  closeSync(fd);
  for (let i = 0; i < 240 && !gone; i++) {
    if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`The ${name} emulator did not start.\n${readFileSync(log, 'utf8').slice(-4000)}`);
}

async function firestore() {
  const jar = readdirSync(dir).filter((f) => /^cloud-firestore-emulator.*\.jar$/.test(f)).sort().at(-1);
  if (!jar) throw new Error(`No Firestore emulator in ${dir}.`);
  const [port] = await freePorts(1);
  await start('Firestore', port, 'java', ['-jar', join(dir, jar), '--host', '127.0.0.1', '--port', `${port}`]);
  return { FIRESTORE_EMULATOR_PORT: `${port}` };
}

// The buckets and their rules are those of firebase.json and .firebaserc, copied to a folder of its own: only the ports differ.
// The hub and logging come with every firebase-tools emulator; on their default ports two runs would collide.
async function storage() {
  const require = createRequire(import.meta.url);
  const { storage: jar } = require('firebase-tools/lib/emulator/downloadableEmulatorInfo.json');
  const path = join(dir, jar.downloadPathRelativeToCacheDir);
  if (!existsSync(path)) throw new Error(`No Storage rules runtime: ${path} is missing.`);
  const [port, hub, logging] = await freePorts(3);
  const { storage: targets } = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8'));
  for (const file of ['.firebaserc', ...targets.map((t) => t.rules)]) copyFileSync(join(root, file), join(work, file));
  writeFileSync(join(work, 'firebase.json'), JSON.stringify({
    storage: targets,
    emulators: {
      storage: { host: '127.0.0.1', port },
      hub: { host: '127.0.0.1', port: hub },
      logging: { host: '127.0.0.1', port: logging },
      ui: { enabled: false },
    },
  }));
  await start('Storage', port, process.execPath,
    [require.resolve('firebase-tools/lib/bin/firebase.js'), 'emulators:start', '--only', 'storage', '--project', 'demo-va-console'],
    { cwd: work, env: { ...process.env, TMPDIR: work } }); // it keeps uploads in the temporary folder
  return { STORAGE_EMULATOR_PORT: `${port}` };
}

const [command, ...args] = process.argv.slice(2);
const tests = args.filter((a) => a.endsWith('.test.mjs'));
try {
  const env = { ...process.env };
  if (tests.some((t) => STORAGE_TEST.test(t))) Object.assign(env, await storage());
  if (!tests.length || tests.some((t) => !STORAGE_TEST.test(t))) Object.assign(env, await firestore());
  const code = await launch(command, args, { stdio: 'inherit', env });
  exitCode ??= code;
} catch (e) {
  if (!ending) console.error(e);
  exitCode ??= 1;
}
await end();
