# Technical decisions

Newest last: `## <dd/mm/yy>: <what>`, then the decision and why. What the operator decided about the project itself is in SOC.

## 04/12/26: push data is owner-only

Tokens, preferences and presence live under `users/{uid}`; test pushes are create-only documents.

## 22/12/26: the rules repeat the model lists

Selectable models and efforts in `firestore.rules` follow VA-Meshes `service_mesh/claude_models.dart`; change both.

## 22/12/26: rules refuse older plan models

A client with an older model version cannot write over a newer node, so old code cannot undo a migration.
