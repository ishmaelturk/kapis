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

if [[ -n "${FLUTTER_TEST_DEVICE_ID:-}" &&
  "$FLUTTER_TEST_DEVICE_ID" != "macos" ]]; then
  ANDROID_EMULATOR_PORTS=(5001 8080 9099 9199)
  ANDROID_REVERSED_PORTS=()
  cleanup_android_reverse() {
    for port in "${ANDROID_REVERSED_PORTS[@]}"; do
      adb -s "$FLUTTER_TEST_DEVICE_ID" reverse --remove "tcp:$port"
    done
  }
  trap cleanup_android_reverse EXIT

  adb -s "$FLUTTER_TEST_DEVICE_ID" get-state >/dev/null
  for port in "${ANDROID_EMULATOR_PORTS[@]}"; do
    adb -s "$FLUTTER_TEST_DEVICE_ID" reverse "tcp:$port" "tcp:$port"
    ANDROID_REVERSED_PORTS+=("$port")
  done
fi

printf -v FLUTTER_TEST_ARGUMENTS '%q ' flutter "${FLUTTER_TEST_ARGS[@]}"
if [[ "${SKIP_FLUTTER_INTEGRATION_TESTS:-false}" == "true" ]]; then
  FLUTTER_TEST_COMMAND="cd rules-test && npm test && cd ../functions && npm test"
else
  FLUTTER_TEST_COMMAND="cd functions && node scripts/seed-emulator-integration.js && cd .. && "
  FLUTTER_TEST_COMMAND+="$FLUTTER_TEST_ARGUMENTS"
  FLUTTER_TEST_COMMAND+="&& cd rules-test && npm test && cd ../functions && npm test"
fi

"$FIREBASE_CLI" emulators:exec \
  --config firebase.json \
  --project demo-kapis \
  --only auth,functions,firestore,storage \
  "$FLUTTER_TEST_COMMAND"
