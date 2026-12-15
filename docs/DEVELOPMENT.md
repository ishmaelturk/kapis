# Development

## Toolchain

- Flutter: 3.47 stable or newer
- Dart: 3.13 or newer
- Java: 21 for Firebase emulator tests
- Node.js: 24 for the emulator test tooling
- Format, analysis, and tests:

  ```sh
  dart format .
  flutter analyze
  flutter test
  ```

## Firebase configuration

Create `firebase.local.json` at the repository root with real project values.
The file is gitignored and must never be committed.

```sh
flutter run -d <device-id> --dart-define-from-file=firebase.local.json
```

Android and macOS require API key, app ID, sender ID, and project ID. Web
additionally requires the web app ID and reCAPTCHA App Check site key.
`KAPIS_FIREBASE_STORAGE_BUCKET` is optional: without it, Auth and Firestore still
work, but listing image upload and display are unavailable.

Enable Email/Password sign-in and deploy the Firestore/Storage rules and indexes
for the target Firebase project before live validation.

### Local admin claim

Use the local Admin SDK utility to grant the admin custom claim to an existing
user. Provide credentials through Application Default Credentials or
`GOOGLE_APPLICATION_CREDENTIALS`; keep service-account files outside the
repository.

```sh
node scripts/set-admin.js --project <firebase-project-id> --uid <user-id>
```

The user must sign out and back in to receive the updated ID token.

## Emulator tests

Use Java 21 explicitly:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21
cd rules-test
npm ci
npm run test:emulators
```

The emulator command also loads Auth, Functions, Firestore, and Storage. It runs
the rules suite and Functions unit tests against the local Firebase emulator
project. CI runs these headless-safe suites on macOS; run the full Flutter
integration tests with a connected Android device:

```sh
FLUTTER_TEST_DEVICE_ID=<device-id> bash scripts/test_emulator.sh
```

## Deployment

Use `scripts/deploy.sh --dry-run --project <firebase-project-id>` to validate a
deployment plan, then omit `--dry-run` only after staging credentials and rules
have been reviewed. Live deployment is intentionally separate from local work.

## Error reporting

Android and iOS use Firebase Crashlytics. Flutter framework and zone uncaught
errors are reported through `lib/core/error/crash_reporter.dart`. Set
`KAPIS_LOG_LEVEL` to `debug`, `info`, `warn`, or `error` to control local logging.

## GitHub secrets and identity

Deployment and web hooks do not use checked-in credentials. Configure one of:

- `FIREBASE_PROJECT_ID` plus Workload Identity secrets
  `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT` (preferred), or
- `FIREBASE_TOKEN` for an explicitly maintained local/deployment environment.

Other optional CI inputs are `CODECOV_TOKEN`, Crashlytics project configuration,
and Android keystore values. Never commit service-account JSON, keystores,
Firebase config files, or signing properties.

## Release builds

Release signing uses the gitignored `android/key.properties`. It must provide
`keyAlias`, `keyPassword`, `storeFile`, and `storePassword`; the keystore stays
outside source control. Never generate or substitute a production key for a
release owner. The Android application ID is `com.kapis.app.kapis`.

The macOS target must be configured separately in Xcode. Web builds require
Firebase web configuration and reCAPTCHA App Check.

## CI and branch conventions

Keep `main` linear, do not force-push shared history, and use Conventional Commits:
`feat:`, `fix:`, `chore:`, `docs:`, `ci:`, `test:`, or `sec:`. CI checks formatting,
analysis, Flutter tests, and Firebase emulator rules tests.

## If a secret leaks

Revoke the credential, rotate it, remove it from Git history with `git filter-repo`
if committed, force-push the rewritten history, and verify no copies remain.
