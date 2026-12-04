#!/usr/bin/env bash
# Upgrade the existing, authenticated Studio VPS from a previously deployed release.
set -euo pipefail
cd /opt/craftbyte-studio
base=${2:-fb23e5763203dbb0234168f252a5b02574025ed2}
release=$(git rev-parse --verify "${1:?release commit}^{commit}")
git merge-base --is-ancestor "$base" "$release"
live=http://127.0.0.1:18086
curl -fsS "$live/api/jobs" | python3 -c 'import sys,json; assert not any(j["status"] in ("queued","running") for j in json.load(sys.stdin)), "Active render jobs; wait for completion"'
patch=$(mktemp)
trap 'rm -f "$patch"' EXIT
git diff --binary -U1 "$base" "$release" -- ai_settings.py build.py dist integrations.py package.json server.py translation.py voices.py README.md extension web/build.py > "$patch"
git apply --check "$patch"
git apply "$patch"
check() {
    python3 build.py &&
    systemctl restart craftbyte-studio &&
    curl --retry 12 --retry-connrefused --retry-delay 1 -fsS "$live/api/health" |
      python3 -c 'import sys,json; d=json.load(sys.stdin); assert d["app"]=="craftbyte-studio" and "ai_settings" in d; print("STUDIO SETTINGS READY")'
}
if ! check; then
    git apply -R "$patch"
    python3 build.py
    systemctl restart craftbyte-studio
    exit 1
fi
