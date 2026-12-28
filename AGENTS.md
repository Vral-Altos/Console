# Console: working rules

Open work of this repository is in `CURRENT_TASK.md`, the technical decisions that hold in `DECISIONS.md`: read both, keep both current.

The operator's web front door to Vral Altos (`README.md`), and **the security rules of the platform database and buckets** (`*.rules`), which every app relies on.

- The owner alone may read or write. A change to a rule comes with a test for who may and who may not (`rules_tests/`), and names in the report each app it touches.
- In `rules_tests/`: `npm test` (Firestore), `npm run test:storage`, `npm run test:projects` and `npm run test:soc-files` (Storage) start their own emulators; they need Java 21 (25 with a new firebase-tools). The `masonry.yaml` check runs `firestore.rules.test.mjs` only: run the others yourself after changing a rule. After changing `with_emulator.mjs`: `npm run test:wrapper`.
- Models are `freezed`; state in apps is Riverpod. The analyzer reports nothing, infos included.

## Build and check

`forge deps` (once per checkout, and after changing a pin) gets the packages: other repositories are git dependencies pinned to a commit, replaced by the checkout beside this one where there is
one. To use newer shared code, `forge deps --update` moves the pin; a change in both repositories lands in the other one first. Then `masonry checks` runs what `masonry.yaml` sets.
`dart run build_runner build` after changing a model. `e2e/` needs emulators and a build: not in a session.

## Rules of Vral Altos

- **No mock data in production.** What shows live data shows it from its source, or says "not configured", "no connection" or "no data". Fakes and emulators are for tests.
- **No secrets** in files, logs or command lines. They are in Secret Manager; on the operator's Mac in an ignored `.env`. No personal details of the operator or others in code, tests or documents.
- **One implementation.** Don't run old and new side by side. If several places use the old shape, change the thing they share and move them all.
- **Don't invent architecture, or an API you have not seen documented.** A decision the brief does not cover goes in your report as a question; carry on with the rest.
- Generated files (`*.g.dart`, `*.freezed.dart`) and builds stay out of git. Identity, money and sending get tests of the whole path, not only of units.
- Google Cloud is changed with Terraform only (repository Infrastructure), never `gcloud … create` or `delete`. **Deploy nothing** unless the brief says so.
- Commits: `feat(part): …`, `fix(part): …`. Commit only what builds and passes. Decisions that outlive the change belong in the report: they are recorded centrally.
