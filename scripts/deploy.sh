#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: scripts/deploy.sh --project <firebase-project-id> [--dry-run]"
  exit 2
fi

project=""
dry_run=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --project)
      project="${2:-}"
      shift 2
      ;;
    --dry-run)
      dry_run=true
      shift
      ;;
    *)
      echo "Unknown argument: $1"
      exit 2
      ;;
  esac
done

if [[ -z "$project" ]]; then
  echo "A Firebase project ID is required."
  exit 2
fi

if [[ "$dry_run" == true ]]; then
  firebase deploy \
    --only firestore:rules,firestore:indexes,functions,hosting \
    --project "$project" \
    --dry-run
else
  firebase deploy \
    --only firestore:rules,firestore:indexes,functions,hosting \
    --project "$project"
fi
