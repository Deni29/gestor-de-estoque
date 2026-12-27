#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
emulator_dir="$(mktemp -d)"
pid=''
cleanup() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$emulator_dir"
}
trap cleanup EXIT

# Pinned local-only Firestore emulator. No application secrets or Firebase project are needed.
jar="$emulator_dir/firestore.jar"
if [[ -n "${FIRESTORE_EMULATOR_JAR:-}" ]]; then
  cp "$FIRESTORE_EMULATOR_JAR" "$jar"
else
  curl --fail --silent --show-error --location --retry 3 --max-time 240 \
    https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.8.jar \
    -o "$jar"
fi
echo "9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d  $jar" | sha256sum --check

# Pick an unused loopback port, avoiding a pre-existing development emulator.
port="$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
# Deny client SDK access. Admin SDK intentionally bypasses Firestore rules.
cat > "$emulator_dir/firestore.rules" <<'RULES'
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
RULES
java -jar "$jar" --host 127.0.0.1 --port "$port" --project_id demo-stock-ci \
  --rules "$emulator_dir/firestore.rules" > "$emulator_dir/emulator.log" 2>&1 &
pid=$!
export FIRESTORE_EMULATOR_HOST="127.0.0.1:$port"
ready=false
for ((attempt=0; attempt<60; attempt++)); do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  if curl --fail --silent --max-time 1 --noproxy '*' "http://$FIRESTORE_EMULATOR_HOST/" >/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  cat "$emulator_dir/emulator.log"
  exit 1
fi

npm run test:service
