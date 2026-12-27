// Runs a command beside emulators of its own, on free ports:
//   node with_emulator.mjs node --test firestore.rules.test.mjs
// The Storage tests (storage.rules, project_files.rules) get the Storage emulator, all others Firestore.
// Both need Java 21 and a jar of firebase-tools': `npx firebase setup:emulators:firestore` (or `:storage`).
import { spawn } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const STORAGE_TEST = /(^|\/)(storage|project_files)\.rules\.test\.mjs$/;
const dir = process.env.FIREBASE_EMULATORS_PATH ?? join(homedir(), '.cache/firebase/emulators');
const root = fileURLToPath(new URL('..', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'rules-emulator-'));
const running = [];

const freePort = () => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function start(name, port, command, args, options) {
  const log = join(work, `${name}.log`);
  const fd = openSync(log, 'w');
  const child = spawn(command, args, { stdio: ['ignore', fd, fd], ...options });
  closeSync(fd);
  let gone = false;
  const exited = new Promise((resolve) => { for (const e of ['exit', 'error']) child.on(e, () => { gone = true; resolve(); }); });
  running.push({ child, exited });
  for (let i = 0; i < 240 && !gone; i++) {
    if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`The ${name} emulator did not start.\n${readFileSync(log, 'utf8').slice(-4000)}`);
}

async function firestore() {
  const jar = readdirSync(dir).filter((f) => /^cloud-firestore-emulator.*\.jar$/.test(f)).sort().at(-1);
  if (!jar) throw new Error(`No Firestore emulator in ${dir}.`);
  const port = await freePort();
  await start('Firestore', port, 'java', ['-jar', join(dir, jar), '--host', '127.0.0.1', '--port', `${port}`]);
  return { FIRESTORE_EMULATOR_PORT: `${port}` };
}

// The buckets and their rules are those of firebase.json and .firebaserc, copied to a folder of its own: only the port differs.
async function storage() {
  const require = createRequire(import.meta.url);
  const { storage: jar } = require('firebase-tools/lib/emulator/downloadableEmulatorInfo.json');
  const path = join(dir, jar.downloadPathRelativeToCacheDir);
  if (!existsSync(path)) throw new Error(`No Storage rules runtime: ${path} is missing.`);
  const port = await freePort();
  const { storage: targets } = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8'));
  for (const file of ['.firebaserc', ...targets.map((t) => t.rules)]) copyFileSync(join(root, file), join(work, file));
  writeFileSync(join(work, 'firebase.json'), JSON.stringify({
    storage: targets,
    emulators: { storage: { host: '127.0.0.1', port }, ui: { enabled: false } },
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
  process.exitCode = await new Promise((resolve, reject) => {
    spawn(command, args, { stdio: 'inherit', env }).on('error', reject).on('exit', (code) => resolve(code ?? 1));
  });
} finally {
  for (const { child } of running) child.kill();
  await Promise.all(running.map((r) => r.exited));
  rmSync(work, { recursive: true, force: true });
}
