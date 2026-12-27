// What the operator may write about the agents' questions and unread results
// (`questions`, `reads`, `answers` on a message) in ../firestore.rules.
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, describe, test } from 'node:test';

import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

const port = Number.parseInt(process.env.FIRESTORE_EMULATOR_PORT ?? '8086', 10);
let env;
let email;
const owner = () => env.authenticatedContext('owner', { email, email_verified: true }).firestore();
const others = () => [
  env.unauthenticatedContext().firestore(),
  env.authenticatedContext('u', { email, email_verified: false }).firestore(),
  env.authenticatedContext('s', { email: 'someone@example.com', email_verified: true }).firestore(),
];

const question = (extra = {}) => ({
  threadId: 't1', messageId: 'r1', agent: 'genie', block: '{}', text: 'Which?', opening: 'Done.', askedAt: new Date(), status: 'open', ...extra,
});
const message = (extra = {}) => ({
  threadId: 't1', role: 'operator', kind: 'turn', text: 'Blue', status: 'queued', createdAt: serverTimestamp(), answers: 'r1-0', ...extra,
});
const closing = (extra = {}) => ({ status: 'answered', answer: 'Blue', answeredWith: 'new', closedAt: serverTimestamp(), ...extra });

/** Both writes of an answer, each changed as given; `null` leaves one out. */
function answer(db, { m = {}, q = {}, id = 'r1-0', at = 'new' } = {}) {
  const batch = writeBatch(db);
  if (m) batch.set(doc(db, `messages/${at}`), message(m));
  if (q) batch.update(doc(db, `questions/${id}`), closing(q));
  return batch.commit();
}

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  email = /token\.email == '([^']+)'/.exec(rules)[1];
  env = await initializeTestEnvironment({ projectId: 'demo-va-questions', firestore: { host: '127.0.0.1', port, rules } });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'threads/t1'), { agent: 'genie', title: 'T', closed: false });
    await setDoc(doc(db, 'threads/t2'), { agent: 'genie', title: 'U', closed: false });
    await setDoc(doc(db, 'threads/closed'), { agent: 'genie', title: 'C', closed: true });
    await setDoc(doc(db, 'messages/old'), { ...message(), createdAt: new Date() });
    await setDoc(doc(db, 'questions/r1-0'), question());
    await setDoc(doc(db, 'questions/shut-0'), question({ threadId: 'closed' }));
    for (const status of ['answered', 'dismissed', 'withdrawn', 'replaced']) await setDoc(doc(db, `questions/${status}-0`), question({ status }));
    await setDoc(doc(db, 'reads/t1'), { since: new Date(), ids: ['a'] });
    await setDoc(doc(db, 'joint_waits/t1'), { reports: [] });
  });
});

describe('questions', () => {
  test('the operator reads them, nobody else', async () => {
    await assertSucceeds(getDocs(query(collection(owner(), 'questions'), where('threadId', '==', 't1'))));
    for (const db of others()) await assertFails(getDoc(doc(db, 'questions/r1-0')));
  });

  test('an answer and its message go together, as the app writes them', async () => {
    const db = owner();
    await assertSucceeds(runTransaction(db, async (tx) => {
      await tx.get(doc(db, 'questions/r1-0'));
      tx.set(doc(db, 'messages/new'), message());
      tx.update(doc(db, 'questions/r1-0'), closing());
    }));
    // From here on it is closed: no second answer, and none taken back.
    await assertFails(answer(db, { m: { text: 'Red' }, q: { answer: 'Red', answeredWith: 'two' }, at: 'two' }));
    await assertFails(updateDoc(doc(db, 'questions/r1-0'), { status: 'dismissed', closedAt: serverTimestamp() }));
  });

  test('nobody else answers', async () => {
    for (const db of others()) {
      await assertFails(answer(db));
      await assertFails(updateDoc(doc(db, 'questions/r1-0'), { status: 'dismissed', closedAt: serverTimestamp() }));
    }
  });

  test('neither half alone', async () => {
    await assertFails(answer(owner(), { q: null }));
    await assertFails(answer(owner(), { m: null }));
    await assertFails(answer(owner(), { m: null, q: { answeredWith: 'old' } }));
  });

  test('the two must say the same', async () => {
    const db = owner();
    await assertFails(answer(db, { q: { answer: 'Something else' } }));
    await assertFails(answer(db, { q: { answeredWith: 'elsewhere' } }));
    await assertFails(answer(db, { m: { answers: 'withdrawn-0' } }));
    await assertFails(answer(db, { m: { threadId: 't2' } }));
    await assertFails(answer(db, { m: { answers: 'missing-0' }, q: null }));
    await assertFails(answer(db, { m: { answers: '../x' }, q: null }));
    await assertFails(answer(db, { m: { role: 'agent' } }));
  });

  test('only an open one, in an open conversation', async () => {
    for (const status of ['answered', 'dismissed', 'withdrawn', 'replaced']) {
      await assertFails(answer(owner(), { id: `${status}-0`, m: { answers: `${status}-0` } }));
      await assertFails(updateDoc(doc(owner(), `questions/${status}-0`), { status: 'dismissed', closedAt: serverTimestamp() }));
    }
    await assertFails(answer(owner(), { id: 'shut-0', m: { answers: 'shut-0', threadId: 'closed' } }));
  });

  test('the operator closes one without an answer', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'questions/r1-0'), { status: 'dismissed', closedAt: serverTimestamp() }));
  });

  test('what was asked, and the agent\'s own states, are not the app\'s to write', async () => {
    const db = owner();
    const q = doc(db, 'questions/r1-0');
    await assertFails(updateDoc(q, { status: 'dismissed', closedAt: new Date(0) }));
    await assertFails(updateDoc(q, { status: 'dismissed', closedAt: serverTimestamp(), text: 'Other?' }));
    await assertFails(updateDoc(q, { status: 'dismissed', closedAt: serverTimestamp(), answer: 'yes' }));
    for (const status of ['withdrawn', 'replaced', 'answered', 'open']) await assertFails(updateDoc(q, { status, closedAt: serverTimestamp() }));
    await assertFails(answer(db, { q: { block: '{"type":"other"}' } }));
    await assertFails(setDoc(doc(db, 'questions/mine-0'), question()));
    await assertFails(deleteDoc(q));
  });

  test('a message without a question is as before', async () => {
    const { answers: _, ...plain } = message();
    await assertSucceeds(setDoc(doc(owner(), 'messages/plain'), plain));
  });
});

describe('read marks', () => {
  test('begun now and empty, then only the ids, 200 at most', async () => {
    const db = owner();
    await assertSucceeds(getDoc(doc(db, 'reads/none')));
    await assertFails(setDoc(doc(db, 'reads/t2'), { since: new Date(0), ids: [] }));
    await assertFails(setDoc(doc(db, 'reads/t2'), { since: serverTimestamp(), ids: ['x'] }));
    await assertFails(setDoc(doc(db, 'reads/t2'), { since: serverTimestamp(), ids: [], more: 1 }));
    await assertSucceeds(setDoc(doc(db, 'reads/t2'), { since: serverTimestamp(), ids: [] }));
    await assertSucceeds(updateDoc(doc(db, 'reads/t1'), { ids: ['a', 'b'] }));
    await assertFails(updateDoc(doc(db, 'reads/t1'), { ids: Array.from({ length: 201 }, (_, i) => `m${i}`) }));
    await assertFails(updateDoc(doc(db, 'reads/t1'), { ids: 'b' }));
    await assertFails(updateDoc(doc(db, 'reads/t1'), { since: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db, 'reads/t1')));
  });

  test('nobody else, and the agents\' own waits are closed to all', async () => {
    for (const db of others()) {
      await assertFails(getDoc(doc(db, 'reads/t1')));
      await assertFails(setDoc(doc(db, 'reads/t2'), { since: serverTimestamp(), ids: [] }));
      await assertFails(updateDoc(doc(db, 'reads/t1'), { ids: [] }));
    }
    await assertFails(getDoc(doc(owner(), 'joint_waits/t1')));
  });
});
