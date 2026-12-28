// Security rules of SOC's files (../soc_files.rules), on the Storage
// emulator, which loads them for this bucket as firebase.json says:
//   npm run test:soc-files
import { after, before, beforeEach, describe, test } from 'node:test';

import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, getDownloadURL, listAll, ref, updateMetadata, uploadBytes, uploadBytesResumable, uploadString } from 'firebase/storage';

const port = Number.parseInt(process.env.STORAGE_EMULATOR_PORT ?? '9199', 10);
const bucket = 'gs://vral-altos-soc-files';
let env;

const owner = () => env.authenticatedContext('owner', {
  email: 'siddharth.chitikela@gmail.com', email_verified: true,
}).storage(bucket);
const strangers = () => [
  env.authenticatedContext('other', { email: 'someone@example.com', email_verified: true }).storage(bucket),
  env.authenticatedContext('u', { email: 'siddharth.chitikela@gmail.com', email_verified: false }).storage(bucket),
  env.unauthenticatedContext().storage(bucket),
];

const id = 'abcdefghij0123456789', other = 'zyxwvutsrq9876543210';
const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const MB = 1024 * 1024;

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-va-console', storage: { host: '127.0.0.1', port } });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await uploadBytes(ref(ctx.storage(bucket), `files/${id}/kept.png`), png);
    await uploadString(ref(ctx.storage(bucket), 'elsewhere/x.txt'), 'x');
  });
});

describe("SOC's files", () => {
  test('the operator uploads (also resumably) and reads', async () => {
    await assertSucceeds(uploadBytes(ref(owner(), `files/${other}/chart.png`), png, { contentType: 'image/png' }));
    await assertSucceeds(uploadBytesResumable(ref(owner(), `files/${other}/film.mp4`), new Uint8Array(9 * MB), { contentType: 'video/mp4' }).then());
    await assertSucceeds(getBytes(ref(owner(), `files/${id}/kept.png`)));
  });

  test('nobody else reads or writes', async () => {
    for (const s of strangers()) {
      await assertFails(getBytes(ref(s, `files/${id}/kept.png`)));
      await assertFails(getDownloadURL(ref(s, `files/${id}/kept.png`)));
      await assertFails(uploadBytes(ref(s, `files/${other}/x.png`), png));
    }
  });

  test('a file is written once: not replaced, changed, removed or listed', async () => {
    await assertFails(uploadBytes(ref(owner(), `files/${id}/kept.png`), png));
    await assertFails(updateMetadata(ref(owner(), `files/${id}/kept.png`), { contentType: 'text/html' }));
    await assertFails(deleteObject(ref(owner(), `files/${id}/kept.png`)));
    await assertFails(listAll(ref(owner(), 'files')));
  });

  test('uploads stay within their limits and their folder', async () => {
    const refused = {
      'an empty file': [`files/${other}/a.png`, new Uint8Array(0)],
      'more than 200 MB': [`files/${other}/a.bin`, new Uint8Array(200 * MB + 1)],
      'a short id': ['files/abc/a.png', png],
      'a long name': [`files/${other}/${'n'.repeat(141)}`, png],
      'a deeper path': [`files/${other}/a/b.png`, png],
      'another folder': ['elsewhere/y.png', png],
    };
    for (const [what, [path, bytes]] of Object.entries(refused)) {
      await assertFails(bytes.length > MB ? uploadBytesResumable(ref(owner(), path), bytes).then() : uploadBytes(ref(owner(), path), bytes)).catch((e) => { throw new Error(`${what}: ${e.message}`); });
    }
    await assertFails(getBytes(ref(owner(), 'elsewhere/x.txt')));
  });
});
