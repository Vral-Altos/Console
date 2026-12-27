// The wrapper itself: runs may overlap, and a stopped run leaves nothing behind.
//   node --test with_emulator.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

// A wrapper in a process group and a temporary folder of its own, so that what it leaves behind can be seen, and removed.
function run(t, ...command) {
  const tmp = mkdtempSync(join(tmpdir(), 'with-emulator-test-'));
  const env = { ...process.env, TMPDIR: tmp };
  delete env.NODE_TEST_CONTEXT; // or a `node --test` inside reports to this one
  const child = spawn(process.execPath, ['with_emulator.mjs', ...command], { cwd: here, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const wrapper = { child, output: '', exited: new Promise((resolve) => { child.on('exit', (code, signal) => resolve({ code, signal })); }) };
  for (const out of [child.stdout, child.stderr]) out.on('data', (d) => { wrapper.output += d; });
  wrapper.group = () => execFileSync('ps', ['-A', '-o', 'pgid=,stat=,args='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split(/\s+/))
    .filter(([pgid, stat]) => pgid === `${child.pid}` && !stat.startsWith('Z')).map(([, , ...args]) => args.join(' '));
  wrapper.left = () => readdirSync(tmp);
  t.after(() => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* nothing left */ }
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  });
  return wrapper;
}

async function until(what, wrapper, holds) {
  for (let i = 0; i < 300; i++) {
    if (holds()) return;
    assert.equal(wrapper.child.exitCode, null, `It ended before ${what}:\n${wrapper.output}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`No ${what} after 30 s:\n${wrapper.output}`);
}

async function stopped(wrapper, signal) {
  wrapper.child.kill(signal);
  const { code } = await wrapper.exited;
  assert.deepEqual(wrapper.group(), [], 'processes are left');
  assert.deepEqual(wrapper.left(), [], 'a temporary folder is left');
  assert.equal(code, { SIGINT: 130, SIGTERM: 143 }[signal]);
}

const java = (wrapper) => wrapper.group().some((c) => /java .*\.jar/.test(c));

test('two Storage runs started at the same moment both pass', { timeout: 60_000 }, async (t) => {
  const runs = [1, 2].map(() => run(t, 'node', '--test', 'storage.rules.test.mjs'));
  for (const wrapper of runs) {
    assert.equal((await wrapper.exited).code, 0, wrapper.output);
    assert.match(wrapper.output, /pass [1-9]/);
    assert.deepEqual([wrapper.group(), wrapper.left()], [[], []]);
  }
});

// The name of a test file decides which emulator starts; the command itself only waits.
for (const [emulator, file] of [['Storage', 'storage.rules.test.mjs'], ['Firestore', 'firestore.rules.test.mjs']]) {
  describe(`a stopped ${emulator} run leaves nothing behind`, { concurrency: true, timeout: 60_000 }, () => {
    const waits = "console.log('up'); setInterval(() => {}, 1000);";
    for (const signal of ['SIGTERM', 'SIGINT']) {
      test(`${signal} while the command runs`, async (t) => {
        const wrapper = run(t, 'node', '-e', waits, file);
        await until('the command runs', wrapper, () => wrapper.output.includes('up'));
        assert.ok(java(wrapper), 'the emulator is not in the group: this test would show nothing');
        await stopped(wrapper, signal);
      });
    }
    test('SIGTERM while the emulator starts', async (t) => {
      const wrapper = run(t, 'node', '-e', waits, file);
      await until('the emulator starts', wrapper, () => java(wrapper));
      await stopped(wrapper, 'SIGTERM');
      assert.doesNotMatch(wrapper.output, /up/);
    });
    test('a command that ignores SIGTERM', async (t) => {
      const wrapper = run(t, 'node', '-e', `process.on('SIGTERM', () => {}); ${waits}`, file);
      await until('the command runs', wrapper, () => wrapper.output.includes('up'));
      await stopped(wrapper, 'SIGTERM');
    });
  });
}
