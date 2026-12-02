#!/usr/bin/env bash
# Apply the linked-project release over the existing VPS origin configuration.
set -euo pipefail
cd /opt/craftbyte-studio
release=$(git rev-parse --verify "${1:?expected release commit}^{commit}")
base=7aca3e724f069b94cf8112984b925e63e1d3f07d
git merge-base --is-ancestor "$base" "$release"
patch=$(mktemp)
trap 'rm -f "$patch"' EXIT
git diff -U1 "$base" "$release" -- server.py dist extension package.json build.py > "$patch"
git apply --check "$patch"
git apply "$patch"
restore() {
    git apply -R "$patch"
    python3 build.py
    systemctl restart craftbyte-studio
}
if ! ( set -e
    python3 build.py &&
    systemctl restart craftbyte-studio &&
    curl --retry 10 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:18086/api/health | python3 -c 'import sys,json; assert json.load(sys.stdin)["app"]=="craftbyte-studio"' &&
    curl -fsS http://127.0.0.1:18086/linked.js | grep -F 'function openLinkedStep' >/dev/null
); then restore; exit 1; fi
echo STUDIO_LINKED_READY
