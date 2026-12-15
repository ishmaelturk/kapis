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

FLUTTER_TEST_ARGS=(test integration_test)
if [[ -n "${FLUTTER_TEST_DEVICE_ID:-}" ]]; then
  FLUTTER_TEST_ARGS+=(-d "$FLUTTER_TEST_DEVICE_ID")
fi
printf -v FLUTTER_TEST_COMMAND '%q ' flutter "${FLUTTER_TEST_ARGS[@]}"
FLUTTER_TEST_COMMAND+="&& cd rules-test && npm test && cd ../functions && npm test"

"$FIREBASE_CLI" emulators:exec \
  --config firebase.json \
  --project demo-kapis \
  --only auth,functions,firestore,storage \
  "$FLUTTER_TEST_COMMAND"
