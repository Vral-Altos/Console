# Current task

Live work only: what is being done, what is left, how to run it. Finished work leaves this file; Git has the history.

- [ ] No `release.yaml`: the repository's own deploy script deploys, so the forge does not try, undo or watch a release.
- [ ] Checks for all rules tests. They pass on a machine (`rules_tests/`: `npm test`, `npm run test:storage`, `npm run test:projects`), but the only check runs `firestore.rules.test.mjs`; no check runs the tests of `soc`, `questions`, `storage` and `project_files`.
  1. The operator approves this in `masonry.yaml` (protected), block `rules`: these two lines replace everything under `checks:`, the "Not here" comment included.

     ```yaml
      - { id: firestore, level: 1, run: "node with_emulator.mjs node --test --test-concurrency=1 firestore.rules.test.mjs soc.rules.test.mjs questions.rules.test.mjs" }
      - { id: storage, level: 1, run: "node with_emulator.mjs node --test storage.rules.test.mjs project_files.rules.test.mjs" }
     ```
  2. Then `AGENTS.md` no longer says to run the others by hand.
