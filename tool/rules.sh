#!/usr/bin/env bash
# The security rules in the cloud are those of `main`, no older and no newer.
#   rules.sh ready   before a rules deploy (firebase.json, predeploy): refuses unless every rules file here is origin/main's.
#   rules.sh live    before an app's deploy (Genie's firebase.json): fails when the live Firestore rules are not origin/main's,
#                    so an app is never live before the rules that allow its writes (27/12/26).
set -euo pipefail
# The Mac's own `firebase` runs under Rosetta, where Apple's git does not start.
[ "$(/usr/sbin/sysctl -n sysctl.proc_translated 2>/dev/null || true)" != 1 ] || exec arch -arm64 bash "$0" "$@"
cd "$(dirname "$0")/.."
git fetch -q origin main || { echo "rules: origin/main could not be fetched; nothing deployed" >&2; exit 1; }
main=$(git rev-parse FETCH_HEAD)
case "${1:-}" in
  ready)
    git diff --quiet "$main" -- '*.rules' && exit 0
    echo "rules: this checkout's rules are not origin/main's (here $(git rev-parse --short HEAD), main ${main:0:7}). Merge and push, or pull, then deploy." >&2
    exit 1 ;;
  live)
    token=$(gcloud auth print-access-token)
    api() { curl -sf -H "Authorization: Bearer $token" -H 'x-goog-user-project: vral-altos' "https://firebaserules.googleapis.com/v1/$1"; }
    ruleset=$(api projects/vral-altos/releases/cloud.firestore/platform | python3 -c 'import json,sys; print(json.load(sys.stdin)["rulesetName"])')
    if api "$ruleset" | python3 -c 'import json,sys; sys.stdout.write(json.load(sys.stdin)["source"]["files"][0]["content"])' |
      cmp -s - <(git show "$main:firestore.rules"); then
      echo "rules: live is main (${main:0:7})"; exit 0
    fi
    echo "rules: the live Firestore rules are not main's (${main:0:7}). Deploy them first (apps/console README, Deploy)." >&2
    exit 1 ;;
  *) echo "usage: rules.sh ready|live" >&2; exit 2 ;;
esac
