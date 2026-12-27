# Technical decisions

Newest last: `## <dd/mm/yy>: <what>`, then the decision and why. What the operator decided about the project itself is in SOC.

## 04/12/26: push data is owner-only

Tokens, preferences and presence live under `users/{uid}`; test pushes are create-only documents.

## 22/12/26: the rules repeat the model lists

Selectable models and efforts in `firestore.rules` follow VA-Meshes `service_mesh/claude_models.dart`; change both.

## 22/12/26: rules refuse older plan models

A client with an older model version cannot write over a newer node, so old code cannot undo a migration.

## 27/12/26: the Storage rules tests start their own emulator, with firebase.json's buckets

`rules_tests/with_emulator.mjs` starts firebase-tools' Storage emulator with the buckets and rules files of `firebase.json` and `.firebaserc`, and each test file uses its real bucket. So the two files can run at the same time (rules loaded by a test replace those of the whole emulator), and which rules govern which bucket is tested too.

firebase-tools is pinned to 15.40.0: 16 refuses Java 21, which the machines have. The rules runtime jar is never downloaded by the check; a missing one fails it.

The hub and logging emulators, which firebase-tools always starts, get free ports too: on their defaults two runs collide. The emulators stay in
the wrapper's process group, because Masonry ends a check by killing the group; a stopped wrapper finds what it started by parent process instead.

`rules_tests/analysis_options.yaml` keeps `flutter analyze` out of `node_modules`: firebase-tools ships Dart templates that do not compile here.

## 27/12/26: an answer closes its question in the same write

`questions` (asked by agents, agent_mesh `OpenQuestions`): the app may only answer an open one, together with the new message that names it
and says the same, or dismiss it; withdrawing and replacing are the workers'. An answer is an ordinary message: it approves nothing.

## 27/12/26: rules are deployed from `origin/main`, and checked after

`--only firestore:platform` (`firestore:rules` silently skips a named database). `tool/rules.sh` refuses a checkout that is behind or
changed, and compares what is live afterwards; Genie's hosting deploy asks the same first, so no app goes live before its rules.
