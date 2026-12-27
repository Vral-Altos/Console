# Current task

Live work only: what is being done, what is left, how to run it. Finished work leaves this file; Git has the history.

- [ ] No `release.yaml`: the repository's own deploy script deploys, so the forge does not try, undo or watch a release.
- [ ] Storage rules: the tests run by themselves (`cd rules_tests && node with_emulator.mjs node --test storage.rules.test.mjs project_files.rules.test.mjs`) but have not yet run on a machine.
  1. The machines lack `/opt/firebase/emulators/cloud-storage-rules-runtime-v1.1.3.jar` (asked of RHOG by the D/Proj). SHA-256 `0cd52db6f6271d62078f805220706377c849220b73bd68aa27078d977df9c900`. Once it is there, run the command above.
  2. Then the operator adds to `masonry.yaml`, block `rules`, in place of the "Not here" comment: `- { id: storage, level: 1, run: "node with_emulator.mjs node --test storage.rules.test.mjs project_files.rules.test.mjs" }`. Not before the jar: the check fails without it.
  3. `README.md` (Develop) and `AGENTS.md` still say the Storage tests are run by hand, against an emulator on :9199.
