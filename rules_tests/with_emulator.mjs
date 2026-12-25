// Runs a command beside a Firestore emulator of its own, on a free port:
//   node with_emulator.mjs node --test firestore.rules.test.mjs
// The emulator is the jar firebase-tools downloads (`firebase setup:emulators:firestore`).
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const dir = process.env.FIREBASE_EMULATORS_PATH ?? join(homedir(), '.cache/firebase/emulators');
const jar = readdirSync(dir).filter((f) => /^cloud-firestore-emulator.*\.jar$/.test(f)).sort().at(-1);
if (!jar) throw new Error(`No Firestore emulator in ${dir}.`);
const port = await new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const emulator = spawn('java', ['-jar', join(dir, jar), '--host', '127.0.0.1', '--port', `${port}`], { stdio: 'ignore' });
let up = false;
for (let i = 0; i < 120 && !up; i++) {
  await new Promise((r) => setTimeout(r, 250));
  up = await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false);
}
if (!up) { emulator.kill(); throw new Error('The Firestore emulator did not start.'); }
const [command, ...args] = process.argv.slice(2);
spawn(command, args, { stdio: 'inherit', env: { ...process.env, FIRESTORE_EMULATOR_PORT: `${port}` } })
  .on('exit', (code) => { emulator.kill(); process.exitCode = code ?? 1; });
