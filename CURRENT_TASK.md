# Current task

Live work only: what is being done, what is left, how to run it. Finished work leaves this file; Git has the history.

- [ ] No `release.yaml`: the repository's own deploy script deploys, so the forge does not try, undo or watch a release.
- [ ] Storage rules: the tests pass on a machine with one command (`cd rules_tests && node with_emulator.mjs node --test storage.rules.test.mjs project_files.rules.test.mjs`), but no check runs it yet.
  1. The operator adds to `masonry.yaml`, block `rules`, in place of the "Not here" comment: `- { id: storage, level: 1, run: "node with_emulator.mjs node --test storage.rules.test.mjs project_files.rules.test.mjs" }`.
  2. `README.md` (Develop) and `AGENTS.md` still say the Storage tests are run by hand, against an emulator on :9199.
