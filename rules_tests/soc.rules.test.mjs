// The operator's browser and SOC's blocks (firestore.rules, "SOC"). Written as the web app writes: each block with its history, in one batch.
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore';

let env;
const user = (email, email_verified = true) => env.authenticatedContext('u', { email, email_verified }).firestore();
let db;
const T = Timestamp.fromMillis(1_700_000_000_000);
const CALL = 'callaaaaaaaa';
const base = (o) => ({ type: 'text', parent: 'pageaaaaaaaa', order: 'V', text: 'x', props: {}, path: ['knowledge000', 'pageaaaaaaaa', 'blockaaaaaaa'], page: 'pageaaaaaaaa', project: null, version: 1, links: [], call: 'oldaaaaaaaaa', source: null, createdAt: T, createdBy: 'genie', updatedAt: T, updatedBy: 'genie', archivedAt: null, ...o });
const seeds = {
  knowledge000: base({ type: 'space', parent: null, path: ['knowledge000'], page: null }),
  pageaaaaaaaa: base({ type: 'document', parent: 'knowledge000', path: ['knowledge000', 'pageaaaaaaaa'], page: null }),
  pagebbbbbbbb: base({ type: 'document', parent: 'knowledge000', path: ['knowledge000', 'pagebbbbbbbb'], page: null }),
  blockaaaaaaa: base({}),
  frozenaaaaaa: base({ props: { frozen: true }, path: ['knowledge000', 'pageaaaaaaaa', 'frozenaaaaaa'] }),
};
for (let i = 0; i < 30; i++) seeds[`many${String(i).padStart(8, '0')}`] = base({ path: ['knowledge000', 'pageaaaaaaaa', `many${String(i).padStart(8, '0')}`] });

/** Blocks as they should be, with their history. */
function write(changes, { history = true, before: said, on = db, call = CALL } = {}) {
  const b = writeBatch(on);
  for (const [id, c] of Object.entries(changes)) {
    const old = seeds[id] ?? null;
    const next = { ...(old ?? base({ createdAt: serverTimestamp(), createdBy: 'operator', version: 0 })), call, updatedAt: serverTimestamp(), updatedBy: 'operator', ...c };
    if (!('version' in c)) next.version += 1;
    b.set(doc(on, 'soc_blocks', id), next);
    if (history) b.set(doc(on, 'soc_history', `${call}.${id}`), { call, block: id, page: next.page, before: said === undefined ? old : said, version: next.version, at: serverTimestamp(), by: 'operator', note: '' });
  }
  return b.commit();
}
const made = (id, o = {}) => ({ [id]: { path: ['knowledge000', 'pageaaaaaaaa', id], ...o } });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-soc', firestore: { host: '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_PORT ?? 8086), rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') } });
  db = user((await readFile(new URL('../firestore.rules', import.meta.url), 'utf8')).match(/token\.email == '([^']+)'/)[1]);
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => { const b = writeBatch(c.firestore()); for (const [id, d] of Object.entries(seeds)) b.set(doc(c.firestore(), 'soc_blocks', id), d); await b.commit(); });
});

test('nobody but the operator reads or writes', async () => {
  const other = user('somebody@example.test');
  await assertFails(getDoc(doc(other, 'soc_blocks/blockaaaaaaa')));
  await assertFails(write({ blockaaaaaaa: { text: 'y' } }, { on: other }));
  await assertSucceeds(getDoc(doc(db, 'soc_blocks/blockaaaaaaa')));
  await assertFails(getDoc(doc(db, 'soc_vectors/x')));
});
test('an edit needs the next version and what was there before', async () => {
  await assertSucceeds(write({ blockaaaaaaa: { text: 'y' } }));
  await assertFails(write({ blockaaaaaaa: { text: 'z' } }, { call: 'callbbbbbbbb' })); // Rests on version 1; it is 2 now.
});
test('the kinds of blocks and what they may look like', async () => {
  const props = { video: { url: 'https://a.example/v' }, audio: { url: 'https://a.example/a' }, file: { url: 'https://a.example/f', name: 'f', size: 3 }, bookmark: { url: 'https://a.example' }, equation: {}, columns: {}, column: { width: 0.5 }, toc: { color: 'gray' }, embed: { url: 'https://a.example' }, quote: { callout: true, icon: '!', background: 'yellow' } };
  let n = 0;
  for (const [type, p] of Object.entries(props)) await assertSucceeds(write(made(`kind${String(n++).padStart(8, '0')}`, { type, props: p }), { call: `callk${String(n).padStart(7, '0')}` }));
  await assertFails(write(made('kindxxxxxxxx', { type: 'script' })));
  await assertFails(write(made('kindxxxxxxxx', { props: { color: 'mauve' } })));
  await assertFails(write(made('kindxxxxxxxx', { props: { background: 'url(x)' } })));
  for (const url of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 3]) await assertFails(write(made('kindxxxxxxxx', { type: 'embed', props: { url } })));
});
test('refused: no history, a wrong one, another author, a delete, a frozen block, a space, a secret', async () => {
  await assertFails(write({ blockaaaaaaa: { text: 'y' } }, { history: false }));
  await assertFails(write({ blockaaaaaaa: { text: 'y' } }, { before: { ...seeds.blockaaaaaaa, text: 'never' } }));
  await assertFails(write({ blockaaaaaaa: { text: 'y', updatedBy: 'genie' } }));
  await assertFails(write({ blockaaaaaaa: { text: 'y', version: 5 } }));
  await assertFails(write({ blockaaaaaaa: { source: { ref: 'notion:x' } } }));
  await assertFails(deleteDoc(doc(db, 'soc_blocks/blockaaaaaaa')));
  await assertFails(write({ frozenaaaaaa: { text: 'y' } }));
  await assertFails(write({ knowledge000: { text: 'y' } }));
  await assertFails(write({ blockaaaaaaa: { text: `k sk-ant-${'a'.repeat(20)}` } }));
  await assertFails(write({ blockaaaaaaa: { text: 'id S1234567D.' } }));
  await assertFails(setDoc(doc(db, 'soc_history/x'), { call: 'x' }));
});
test('new blocks stand where their path says; a move takes path and page along; archive and back', async () => {
  await assertSucceeds(write(made('newaaaaaaaaa')));
  await assertFails(write(made('newbbbbbbbbb', { path: ['blueprint000', 'pageaaaaaaaa', 'newbbbbbbbbb'] })));
  await assertFails(write(made('newccccccccc', { project: 'demo' })));
  await assertFails(write(made('newddddddddd', { parent: 'frozenaaaaaa', path: ['knowledge000', 'pageaaaaaaaa', 'frozenaaaaaa', 'newddddddddd'] })));
  await assertFails(write({ blockaaaaaaa: { parent: 'pagebbbbbbbb' } }));
  await assertSucceeds(write({ blockaaaaaaa: { parent: 'pagebbbbbbbb', page: 'pagebbbbbbbb', path: ['knowledge000', 'pagebbbbbbbb', 'blockaaaaaaa'] } }));
  await assertSucceeds(write({ many00000001: { archivedAt: serverTimestamp() } }));
  await assertSucceeds(write({ inneraaaaaaa: { type: 'heading', props: { level: 2 }, path: ['knowledge000', 'pageaaaaaaaa', 'inneraaaaaaa'] }, underaaaaaaa: { parent: 'inneraaaaaaa', path: ['knowledge000', 'pageaaaaaaaa', 'inneraaaaaaa', 'underaaaaaaa'] } }, { call: 'callcccccccc' }));
});
test('how many blocks one batch takes', async () => {
  const some = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`many${String(i).padStart(8, '0')}`, { text: 'y' }]));
  let most = 0;
  for (const n of [5, 10, 15, 20, 25, 30]) {
    if (await write(some(n), { call: `call${'abcdefghijklmnopqrstuvwxyz'[n % 26].repeat(8)}` }).then(() => true, () => false)) most = n; else break;
    await env.withSecurityRulesDisabled(async (c) => { const b = writeBatch(c.firestore()); for (const [id, d] of Object.entries(seeds)) b.set(doc(c.firestore(), 'soc_blocks', id), d); await b.commit(); });
  }
  console.log(`edits in one batch: ${most}`);
  if (most < 10) throw new Error(`only ${most}`);
});
test('THREATCON: the next version, with its history', async () => {
  const set = (level, version, old) => { const b = writeBatch(db); b.set(doc(db, 'soc_settings/threatcon'), { level, reason: 'r', about: [], reviewBy: null, by: 'operator', at: serverTimestamp(), version, call: CALL }); b.set(doc(db, `soc_history/${CALL}.threatcon`), { call: CALL, block: 'threatcon', before: old, version, at: serverTimestamp(), by: 'operator', note: '' }); return b.commit(); };
  await assertFails(set(6, 1, null));
  await assertFails(set(2, 2, null));
  await assertSucceeds(set(2, 1, null));
});
