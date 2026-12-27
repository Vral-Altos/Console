// Security rules of the platform database (../firestore.rules), on the
// Firestore emulator: FIRESTORE_EMULATOR_PORT (default 8086) on 127.0.0.1.
//   npm test
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, describe, test } from 'node:test';

import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, deleteField, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';

const port = Number.parseInt(process.env.FIRESTORE_EMULATOR_PORT ?? '8086', 10);
let env;

const owner = () => env.authenticatedContext('owner', {
  email: 'siddharth.chitikela@gmail.com', email_verified: true,
}).firestore();
// The operator's other Google account is deliberately not admitted.
const otherAccount = () => env.authenticatedContext('other', {
  email: 'obsidian.infinitum@gmail.com', email_verified: true,
}).firestore();
const unverified = () => env.authenticatedContext('u', {
  email: 'siddharth.chitikela@gmail.com', email_verified: false,
}).firestore();
const stranger = () => env.authenticatedContext('s', {
  email: 'someone@example.com', email_verified: true,
}).firestore();
const anonymous = () => env.unauthenticatedContext().firestore();

const thread = (extra = {}) => ({
  agent: 'genie', title: 'Hello', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  closed: false, folder: 'area/genie', ...extra,
});
const message = (extra = {}) => ({
  threadId: 't1', role: 'operator', kind: 'turn', text: 'hi', status: 'queued',
  createdAt: serverTimestamp(), ...extra,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-va-console',
    firestore: { host: '127.0.0.1', port, rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'threads/t1'), { agent: 'genie', title: 'T', closed: false, folder: 'area/genie' });
    await setDoc(doc(db, 'threads/closed'), { agent: 'genie', title: 'C', closed: true });
    await setDoc(doc(db, 'messages/m1'), { threadId: 't1', role: 'agent', text: 'reply' });
    await setDoc(doc(db, 'status/mac'), { host: 'mac' });
    await setDoc(doc(db, 'browsers/mac-b1'), { host: 'mac', title: 'E2E' });
    await setDoc(doc(db, 'browser_frames/mac-b1'), { host: 'mac', frame: '' });
    await setDoc(doc(db, 'agent_mesh/state'), { json: '{}' });
    await setDoc(doc(db, 'agent_commands/genie'), { commands: ['compact'] });
    await setDoc(doc(db, 'autobench/latest'), { nav: 1 });
    await setDoc(doc(db, 'autobench/latest/days/2026-11-04'), { nav: 1 });
    await setDoc(doc(db, 'devstations/d1'), { project: 'p' });
    await setDoc(doc(db, 'secrets/x'), { v: 1 });
    await setDoc(doc(db, 'approvals/a1'), { requestedBy: 'director-x', action: 'spend', status: 'pending' });
    await setDoc(doc(db, 'approvals/done'), { requestedBy: 'director-x', action: 'spend', status: 'approved' });
    await setDoc(doc(db, 'factory_requests/r1'), { action: 'stop', devstationId: 'ds', status: 'done' });
    await setDoc(doc(db, 'messages/q1'), { threadId: 't1', role: 'operator', text: 'q', status: 'queued' });
    await setDoc(doc(db, 'messages/r1'), { threadId: 't1', role: 'operator', text: 'r', status: 'running' });
    await setDoc(doc(db, 'messages/d1'), { threadId: 't1', role: 'operator', text: 'd', status: 'done' });
    await setDoc(doc(db, 'messages/g1'), { threadId: 't1', role: 'agent', from: 'genie', text: 'go', status: 'running' });
    await setDoc(doc(db, 'code_repos/mac'), { repos: ['/r/app'] });
    await setDoc(doc(db, 'messages/r1/steps/s1'), { kind: 'tool', seq: 1, name: 'Bash' });
    await setDoc(doc(db, 'agents/genie'), { defaults: { model: 'claude-opus-5-5', effort: 'medium' } });
    await setDoc(doc(db, 'stats/usage'), { turns: 1 });
    await setDoc(doc(db, 'usage_days/2026-11-04'), { turns: 1 });
    await setDoc(doc(db, 'billing/current'), { costAmount: 1 });
    await setDoc(doc(db, 'topology/current'), { resources: [] });
    await setDoc(doc(db, 'encephalon/plan'), { source: 'plan', entries: [] });
    await setDoc(doc(db, 'billing/breakdown'), { status: 'ok', total: 1 });
    await setDoc(doc(db, 'logs/l1'), { source: 'mac-worker', message: 'x' });
    await setDoc(doc(db, 'metrics/mac-worker~2026110410'), { source: 'mac-worker' });
  });
});

describe('reads', () => {
  const readable = ['threads/t1', 'messages/m1', 'status/mac', 'agent_mesh/state', 'autobench/latest', 'devstations/d1',
    'stats/usage', 'usage_days/2026-11-04', 'billing/current', 'billing/breakdown', 'topology/current', 'encephalon/plan', 'logs/l1', 'metrics/mac-worker~2026110410', 'agent_commands/genie'];

  test('the operator reads the Console data', async () => {
    for (const path of readable) {
      await assertSucceeds(getDoc(doc(owner(), path)));
    }
    await assertSucceeds(getDocs(collection(owner(), 'threads')));
  });

  test('nobody else reads anything', async () => {
    for (const db of [anonymous(), stranger(), unverified(), otherAccount()]) {
      for (const path of readable) await assertFails(getDoc(doc(db, path)));
      await assertFails(getDocs(collection(db, 'messages')));
    }
  });

  test('collections outside the Console stay closed, even to the operator', async () => {
    await assertFails(getDoc(doc(owner(), 'secrets/x')));
    await assertFails(getDoc(doc(owner(), 'autobench/latest/days/2026-11-04')));
  });
});

describe('threads', () => {
  test('the operator starts a thread with its first message in one batch', async () => {
    const db = owner();
    const batch = writeBatch(db);
    batch.set(doc(db, 'threads/new'), thread());
    batch.set(doc(db, 'messages/first'), message({ threadId: 'new' }));
    await assertSucceeds(batch.commit());
  });

  test('malformed threads are refused', async () => {
    await assertFails(setDoc(doc(owner(), 'threads/a'), thread({ agent: '../genie' })));
    await assertFails(setDoc(doc(owner(), 'threads/b'), thread({ title: '' })));
    await assertFails(setDoc(doc(owner(), 'threads/c'), thread({ closed: true })));
    await assertFails(setDoc(doc(owner(), 'threads/d'), thread({ lastMessage: 'forged' })));
    await assertFails(setDoc(doc(owner(), 'threads/e'), thread({ createdAt: new Date(0) })));
  });

  test('the operator renames, pins and archives a thread', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { title: 'Renamed' }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { pinned: true }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { archived: true }));
  });

  test('Full Permissions Granted: the operator switches it on and off; nothing else', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { permissionMode: 'full' }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { permissionMode: deleteField() }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { permissionMode: 'root' }));
    await assertFails(updateDoc(doc(stranger(), 'threads/t1'), { permissionMode: 'full' }));
  });

  test('other thread changes, and deletes, are refused', async () => {
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { title: '' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { closed: true, title: 'x' }));
    await assertFails(updateDoc(doc(owner(), 'threads/closed'), { closed: false }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { agent: 'romeo' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { pinned: 'yes' }));
    await assertFails(updateDoc(doc(stranger(), 'threads/t1'), { title: 'x' }));
    await assertFails(deleteDoc(doc(owner(), 'threads/t1')));
  });

  test('the operator files a thread: folder, purpose, topic', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'threads/p'), thread({ folder: 'project/financier', folderSet: true })));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { folder: 'area/redcon', folderSet: true }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { folder: 'project/vral-altos-2', folderSet: true }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { purpose: 'research' }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { title: 'Topic', titleSet: true }));
  });

  test('the operator files a thread under a plan item, or under none', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'threads/i'), thread({ item: 'tucson:0vurG8Ddm5kHtQIVuSTo', itemSet: true })));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { item: 'tucson:abc', itemSet: true, folder: 'project/vral-altos' }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { item: null, itemSet: true }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { item: 'soc:abc', itemSet: true }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { item: 'tucson:a/b' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { item: 7 }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { itemSet: 'yes' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { filedTurns: 1 }));
    await assertFails(updateDoc(doc(stranger(), 'threads/t1'), { item: 'tucson:abc', itemSet: true }));
  });

  test('the operator picks a conversation\'s model and effort, from the offered ones', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { model: 'claude-sonnet-5-5', effort: 'low' }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { model: 'claude-opus-5-6', effort: 'medium' }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { model: 'claude-sonnet-5-6', effort: 'high' }));
    await assertSucceeds(updateDoc(doc(owner(), 'threads/t1'), { model: deleteField(), effort: deleteField() }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { model: 'gpt-5' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { effort: 'ludicrous' }));
    // Capped at high effort, no Fable (operator, 22/12/26).
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { effort: 'xhigh' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { model: 'claude-fable-5-2' }));
    await assertFails(updateDoc(doc(stranger(), 'threads/t1'), { model: 'claude-opus-5-5' }));
  });

  test('bad filing, and the costs and names only workers write, are refused', async () => {
    await assertFails(setDoc(doc(owner(), 'threads/p'), thread({ folder: '' })));
    await assertFails(setDoc(doc(owner(), 'threads/p'), thread({ folder: 'area/nowhere' })));
    await assertFails(setDoc(doc(owner(), 'threads/p'), thread({ folder: 'project/Bad Id' })));
    await assertFails(setDoc(doc(owner(), 'threads/p'), thread({ project: 'Financier' })));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { folder: deleteField() }));
    await assertFails(setDoc(doc(owner(), 'threads/p'), thread({ costUsd: 0 })));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { folder: 'project/' + 'x'.repeat(81) }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { purpose: 'dance' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { titleSet: 'yes' }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { costUsd: 0 }));
    await assertFails(updateDoc(doc(owner(), 'threads/t1'), { namedAt: new Date() }));
    await assertFails(updateDoc(doc(stranger(), 'threads/t1'), { project: 'EOS' }));
  });

  test('the operator starts a code session in a repository; malformed ones are refused', async () => {
    const code = (extra = {}) => thread({ agent: 'code', kind: 'code', cwd: '/Users/op/Repos/app', folder: 'area/code', ...extra });
    await assertSucceeds(setDoc(doc(owner(), 'threads/c1'), code()));
    await assertFails(setDoc(doc(owner(), 'threads/c2'), code({ kind: 'other' })));
    await assertFails(setDoc(doc(owner(), 'threads/c3'), code({ agent: 'genie' })));
    await assertFails(setDoc(doc(owner(), 'threads/c4'), code({ cwd: 'relative/path' })));
    await assertFails(setDoc(doc(owner(), 'threads/c5'), thread({ cwd: '/Users/op' })));
    await assertFails(setDoc(doc(owner(), 'threads/c6'), code({ cwd: '' })));
    await assertSucceeds(getDoc(doc(owner(), 'code_repos/mac')));
    await assertFails(setDoc(doc(owner(), 'code_repos/mac'), { repos: [] }));
  });

  test('strangers cannot start threads', async () => {
    await assertFails(setDoc(doc(stranger(), 'threads/x'), thread()));
    await assertFails(setDoc(doc(anonymous(), 'threads/x'), thread()));
  });
});

describe('chat projects', () => {
  test('the operator adds, renames and deletes projects', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'chat_projects/eos'), { name: 'EOS', createdAt: serverTimestamp() }));
    await assertSucceeds(getDocs(collection(owner(), 'chat_projects')));
    await assertSucceeds(updateDoc(doc(owner(), 'chat_projects/eos'), { name: 'EOS NewsFrontier' }));
    await assertSucceeds(deleteDoc(doc(owner(), 'chat_projects/eos')));
  });

  test('malformed projects and other people are refused', async () => {
    await assertFails(setDoc(doc(owner(), 'chat_projects/a'), { name: '', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(owner(), 'chat_projects/b'), { name: 'B', createdAt: serverTimestamp(), colour: 1 }));
    await assertFails(setDoc(doc(owner(), 'chat_projects/c'), { name: 'C', createdAt: new Date(0) }));
    await assertSucceeds(setDoc(doc(owner(), 'chat_projects/d'), { name: 'D', createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(owner(), 'chat_projects/d'), { createdAt: new Date(0) }));
    await assertFails(setDoc(doc(stranger(), 'chat_projects/e'), { name: 'E', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(owner(), 'chat_projects/Not An Id'), { name: 'F', createdAt: serverTimestamp() }), 'the id is a folder id');
    await assertFails(getDocs(collection(stranger(), 'chat_projects')));
    await assertFails(deleteDoc(doc(stranger(), 'chat_projects/d')));
  });
});

describe('messages', () => {
  test('the operator queues turns and close requests', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'messages/a'), message()));
    await assertSucceeds(setDoc(doc(owner(), 'messages/b'), message({ kind: 'close' })));
  });

  test('clients cannot forge replies or statuses', async () => {
    await assertFails(setDoc(doc(owner(), 'messages/a'), message({ role: 'agent' })));
    await assertFails(setDoc(doc(owner(), 'messages/b'), message({ status: 'done' })));
    await assertFails(setDoc(doc(owner(), 'messages/c'), message({ kind: 'shell' })));
    await assertFails(setDoc(doc(owner(), 'messages/d'), message({ claimedBy: 'mac' })));
    // The grant is the worker's to mark, from the thread's switch.
    await assertFails(setDoc(doc(owner(), 'messages/g'), message({ grant: 'full' })));
    await assertFails(updateDoc(doc(owner(), 'messages/q1'), { grant: 'full' }));
    await assertFails(setDoc(doc(owner(), 'messages/e'), message({ text: '' })));
    await assertFails(setDoc(doc(owner(), 'messages/f'), message({ text: 'x'.repeat(20001) })));
  });

  test('messages carry attachments and mentions; with files the text may be empty', async () => {
    const file = { path: 'attachments/abcdefghij0123456789/a.png', name: 'a.png', contentType: 'image/png', size: 10 };
    const mention = { kind: 'thread', id: 't2', label: 'Plan' };
    await assertSucceeds(setDoc(doc(owner(), 'messages/a'), message({ attachments: [file], mentions: [mention] })));
    await assertSucceeds(setDoc(doc(owner(), 'messages/b'), message({ text: '', attachments: [file] })));
    await assertFails(setDoc(doc(owner(), 'messages/c'), message({ text: '', mentions: [mention] })));
    await assertFails(setDoc(doc(owner(), 'messages/d'), message({ attachments: Array(11).fill(file) })));
    await assertFails(setDoc(doc(owner(), 'messages/e'), message({ mentions: Array(11).fill(mention) })));
    await assertFails(setDoc(doc(owner(), 'messages/f'), message({ attachments: file })));
    await assertFails(setDoc(doc(owner(), 'messages/g'), message({ attachments: [] })));
    await assertFails(setDoc(doc(stranger(), 'messages/h'), message({ attachments: [file] })));
  });

  test('messages need an open thread', async () => {
    await assertFails(setDoc(doc(owner(), 'messages/a'), message({ threadId: 'missing' })));
    await assertFails(setDoc(doc(owner(), 'messages/b'), message({ threadId: 'closed' })));
  });

  test('the operator cancels a queued message or asks a running one to stop', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'messages/q1'), { status: 'cancelled' }));
    await assertSucceeds(updateDoc(doc(owner(), 'messages/r1'), { cancelRequested: true }));
    // An agent's instruction to a code session it started.
    await assertSucceeds(updateDoc(doc(owner(), 'messages/g1'), { cancelRequested: true }));
  });

  test('the operator edits a queued message until a worker takes it; send now carries priority', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'messages/q1'), { text: 'edited' }));
    await assertFails(updateDoc(doc(owner(), 'messages/q1'), { text: '' }));
    await assertFails(updateDoc(doc(owner(), 'messages/q1'), { text: 'x'.repeat(20001) }));
    await assertFails(updateDoc(doc(owner(), 'messages/r1'), { text: 'x' }));
    await assertFails(updateDoc(doc(owner(), 'messages/d1'), { text: 'x' }));
    await assertFails(updateDoc(doc(owner(), 'messages/g1'), { text: 'x' }));
    await assertFails(updateDoc(doc(stranger(), 'messages/q1'), { text: 'x' }));
    await assertSucceeds(setDoc(doc(owner(), 'messages/p1'), message({ priority: true })));
    await assertFails(setDoc(doc(owner(), 'messages/p2'), message({ priority: false })));
    await assertFails(setDoc(doc(owner(), 'messages/p3'), message({ priority: 'yes' })));
  });

  test('the operator interrupts a running turn with a message, or for one that waits', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'messages/i1'), message({ priority: true, interrupt: true })));
    await assertFails(setDoc(doc(owner(), 'messages/i2'), message({ interrupt: false })));
    await assertFails(setDoc(doc(owner(), 'messages/i3'), message({ joins: 'r1' })));
    await assertSucceeds(updateDoc(doc(owner(), 'messages/r1'), { interruptFor: 'i1' }));
    await assertFails(updateDoc(doc(owner(), 'messages/r1'), { interruptFor: '' }));
    await assertFails(updateDoc(doc(owner(), 'messages/r1'), { interruptFor: 'i1', joinedAt: new Date() }));
    await assertFails(updateDoc(doc(owner(), 'messages/d1'), { interruptFor: 'i1' }));
    await assertFails(updateDoc(doc(stranger(), 'messages/r1'), { interruptFor: 'i1' }));
  });

  test('a turn\'s steps and the agents\' defaults are read-only', async () => {
    await assertSucceeds(getDoc(doc(owner(), 'messages/r1/steps/s1')));
    await assertSucceeds(getDocs(collection(owner(), 'messages/r1/steps')));
    await assertSucceeds(getDoc(doc(owner(), 'agents/genie')));
    await assertSucceeds(getDocs(collection(owner(), 'agents')));
    await assertFails(setDoc(doc(owner(), 'messages/r1/steps/s2'), { kind: 'tool' }));
    await assertFails(setDoc(doc(owner(), 'agents/genie'), { defaults: {} }));
    for (const db of [anonymous(), stranger(), otherAccount()]) {
      await assertFails(getDoc(doc(db, 'messages/r1/steps/s1')));
      await assertFails(getDoc(doc(db, 'agents/genie')));
    }
  });

  test('messages are otherwise never changed or deleted by clients', async () => {
    await assertFails(updateDoc(doc(owner(), 'messages/m1'), { text: 'x' }));
    await assertFails(updateDoc(doc(owner(), 'messages/q1'), { status: 'done' }));
    await assertFails(updateDoc(doc(owner(), 'messages/q1'), { status: 'cancelled', text: 'x' }));
    await assertFails(updateDoc(doc(owner(), 'messages/r1'), { status: 'cancelled' }));
    await assertFails(updateDoc(doc(owner(), 'messages/d1'), { cancelRequested: true }));
    await assertFails(updateDoc(doc(owner(), 'messages/d1'), { status: 'cancelled' }));
    await assertFails(updateDoc(doc(owner(), 'messages/m1'), { cancelRequested: true }));
    await assertFails(updateDoc(doc(stranger(), 'messages/q1'), { status: 'cancelled' }));
    await assertFails(deleteDoc(doc(owner(), 'messages/m1')));
  });

  test('system documents are read-only', async () => {
    await assertFails(setDoc(doc(owner(), 'status/mac'), { host: 'evil' }));
    await assertFails(setDoc(doc(owner(), 'agent_mesh/state'), { json: '{}' }));
    await assertFails(setDoc(doc(owner(), 'autobench/latest'), { nav: 0 }));
    await assertFails(setDoc(doc(owner(), 'devstations/d2'), { project: 'p' }));
    await assertFails(setDoc(doc(owner(), 'stats/usage'), { turns: 0 }));
    await assertFails(setDoc(doc(owner(), 'usage_days/2026-11-05'), { turns: 0 }));
    await assertFails(setDoc(doc(owner(), 'billing/current'), { costAmount: 0 }));
    await assertFails(setDoc(doc(owner(), 'topology/current'), { resources: [] }));
    await assertFails(setDoc(doc(owner(), 'billing/breakdown'), { status: 'ok' }));
  });
});

describe('factory', () => {
  const create = (extra = {}) => ({
    action: 'create', devstationId: 'atlas', project: 'Atlas', machineType: 'e2-standard-2',
    repoUrl: '', status: 'queued', createdAt: serverTimestamp(), ...extra,
  });

  test('the operator queues create, start, stop and destroy', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'factory_requests/a'), create()));
    await assertSucceeds(setDoc(doc(owner(), 'factory_requests/disk'), create({ diskGb: 60 })));
    for (const action of ['start', 'stop', 'destroy']) {
      await assertSucceeds(setDoc(doc(owner(), `factory_requests/${action}`),
        { action, devstationId: 'atlas', status: 'queued', createdAt: serverTimestamp() }));
    }
    await assertSucceeds(getDoc(doc(owner(), 'factory_requests/r1')));
  });

  test('malformed or forged requests are refused', async () => {
    const bad = [
      create({ action: 'reboot' }), create({ devstationId: 'Bad_Id' }), create({ status: 'done' }),
      create({ machineType: 'n2-highmem-96' }), create({ project: "x'; rm -rf /" }),
      create({ buildId: 'forged' }), create({ createdAt: new Date(0) }),
      create({ diskGb: 20 }), create({ diskGb: 500 }), create({ diskGb: '60' }), create({ diskGb: 60.5 }),
    ];
    for (const [i, b] of bad.entries()) await assertFails(setDoc(doc(owner(), `factory_requests/b${i}`), b));
    await assertFails(updateDoc(doc(owner(), 'factory_requests/r1'), { status: 'queued' }));
  });

  test('nobody else touches the Factory', async () => {
    for (const db of [anonymous(), stranger(), otherAccount()]) {
      await assertFails(setDoc(doc(db, 'factory_requests/x'), create()));
      await assertFails(getDoc(doc(db, 'factory_requests/r1')));
    }
  });
});

describe('approvals', () => {
  test('the operator approves or rejects a pending request', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'approvals/a1'), { status: 'approved', decidedAt: serverTimestamp() }));
  });

  test('decided requests, other fields and other people are refused', async () => {
    await assertFails(updateDoc(doc(owner(), 'approvals/done'), { status: 'rejected', decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(owner(), 'approvals/a1'), { action: 'other', status: 'approved', decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(owner(), 'approvals/a1'), { status: 'maybe', decidedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(owner(), 'approvals/new'), { requestedBy: 'me', status: 'approved' }));
    await assertFails(updateDoc(doc(stranger(), 'approvals/a1'), { status: 'approved', decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(otherAccount(), 'approvals/a1'), { status: 'approved', decidedAt: serverTimestamp() }));
  });
});

describe('telemetry', () => {
  const entry = (extra = {}) => ({
    at: serverTimestamp(), source: 'console', component: 'audit', severity: 'info',
    message: 'Sent a message', fields: { threadId: 't1' },
    expireAt: new Date(Date.now() + 14 * 864e5), ...extra,
  });

  test('the Console adds its audit trail and client errors', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'logs/a'), entry()));
    await assertSucceeds(setDoc(doc(owner(), 'logs/b'), entry({ component: 'client', severity: 'error' })));
    await assertSucceeds(setDoc(doc(owner(), 'logs/c'), entry({ source: 'genie' })), 'Genie writes its own trail');
    await assertSucceeds(setDoc(doc(owner(), 'logs/d'), entry({ source: 'tucson' })));
    await assertSucceeds(setDoc(doc(owner(), 'logs/e'), entry({ source: 'chuddy' })), 'Chuddy writes its own trail');
    await assertSucceeds(setDoc(doc(owner(), 'logs/f'), entry({ source: 'erudite' })), 'Erudite writes its own trail');
  });

  test('it cannot pose as a service or keep entries for long', async () => {
    await assertFails(setDoc(doc(owner(), 'logs/a'), entry({ source: 'mac-worker' })));
    await assertFails(setDoc(doc(owner(), 'logs/b'), entry({ component: 'lifecycle' })));
    await assertFails(setDoc(doc(owner(), 'logs/c'), entry({ expireAt: new Date(Date.now() + 90 * 864e5) })));
    await assertFails(setDoc(doc(owner(), 'logs/d'), entry({ at: new Date(0) })));
    await assertFails(setDoc(doc(owner(), 'logs/e'), entry({ host: 'x' })));
    await assertFails(setDoc(doc(owner(), 'logs/f'), entry({ message: '' })));
    await assertFails(setDoc(doc(stranger(), 'logs/g'), entry()));
  });

  test('entries and metrics are never changed by clients', async () => {
    await assertFails(updateDoc(doc(owner(), 'logs/l1'), { message: 'y' }));
    await assertFails(deleteDoc(doc(owner(), 'logs/l1')));
    await assertFails(setDoc(doc(owner(), 'metrics/x'), { source: 'console' }));
  });
});

describe('TUCSON plan', () => {
  const node = (extra = {}) => ({
    model: 6, kind: 'session', title: 'Write the brief', notes: '', status: 'planned', priority: 2,
    startAt: new Date('2026-11-18T02:00:00Z'), endAt: new Date('2026-11-18T03:00:00Z'), dueAt: null,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
  });
  const link = (extra = {}) => ({
    from: 'a', to: 'b', kind: 'branch', condition: 'visa approved', outcome: 'pending',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
  });
  const canvas = (extra = {}) => ({
    name: 'Plan', kind: 'timescale', order: 1, viewX: -120.5, viewY: 0, viewScale: 1, pxPerHour: 60,
    showAllTimed: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
  });

  const bare = { startAt: null, endAt: null };

  test('an app from before the levels of 2.0 writes nothing: no new node, none over a moved one, no old kind', async () => {
    const db = owner();
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'tucson_plan_nodes/old'), node({ model: 5, kind: 'feature' })));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/moved'), node({ kind: 'deliverable', form: 'feature' })));
    for (const model of [undefined, 3, 5]) {
      const n = node({ kind: 'session', ...(model === undefined ? {} : { model }) });
      if (model === undefined) delete n.model;
      await assertFails(setDoc(doc(db, 'tucson_plan_nodes/new'), n));
      await assertFails(setDoc(doc(db, 'tucson_plan_nodes/moved'), n));
      await assertFails(setDoc(doc(db, 'tucson_plan_nodes/old'), n));
    }
    await assertFails(updateDoc(doc(db, 'tucson_plan_nodes/old'), { status: 'done' }));
    for (const kind of ['feature', 'subtask']) await assertFails(setDoc(doc(db, 'tucson_plan_nodes/k'), node({ kind })));
  });

  test('only milestones, deliverables, sessions and events have a time or an event', async () => {
    const db = owner(), event = { source: 'calendar', calendarId: 'primary', eventId: 'e' };
    for (const kind of ['milestone', 'deliverable', 'session', 'event']) {
      await assertSucceeds(setDoc(doc(db, `tucson_plan_nodes/${kind}`), node({ kind, ...event })));
    }
    for (const kind of ['goal', 'subgoal', 'strategy', 'project', 'stratagem', 'task', 'decision', 'note']) {
      const ref = doc(db, `tucson_plan_nodes/${kind}`);
      await assertSucceeds(setDoc(ref, node({ kind, ...bare, dueAt: new Date('2026-12-30') })));
      await assertFails(setDoc(ref, node({ kind })));
      await assertFails(updateDoc(ref, { startAt: new Date('2026-12-30') }));
      await assertFails(updateDoc(ref, event));
    }
  });

  test('Ironforge Sessions, outcomes, forms, references and threads', async () => {
    const db = owner(), n = (id, d) => setDoc(doc(db, `tucson_plan_nodes/${id}`), node(d));
    await assertSucceeds(n('i', { executor: 'ironforge' }));
    await assertSucceeds(n('i2', { executor: 'ironforge', ...bare }));
    await assertFails(n('i3', { executor: 'ironforge', source: 'calendar', calendarId: 'p', eventId: 'e' }));
    await assertFails(n('i4', { executor: 'ironforge', kind: 'task', ...bare }));
    await assertFails(n('i5', { executor: 'someone' }));
    const outcome = { result: 'partly', text: 'Half', refs: ['soc:abc'], by: 'operator', at: serverTimestamp(), asked: false };
    await assertSucceeds(n('o', { outcome }));
    await assertFails(n('o', { outcome: { ...outcome, result: 'great' } }));
    await assertFails(n('o', { outcome: { ...outcome, by: 'someone' } }));
    await assertFails(n('o', { outcome: { ...outcome, text: 'x'.repeat(4001) } }));
    await assertFails(n('o2', { outcome, kind: 'task', ...bare }));
    await assertSucceeds(n('d', { kind: 'deliverable', form: 'deadline', soc: 'soc:abcdefghijkl', software: true }));
    await assertFails(n('d', { kind: 'deliverable', form: 'epic' }));
    await assertFails(n('d2', { form: 'feature' }));
    await assertFails(n('d3', { soc: 'https://x' }));
    await assertFails(n('d4', { software: 'yes' }));
    const threads = { threads: [{ name: 'Home', members: ['area:home', 'project:p'] }] };
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_settings/threads'), threads));
    await assertFails(setDoc(doc(db, 'tucson_plan_settings/other'), threads));
    await assertFails(setDoc(doc(db, 'tucson_plan_settings/threads'), { ...threads, owner: 'x' }));
    await assertFails(setDoc(doc(stranger(), 'tucson_plan_settings/threads'), threads));
    await assertFails(getDoc(doc(stranger(), 'tucson_plan_settings/threads')));
    const rollout = { name: 'Rain', conditions: [], status: 'possible', order: 1 };
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_rollouts/c'), { ...rollout, contingency: 'soc:abcdefghijkl' }));
    await assertFails(setDoc(doc(db, 'tucson_plan_rollouts/c'), { ...rollout, contingency: 'x' }));
  });

  test('the owner writes, reads and deletes nodes, links, canvases and placements', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/a'), node()));
    await assertSucceeds(updateDoc(doc(db, 'tucson_plan_nodes/a'), { status: 'done', startAt: null }));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_links/l'), link()));
    await assertSucceeds(updateDoc(doc(db, 'tucson_plan_links/l'), { outcome: 'taken' }));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_canvases/c'), canvas()));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_placements/c__a'), { canvasId: 'c', nodeId: 'a', x: 10, y: 1.5 }));
    // A card resized on a canvas.
    await assertSucceeds(updateDoc(doc(db, 'tucson_plan_placements/c__a'), { w: 400, h: 120 }));
    // Undo restores earlier states, old createdAt included.
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/b'), node({ createdAt: new Date('2026-01-01') })));
    // A mirrored event's calendar colour; a vertical timescale.
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/g'), node({ source: 'calendar', calendarId: 'primary', eventId: 'e', color: '#16a765' })));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_canvases/v'), canvas({ kind: 'timescale', vertical: true })));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_canvases/h'), canvas({ kind: 'timescale', hiddenCalendars: ['work', 'me@x'] })));
    // USO and Sessions.
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/s'), node({ kind: 'session', area: 'admin', sequence: 2, recurrence: 'daily', pin: 1,
      estMinutes: 90, objectives: 'ship', context: { block: 'peak', energyTier: 1, minBlockMinutes: 60, resources: ['repo'] }, scheduledEventId: 'gcal_x' })));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/r'), node({ kind: 'event', startAt: new Date('2026-12-20T06:00:00Z'),
      reminders: [{ anchor: 'start', minutes: 15 }, { at: new Date('2026-12-19T01:00:00Z'), message: 'pack' }],
      googleReminders: [10], googleDefault: true, seriesId: 'abc', remindAt: new Date('2026-12-19T01:00:00Z') })));
    await assertSucceeds(updateDoc(doc(db, 'tucson_plan_nodes/r'), { reminders: [], remindAt: null }));
    // A tab open since before an update can't write an older node over a newer one.
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/m'), node({ model: 7 })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/m'), node()));
    // Off the schedule, onto the Processing list.
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_processing/a'), { reason: 'unscheduled', detail: '', by: 'operator',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(), snoozedUntil: null, doneAt: null }));
    await assertSucceeds(updateDoc(doc(db, 'tucson_plan_processing/a'), { doneAt: serverTimestamp(), answer: 'event' }));
    await assertSucceeds(getDocs(collection(db, 'tucson_plan_nodes')));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_answers/event:gym'), { key: 'event:gym', answer: 'It really is an event', by: 'operator', at: serverTimestamp() }));
    const rollout = { name: 'Rain', conditions: ['it rains'], status: 'possible', order: 1, set: 'w', omits: ['a'], notes: '', by: 'operator', createdAt: serverTimestamp(), updatedAt: null };
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_rollouts/r'), rollout));
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ rollouts: ['r'] })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ rollouts: 'r' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_rollouts/r'), { ...rollout, status: 'maybe' }));
    await assertFails(setDoc(doc(db, 'tucson_plan_rollouts/r'), { ...rollout, owner: 'x' }));
    const context = { name: 'after coffee', color: '#C98B4B', priority: 0, tierDelta: -1, enabled: true, notes: '', by: 'operator', reason: '', createdAt: serverTimestamp(), updatedAt: null,
      rules: [{ type: 'event', match: 'coffee', fromMinutes: 20, toMinutes: 180 }] };
    const settings = { utcOffsetMinutes: 480, shiftTitlePrefix: 'Shift', offDay1Start: 660, bufferMinutes: 10, areaCalendars: { project: 'c' }, defaultCalendar: 'primary' };
    await assertSucceeds(setDoc(doc(db, 'tucson_contexts/c'), context));
    await assertSucceeds(setDoc(doc(db, 'tucson_contexts/settings'), settings));
    await assertFails(setDoc(doc(db, 'tucson_contexts/c'), { ...context, color: 'red' }));
    await assertFails(setDoc(doc(db, 'tucson_contexts/c'), { ...context, tier: 9 }));
    await assertFails(setDoc(doc(db, 'tucson_contexts/c'), settings));
    await assertFails(deleteDoc(doc(db, 'tucson_contexts/settings')));
    await assertFails(getDoc(doc(stranger(), 'tucson_contexts/c')));
    await assertSucceeds(deleteDoc(doc(db, 'tucson_contexts/c')));
    for (const p of ['tucson_plan_rollouts/r', 'tucson_plan_answers/event:gym', 'tucson_plan_processing/a', 'tucson_plan_nodes/a', 'tucson_plan_links/l', 'tucson_plan_canvases/c', 'tucson_plan_placements/c__a']) {
      await assertSucceeds(deleteDoc(doc(db, p)));
    }
  });

  test('TUCSON proposals: he answers a pending one once; the server does the rest', async () => {
    const db = owner();
    const proposal = { status: 'pending', onCanvas: true, summary: 's', reason: 'r', changes: [{ action: 'delete' }, { action: 'create' }], diff: ['a', 'b'], createdAt: new Date() };
    const put = (id, d) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), `tucson_proposals/${id}`), { ...proposal, ...d }));
    await put('p', {});
    await put('auto', { status: 'committed', auto: true });
    await put('internal', { onCanvas: false });
    const p = doc(db, 'tucson_proposals/p');
    await assertSucceeds(getDoc(p));
    await assertFails(getDoc(doc(stranger(), 'tucson_proposals/p')));
    await assertFails(setDoc(doc(db, 'tucson_proposals/new'), proposal));
    await assertFails(updateDoc(p, { status: 'committed', decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(p, { status: 'accepted', changes: [], decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'tucson_proposals/internal'), { status: 'accepted', decidedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(p, { skip: [0], decidedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(p, { status: 'rejected', decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(p, { status: 'accepted', decidedAt: serverTimestamp() }));
    const auto = doc(db, 'tucson_proposals/auto');
    await assertFails(updateDoc(auto, { status: 'pending', decidedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(auto, { seenAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(auto, { revertAsked: true, decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(p, { revertAsked: true, decidedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, 'tucson_proposal_events/e'), { proposalId: 'p', kind: 'answer', at: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'tucson_proposal_events/f'), { proposalId: 'p', kind: 'commit', at: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, 'tucson_presence/app'), { at: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'tucson_presence/app'), { at: new Date(0) }));
    await assertFails(setDoc(doc(stranger(), 'tucson_presence/app'), { at: serverTimestamp() }));
  });

  test('malformed documents are refused', async () => {
    const db = owner();
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ kind: 'epic' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ priority: 4 })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ startAt: 'tomorrow' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ owner: 'x' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ title: 'x'.repeat(501) })));
    await assertFails(setDoc(doc(db, 'tucson_plan_links/l'), link({ to: 'a' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_links/l'), link({ outcome: 'maybe' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_canvases/c'), canvas({ kind: 'kanban' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_canvases/c'), canvas({ name: '' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_canvases/c'), canvas({ viewScale: 0 })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ color: 'green' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_processing/a'), { reason: 'unscheduled', by: 'someone' }));
    await assertFails(setDoc(doc(db, 'tucson_plan_processing/a'), { reason: 'unscheduled', owner: 'x' }));
    await assertFails(setDoc(doc(db, 'tucson_plan_answers/a'), { key: 'a', answer: 'yes', owner: 'x' }));
    await assertFails(setDoc(doc(db, 'tucson_plan_canvases/c'), canvas({ vertical: 'yes' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_canvases/c'), canvas({ hiddenCalendars: 'work' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ estMinutes: 0 })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ context: { mood: 'happy' } })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ sequence: 'first' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ reminders: '15m' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ reminders: Array.from({ length: 21 }, () => ({ minutes: 5 })) })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ remindAt: 'soon' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/a'), node({ googleDefault: 'yes' })));
    await assertFails(setDoc(doc(db, 'tucson_plan_placements/c__b'), { canvasId: 'c', nodeId: 'a', x: 0, y: 0 }));
    await assertFails(setDoc(doc(db, 'tucson_plan_placements/c__a'), { canvasId: 'c', nodeId: 'a', x: '0', y: 0 }));
    await assertFails(setDoc(doc(db, 'tucson_plan_placements/c__a'), { canvasId: 'c', nodeId: 'a', x: 0, y: 0, w: 10 }));
    await assertFails(setDoc(doc(db, 'tucson_plan_placements/c__a'), { canvasId: 'c', nodeId: 'a', x: 0, y: 0, h: '120' }));
    await assertFails(setDoc(doc(db, 'tucson_plan_placements/c__a'), { canvasId: 'c', nodeId: 'a', x: 0, y: 0, z: 1 }));
  });

  test('nobody else reads or writes the plan', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'tucson_plan_nodes/a'), { kind: 'task', title: 'x' }));
    for (const db of [otherAccount(), unverified(), stranger(), anonymous()]) {
      await assertFails(getDoc(doc(db, 'tucson_plan_nodes/a')));
      await assertFails(setDoc(doc(db, 'tucson_plan_nodes/b'), node()));
      await assertFails(getDoc(doc(db, 'tucson_plan_rollouts/r')));
      await assertFails(deleteDoc(doc(db, 'tucson_plan_nodes/a')));
      await assertFails(setDoc(doc(db, 'tucson_plan_placements/c__a'), { canvasId: 'c', nodeId: 'a', x: 0, y: 0 }));
    }
  });

  test('calendar events mirrored into the plan, and TUCSON\'s change log', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'tucson_plan_nodes/gcal_1'), node({
      kind: 'event', source: 'calendar', calendarId: 'primary', eventId: 'ev1', link: 'https://calendar.google.com/x',
    })));
    await assertFails(setDoc(doc(db, 'tucson_plan_nodes/gcal_2'), node({ source: 'notion' })));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'tucson_plan_changes/c1'), { summary: 'Added task', writes: [] });
      await setDoc(doc(ctx.firestore(), 'tucson_plan_sync/calendar'), { events: 3 });
    });
    await assertSucceeds(getDoc(doc(db, 'tucson_plan_changes/c1')));
    await assertSucceeds(getDoc(doc(db, 'tucson_plan_sync/calendar')));
    await assertSucceeds(updateDoc(doc(db, 'tucson_plan_changes/c1'), { revertedAt: new Date() }));
    await assertFails(updateDoc(doc(db, 'tucson_plan_changes/c1'), { summary: 'rewritten' }));
    await assertFails(setDoc(doc(db, 'tucson_plan_changes/c2'), { summary: 'forged' }));
    await assertFails(deleteDoc(doc(db, 'tucson_plan_changes/c1')));
    await assertFails(setDoc(doc(db, 'tucson_plan_sync/calendar'), { events: 0 }));
    await assertFails(getDoc(doc(stranger(), 'tucson_plan_changes/c1')));
  });
});

describe('agent updates', () => {
  test('the operator reads them and marks one dealt with; nothing else', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'agent_updates/u1'), { from: 'tucson', text: 'x', doneAt: null }));
    const ref = doc(owner(), 'agent_updates/u1');
    await assertSucceeds(getDoc(ref));
    await assertFails(updateDoc(ref, { text: 'y' }));
    await assertFails(updateDoc(ref, { doneAt: null, text: 'y' }));
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(doc(owner(), 'agent_updates/u2'), { from: 'operator' }));
    await assertFails(getDoc(doc(stranger(), 'agent_updates/u1')));
    await assertSucceeds(updateDoc(ref, { doneAt: serverTimestamp() }));
  });
});

describe('encephalon', () => {
  test('the operator reads the index; nobody writes it from a client', async () => {
    await assertSucceeds(getDoc(doc(owner(), 'encephalon/plan')));
    await assertFails(setDoc(doc(owner(), 'encephalon/plan'), { source: 'plan', entries: [] }));
    await assertFails(getDoc(doc(stranger(), 'encephalon/plan')));
  });
});

describe('browser live view', () => {
  const soon = (s) => new Date(Date.now() + s * 1000);
  test('the operator reads the list and the frames', async () => {
    await assertSucceeds(getDoc(doc(owner(), 'browsers/mac-b1')));
    await assertSucceeds(getDoc(doc(owner(), 'browser_frames/mac-b1')));
    await assertFails(getDoc(doc(stranger(), 'browsers/mac-b1')));
    await assertFails(getDoc(doc(otherAccount(), 'browser_frames/mac-b1')));
  });
  test('the operator only keeps watchUntil, a little ahead', async () => {
    await assertSucceeds(updateDoc(doc(owner(), 'browsers/mac-b1'), { watchUntil: soon(30) }));
    await assertFails(updateDoc(doc(owner(), 'browsers/mac-b1'), { watchUntil: soon(3600) }));
    await assertFails(updateDoc(doc(owner(), 'browsers/mac-b1'), { watchUntil: 'later' }));
    await assertFails(updateDoc(doc(owner(), 'browsers/mac-b1'), { watchUntil: soon(30), title: 'x' }));
    await assertFails(updateDoc(doc(stranger(), 'browsers/mac-b1'), { watchUntil: soon(30) }));
    await assertFails(setDoc(doc(owner(), 'browsers/new'), { watchUntil: soon(30) }));
    await assertFails(setDoc(doc(owner(), 'browser_frames/mac-b1'), { frame: 'x' }));
    await assertFails(deleteDoc(doc(owner(), 'browsers/mac-b1')));
  });
});

describe('port forwards', () => {
  const ask = (extra = {}) => ({ host: 'mac', port: 5057, want: true, requestedAt: serverTimestamp(), ...extra });
  test('the operator asks for a host\'s port, and turns it off', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'forwards/mac-5057'), ask()));
    await assertSucceeds(setDoc(doc(owner(), 'forwards/devstation-atlas-3000'), ask({ host: 'devstation-atlas', port: 3000 })));
    await assertSucceeds(updateDoc(doc(owner(), 'forwards/mac-5057'), { want: false, requestedAt: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(owner(), 'forwards/mac-5057')));
  });
  test('only well-formed requests, and never the worker\'s fields', async () => {
    await assertFails(setDoc(doc(owner(), 'forwards/mac-5058'), ask()));              // id is not host-port
    await assertFails(setDoc(doc(owner(), 'forwards/evil-5057'), ask({ host: 'evil' })));
    await assertFails(setDoc(doc(owner(), 'forwards/mac-0'), ask({ port: 0 })));
    await assertFails(setDoc(doc(owner(), 'forwards/mac-5057'), ask({ port: '5057' })));
    await assertFails(setDoc(doc(owner(), 'forwards/mac-5057'), ask({ state: 'on' })));
    await assertFails(setDoc(doc(stranger(), 'forwards/mac-5057'), ask()));
    await assertSucceeds(setDoc(doc(owner(), 'forwards/mac-5057'), ask()));
    await assertFails(updateDoc(doc(owner(), 'forwards/mac-5057'), { url: 'https://evil/' }));
    await assertFails(updateDoc(doc(owner(), 'forwards/mac-5057'), { want: false, requestedAt: serverTimestamp(), port: 1 }));
    await assertFails(getDoc(doc(stranger(), 'forwards/mac-5057')));
  });
});

describe('web push', () => {
  const token = (extra = {}) => ({
    token: 'fcm-token', app: 'genie', ua: 'iPhone', createdAt: serverTimestamp(), lastSeenAt: serverTimestamp(), ...extra,
  });

  test('the operator keeps their own device tokens', async () => {
    const db = owner();
    const ref = doc(db, 'users/owner/pushTokens/h1');
    await assertSucceeds(setDoc(ref, token()));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(setDoc(ref, { lastSeenAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(deleteDoc(ref));
  });

  test('tokens: other uids, other people, bad fields are refused', async () => {
    await assertFails(setDoc(doc(owner(), 'users/other/pushTokens/h1'), token()));
    await assertFails(setDoc(doc(otherAccount(), 'users/other/pushTokens/h1'), token()));
    await assertFails(setDoc(doc(stranger(), 'users/s/pushTokens/h1'), token()));
    await assertFails(setDoc(doc(unverified(), 'users/u/pushTokens/h1'), token()));
    await assertFails(setDoc(doc(owner(), 'users/owner/pushTokens/h1'), token({ app: 'console' })));
    await assertFails(setDoc(doc(owner(), 'users/owner/pushTokens/h1'), token({ extra: 1 })));
    await assertFails(setDoc(doc(owner(), 'users/owner/pushTokens/h1'), token({ token: '' })));
    await assertFails(getDocs(collection(stranger(), 'users/owner/pushTokens')));
  });

  test('preferences per app, booleans and TUCSON reminder defaults', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'users/owner/notifyPrefs/genie'), {
      enabled: true, turns: false, questions: true, failures: true, codeSessions: true, updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(db, 'users/owner/notifyPrefs/tucson'), {
      enabled: true, events: true, deadlines: true, standingOrder: false, updatedAt: serverTimestamp(),
      calendarReminders: { primary: [{ anchor: 'start', minutes: 15 }] }, googleDefaultReminders: ['primary'],
      sessionReminders: [], deadlineReminders: [{ anchor: 'due', days: 1, clock: 540 }],
      reminderPresets: [{ name: 'Meeting', reminders: [{ anchor: 'start', minutes: 1440 }] }],
    }));
    await assertFails(setDoc(doc(db, 'users/owner/notifyPrefs/tucson'), { eventLeadMin: 10, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'users/owner/notifyPrefs/tucson'), { sessionReminders: 'none', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'users/owner/notifyPrefs/tucson'), {
      deadlineReminders: Array.from({ length: 21 }, () => ({ anchor: 'due', minutes: 0 })), updatedAt: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(db, 'users/owner/notifyPrefs/console'), { enabled: true, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'users/owner/notifyPrefs/genie'), { turns: 'yes', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(stranger(), 'users/s/notifyPrefs/genie'), { enabled: true, updatedAt: serverTimestamp() }));
  });

  test('presence: thread and server time only', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'users/owner/presence/genie'), { activeThreadId: 't1', lastActiveAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, 'users/owner/presence/tucson'), { activeThreadId: null, lastActiveAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'users/owner/presence/genie'), { activeThreadId: 't1', lastActiveAt: new Date(0) }));
    await assertFails(setDoc(doc(db, 'users/owner/presence/genie'), { activeThreadId: 't1', lastActiveAt: serverTimestamp(), x: 1 }));
    await assertFails(setDoc(doc(otherAccount(), 'users/owner/presence/genie'), { lastActiveAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(otherAccount(), 'users/owner/presence/genie')));
    await assertSucceeds(deleteDoc(doc(db, 'users/owner/presence/genie')));
  });

  test('test requests: queued once, never edited', async () => {
    const db = owner();
    const ref = doc(db, 'users/owner/pushTests/x');
    await assertSucceeds(setDoc(ref, { app: 'tucson', status: 'queued', createdAt: serverTimestamp() }));
    await assertSucceeds(getDoc(ref));
    await assertFails(updateDoc(ref, { status: 'sent' }));
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(doc(db, 'users/owner/pushTests/y'), { app: 'genie', status: 'sent', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(stranger(), 'users/s/pushTests/y'), { app: 'genie', status: 'queued', createdAt: serverTimestamp() }));
  });
});

describe('Chuddy', () => {
  const ownerEmail = 'siddharth.chitikela@gmail.com';
  test('the owner keeps their root document and data under their own uid', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'chuddy/owner'), { email: ownerEmail, goals: { training: { kcal: 2600 } } }));
    await assertSucceeds(getDoc(doc(db, 'chuddy/owner')));
    await assertSucceeds(setDoc(doc(db, 'chuddy/owner/days/2026-12-11'), { food: [], caffeine: [{ id: 'c', at: 1, mg: 95 }] }));
    await assertSucceeds(setDoc(doc(db, 'chuddy/owner/inventory/i1'), { name: 'Rice', qty: 1000, unit: 'g' }));
    await assertSucceeds(getDocs(collection(db, 'chuddy/owner/inventory')));
    await assertSucceeds(deleteDoc(doc(db, 'chuddy/owner/inventory/i1')));
  });

  test('nobody else reads or writes it; no stray collections or fields', async () => {
    const db = owner();
    await assertFails(setDoc(doc(db, 'chuddy/owner'), { email: 'someone@example.com' }));
    await assertFails(setDoc(doc(db, 'chuddy/owner'), { email: ownerEmail, extra: 1 }));
    await assertFails(setDoc(doc(db, 'chuddy/someone-else'), { email: ownerEmail }));
    await assertFails(setDoc(doc(db, 'chuddy/owner/notes/x'), { a: 1 }));
    for (const other of [otherAccount(), unverified(), stranger(), anonymous()]) {
      await assertFails(getDoc(doc(other, 'chuddy/owner')));
      await assertFails(getDoc(doc(other, 'chuddy/owner/days/2026-12-11')));
      await assertFails(setDoc(doc(other, 'chuddy/owner/foods/f'), { name: 'x' }));
    }
  });
});

describe('Erudite', () => {
  const ownerEmail = 'siddharth.chitikela@gmail.com';
  test('the owner keeps their root document and library under their own uid', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'erudite/owner'), { email: ownerEmail }));
    await assertSucceeds(setDoc(doc(db, 'erudite/owner'), { email: ownerEmail, theme: 'dark' }));
    await assertSucceeds(getDoc(doc(db, 'erudite/owner')));
    const ref = { url: 'https://a.dev', title: 'A', kind: 'article', sourceType: 'web' };
    for (const c of ['reading', 'bookmarks', 'collections', 'saved', 'books', 'sources', 'feed']) {
      await assertSucceeds(setDoc(doc(db, `erudite/owner/${c}/x`), { ref, createdAt: 1 }), c);
      await assertSucceeds(getDocs(collection(db, `erudite/owner/${c}`)), c);
    }
    await assertSucceeds(deleteDoc(doc(db, 'erudite/owner/bookmarks/x')));
  });

  test('nobody else reads or writes it; no stray collections, fields or themes', async () => {
    const db = owner();
    await assertFails(setDoc(doc(db, 'erudite/owner'), { email: 'someone@example.com' }));
    await assertFails(setDoc(doc(db, 'erudite/owner'), { email: ownerEmail, extra: 1 }));
    await assertFails(setDoc(doc(db, 'erudite/owner'), { email: ownerEmail, theme: 'neon' }));
    await assertFails(setDoc(doc(db, 'erudite/someone-else'), { email: ownerEmail }));
    await assertFails(setDoc(doc(db, 'erudite/owner/notes/x'), { a: 1 }));
    const big = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`k${i}`, i]));
    await assertFails(setDoc(doc(db, 'erudite/owner/saved/x'), big));
    for (const other of [otherAccount(), unverified(), stranger(), anonymous()]) {
      await assertFails(getDoc(doc(other, 'erudite/owner')));
      await assertFails(getDoc(doc(other, 'erudite/owner/reading/x')));
      await assertFails(setDoc(doc(other, 'erudite/owner/bookmarks/b'), { title: 'x' }));
    }
  });

  test('conversations with the erudite agent go in its own chat area', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'threads/eru'), thread({ agent: 'erudite', folder: 'area/erudite', folderSet: true })));
    await assertFails(setDoc(doc(owner(), 'threads/eru2'), thread({ agent: 'erudite', folder: 'area/erudite-x', folderSet: true })));
  });
});

describe('MCP management', () => {
  const email = 'siddharth.chitikela@gmail.com';
  const change = (db, agent, kind, path, data, auditId = `a-${Math.random().toString(36).slice(2)}`) => {
    const b = writeBatch(db);
    b.set(doc(db, `mcp_audit/${auditId}`), { at: serverTimestamp(), by: email, agent, kind, summary: 'test change', after: data });
    b.set(doc(db, path), { ...data, updatedAt: serverTimestamp(), updatedBy: email, auditId });
    return b.commit();
  };

  test('the operator changes an agent\'s MCP setup with an audit entry', async () => {
    await assertSucceeds(change(owner(), 'romeo', 'mcp', 'agent_mcp/romeo',
      { servers: { gh: { type: 'stdio', command: 'npx', env: { T: { secret: 'gh' } } } }, disabledTools: ['va-mesh/post'] }));
    await assertSucceeds(getDoc(doc(owner(), 'agent_mcp/romeo')));
  });

  test('a change without its audit entry, or with a mismatched one, is refused', async () => {
    const db = owner();
    await assertFails(setDoc(doc(db, 'agent_mcp/romeo'),
      { servers: {}, updatedAt: serverTimestamp(), updatedBy: email, auditId: 'missing' }));
    const b = writeBatch(db);
    b.set(doc(db, 'mcp_audit/x1'), { at: serverTimestamp(), by: email, agent: 'sierra', kind: 'mcp', summary: 'x' });
    b.set(doc(db, 'agent_mcp/romeo'), { servers: {}, updatedAt: serverTimestamp(), updatedBy: email, auditId: 'x1' });
    await assertFails(b.commit());
  });

  test('Notion scopes: audited, shaped, operator only; audit is append-only', async () => {
    await assertSucceeds(change(owner(), 'director-va', 'notion_scope', 'notion_scopes/director-va',
      { readAll: false, roots: [{ id: 'p1', title: 'Vral Altos', type: 'page' }] }, 'n1'));
    await assertFails(change(owner(), 'director-va', 'notion_scope', 'notion_scopes/director-va',
      { readAll: 'yes', roots: [] }));
    await assertFails(change(stranger(), 'director-va', 'notion_scope', 'notion_scopes/director-va',
      { readAll: true, roots: [] }));
    await assertFails(updateDoc(doc(owner(), 'mcp_audit/n1'), { summary: 'rewritten' }));
    await assertFails(deleteDoc(doc(owner(), 'mcp_audit/n1')));
    await assertFails(deleteDoc(doc(owner(), 'notion_scopes/director-va')));
  });

  test('Figma scopes: audited, shaped, operator only; Figma requests queue', async () => {
    await assertSucceeds(change(owner(), 'director-va', 'figma_scope', 'figma_scopes/director-va',
      { all: false, roots: [{ kind: 'project', id: '456', name: 'Web' }] }, 'f1'));
    await assertFails(change(owner(), 'director-va', 'figma_scope', 'figma_scopes/director-va',
      { all: 'yes', roots: [] }));
    await assertFails(change(owner(), 'director-va', 'notion_scope', 'figma_scopes/director-va',
      { all: true, roots: [] }));
    await assertFails(change(stranger(), 'director-va', 'figma_scope', 'figma_scopes/director-va',
      { all: true, roots: [] }));
    await assertFails(deleteDoc(doc(owner(), 'figma_scopes/director-va')));
    const req = { kind: 'figma_browse', query: 'web', status: 'queued', createdAt: serverTimestamp(), by: email };
    await assertSucceeds(setDoc(doc(owner(), 'mcp_requests/f2'), req));
    await assertSucceeds(setDoc(doc(owner(), 'mcp_requests/f3'), { ...req, kind: 'figma_check', agent: 'romeo' }));
  });

  test('requests are queued by the operator; health is read-only', async () => {
    const req = { kind: 'test', agent: 'romeo', server: 'gh', status: 'queued', createdAt: serverTimestamp(), by: email };
    await assertSucceeds(setDoc(doc(owner(), 'mcp_requests/r1'), req));
    await assertFails(setDoc(doc(owner(), 'mcp_requests/r2'), { ...req, status: 'done' }));
    await assertFails(setDoc(doc(owner(), 'mcp_requests/r3'), { ...req, kind: 'shell' }));
    await assertFails(setDoc(doc(stranger(), 'mcp_requests/r4'), req));
    await assertSucceeds(getDoc(doc(owner(), 'agent_mcp_health/romeo')));
    await assertFails(setDoc(doc(owner(), 'agent_mcp_health/romeo'), { servers: {} }));
  });
});

describe('Ironforge', () => {
  const collections = ['forge_projects', 'forge_sessions', 'forge_grants', 'forge_events', 'forge_settings', 'forge_releases', 'forge_alerts'];

  test('the operator reads it, nobody writes it', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      for (const n of [...collections, 'forge_messages', 'forge_watch']) await setDoc(doc(c.firestore(), `${n}/a`), { state: 'running' });
    });
    for (const n of collections) {
      await assertSucceeds(getDoc(doc(owner(), `${n}/a`)));
      await assertSucceeds(getDocs(collection(owner(), n)));
      for (const db of [otherAccount(), unverified(), stranger(), anonymous()]) await assertFails(getDoc(doc(db, `${n}/a`)));
      await assertFails(updateDoc(doc(owner(), `${n}/a`), { state: 'closed' }));
      await assertFails(setDoc(doc(owner(), `${n}/b`), { state: 'ready' }));
      await assertFails(deleteDoc(doc(owner(), `${n}/a`)));
    }
    await assertFails(getDoc(doc(owner(), 'forge_watch/a')));
    await assertFails(setDoc(doc(owner(), 'forge_watch/b'), { text: 'hi' }));
  });

  test('about an approval the operator may leave a session one message, in their own name, and change nothing', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'forge_sessions/p.s'), { state: 'running' });
      await setDoc(doc(c.firestore(), 'forge_messages/theirs'), { to: 'p.s', from: 'director-p', text: 'go', read: false });
    });
    const note = { to: 'p.s', from: 'the operator', text: 'Why?', approval: 'a1', at: '2026-01-01T00:00:00Z', read: false };
    await assertSucceeds(setDoc(doc(owner(), 'forge_messages/n'), note));
    await assertSucceeds(getDocs(collection(owner(), 'forge_messages')));
    for (const bad of [{ from: 'director-p' }, { read: true }, { to: 'p.gone' }, { approval: '../x' }, { text: '' }, { more: 1 }]) {
      await assertFails(setDoc(doc(owner(), 'forge_messages/bad'), { ...note, ...bad }));
    }
    const { approval, ...bare } = note;
    await assertFails(setDoc(doc(owner(), 'forge_messages/bare'), bare));
    for (const db of [otherAccount(), unverified(), stranger(), anonymous()]) {
      await assertFails(setDoc(doc(db, 'forge_messages/x'), note));
      await assertFails(getDoc(doc(db, 'forge_messages/theirs')));
    }
    await assertFails(updateDoc(doc(owner(), 'forge_messages/theirs'), { text: 'stop' }));
    await assertFails(updateDoc(doc(owner(), 'forge_messages/n'), { read: true }));
    await assertFails(deleteDoc(doc(owner(), 'forge_messages/theirs')));
  });

  test('a message may name the approval it is about, and only the operator\'s answer changes the request', async () => {
    await assertSucceeds(setDoc(doc(owner(), 'messages/about'), message({ approval: 'ironforge-start-p.s' })));
    await assertFails(setDoc(doc(owner(), 'messages/about2'), message({ approval: '../x' })));
    await assertFails(setDoc(doc(owner(), 'messages/about3'), message({ approval: 7 })));
    for (const change of [{ thread: 't1' }, { project: 'p' }, { reason: 'r' }, { agent: 'genie' }, { expiresAt: serverTimestamp() }]) {
      await assertFails(updateDoc(doc(owner(), 'approvals/a1'), change));
      await assertFails(updateDoc(doc(owner(), 'approvals/a1'), { status: 'approved', decidedAt: serverTimestamp(), ...change }));
      await assertFails(updateDoc(doc(stranger(), 'approvals/a1'), change));
    }
  });

  test('every way a note about an approval is sent: the conversation, a new one, a running session; never a closed one', async () => {
    const db = owner(), about = { approval: 'ironforge-start-p.s', text: 'About approval ironforge-start-p.s:\n\nWhy?' };
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'threads/post-ironforge-director-p'), { agent: 'director-p', from: 'ironforge', title: 'P', closed: false });
      for (const state of ['running', 'verifying', 'ready']) await setDoc(doc(c.firestore(), `forge_sessions/p.${state}`), { state });
    });
    await assertSucceeds(setDoc(doc(db, 'messages/there'), message(about)));
    await assertSucceeds(setDoc(doc(db, 'messages/reports'), message({ ...about, threadId: 'post-ironforge-director-p' })));
    const opens = (who) => {
      const batch = writeBatch(who);
      batch.set(doc(who, 'threads/fresh'), thread({ agent: 'director-p', folder: 'project/p' }));
      batch.set(doc(who, 'messages/fresh'), message({ ...about, threadId: 'fresh' }));
      return batch.commit();
    };
    await assertFails(opens(stranger()));
    await assertSucceeds(opens(db));
    for (const state of ['running', 'verifying', 'ready']) {
      await assertSucceeds(setDoc(doc(db, `forge_messages/${state}`),
        { to: `p.${state}`, from: 'the operator', ...about, at: '2026-01-01T00:00:00Z', read: false }));
    }
    await assertFails(setDoc(doc(db, 'messages/shut'), message({ ...about, threadId: 'closed' })));
    await assertFails(setDoc(doc(db, 'messages/answered'), message({ ...about, status: 'done' })));
  });

  test('a yes to a statement carries the passkey\'s signature; a plain one does not', async () => {
    const proof = { key: 'k', data: 'd', client: 'c', signature: 's' };
    const put = (id, d) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), `approvals/${id}`), { status: 'pending', action: 'x', ...d }));
    const yes = (more = {}) => ({ status: 'approved', decidedAt: serverTimestamp(), ...more });
    await put('s', { statement: 'Start.' });
    await put('p', {});
    await assertFails(updateDoc(doc(owner(), 'approvals/s'), yes()));
    await assertFails(updateDoc(doc(owner(), 'approvals/s'), yes({ proof: { ...proof, more: 'x' } })));
    await assertFails(updateDoc(doc(owner(), 'approvals/s'), yes({ proof, statement: 'Another.' })));
    await assertFails(updateDoc(doc(otherAccount(), 'approvals/s'), yes({ proof })));
    await assertSucceeds(updateDoc(doc(owner(), 'approvals/s'), yes({ proof })));
    await assertFails(updateDoc(doc(owner(), 'approvals/p'), yes({ proof })));
    await assertSucceeds(updateDoc(doc(owner(), 'approvals/p'), yes()));
    await put('n', { statement: 'Start.' });
    await assertSucceeds(updateDoc(doc(owner(), 'approvals/n'), { status: 'rejected', decidedAt: serverTimestamp() }));
  });

  test('a new passkey: its public half, once, by the operator', async () => {
    const key = { publicKey: 'MFk', label: 'passkey', createdAt: serverTimestamp() };
    await assertFails(setDoc(doc(otherAccount(), 'forge_keys/a'), key));
    await assertFails(setDoc(doc(owner(), 'forge_keys/a'), { ...key, projects: [] }));
    await assertSucceeds(setDoc(doc(owner(), 'forge_keys/a'), key));
    await assertFails(setDoc(doc(owner(), 'forge_keys/a'), key));
    await assertFails(deleteDoc(doc(owner(), 'forge_keys/a')));
  });

  test("Genie's words: a message may carry a signature, in its shape only", async () => {
    const signed = { key: 'k', payload: '{}', signature: 's' };
    await assertSucceeds(setDoc(doc(owner(), 'messages/w1'), message({ signed })));
    await assertFails(setDoc(doc(owner(), 'messages/w2'), message({ signed: { ...signed, more: 1 } })));
    await assertFails(setDoc(doc(owner(), 'messages/w3'), message({ signed: 'yes' })));
    await assertFails(setDoc(doc(otherAccount(), 'messages/w4'), message({ signed })));
  });

  test("Genie's browsers: let in with a proof, taken back for good, all switched off", async () => {
    const proof = { key: 'k', data: 'd', client: 'c', signature: 's' };
    const key = { publicKey: 'MFk', label: 'Safari', statement: 'Let', proof, createdAt: serverTimestamp() };
    await assertFails(setDoc(doc(otherAccount(), 'genie_keys/a'), key));
    await assertFails(setDoc(doc(owner(), 'genie_keys/a'), { ...key, proof: { key: 'k' } }));
    await assertFails(setDoc(doc(owner(), 'genie_keys/a'), { ...key, projects: [] }));
    await assertSucceeds(setDoc(doc(owner(), 'genie_keys/a'), key));
    await assertSucceeds(setDoc(doc(owner(), 'genie_keys/a'), { ...key, statement: 'Let again' }));
    await assertFails(updateDoc(doc(otherAccount(), 'genie_keys/a'), { revokedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(owner(), 'genie_keys/a'), { revokedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(owner(), 'genie_keys/a'), key));
    await assertFails(deleteDoc(doc(owner(), 'genie_keys/a')));
    await assertSucceeds(setDoc(doc(owner(), 'genie_keys/off'), { at: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(owner(), 'genie_keys/off'), { at: serverTimestamp() }));
    await assertFails(setDoc(doc(owner(), 'genie_keys/off'), { at: new Date(0) }));
    await assertFails(setDoc(doc(otherAccount(), 'genie_keys/off'), { at: serverTimestamp() }));
  });
});
