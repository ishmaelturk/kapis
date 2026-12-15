# Architecture

Kapış uses feature-first clean architecture.

## Layers

- `lib/domain/`: pure Dart entities, repository interfaces, and domain services.
- `lib/data/`: Firebase, SQLite, preferences, and platform implementations.
- `lib/application/`: Riverpod providers and orchestration.
- `lib/features/`: Turkish UI screens and feature-specific widgets.
- `functions/`: server-only verification, moderation, and cleanup.

Dependencies point inward: features may depend on application/domain, application
may depend on data/domain, data may depend on domain, and domain imports no outer
layers or Flutter packages.

## Data flow

Firebase repositories implement domain interfaces. Application providers expose
the repositories and streams to feature widgets. Firestore listing documents are
public to signed-in users, while exact pickup coordinates and handover tokens stay
in private subdocuments.

Public map coordinates are rounded. Exact coordinates are never sent to AI
suggestions/ranking. Photos are JPEG re-encoded and EXIF/GPS metadata is removed
before upload or AI use.

## Offline and local state

Native platforms use bundled SQLite through `sqlite3`; web uses SQLite WASM and
IndexedDB. The public listing cache excludes exact pickup coordinates.
SharedPreferences stores app preferences and accessibility settings.

## Server security

Student verification is performed by `verifyStudent`, using Firebase email
verification plus `config/universities.approvedDomains`; the allowlist starts
empty. Reports create hidden documents and trigger moderation queue processing.
The hidden admin feature requires the `admin: true` custom claim.
