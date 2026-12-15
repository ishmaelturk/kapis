#!/usr/bin/env bash
set -euo pipefail

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}"
if [[ -x "$JAVA_HOME/bin/java" ]]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi

FIREBASE_CLI="${FIREBASE_CLI:-firebase}"
if [[ ! "$(command -v "$FIREBASE_CLI" 2>/dev/null)" && -x "rules-test/node_modules/.bin/firebase" ]]; then
  FIREBASE_CLI="rules-test/node_modules/.bin/firebase"
fi

"$FIREBASE_CLI" emulators:exec \
  --config firebase.json \
  --project demo-kapis \
  --only auth,functions,firestore,storage \
  'flutter test integration_test && cd rules-test && npm test && cd ../functions && npm test'
