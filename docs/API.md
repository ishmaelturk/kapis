# API data map

## Firestore collections

- `listings/{listingId}`: public listing data readable without signing in. It contains no donor UID or exact pickup coordinates.
- `listings/{listingId}/private/owner`: donor UID, readable only by that donor.
- `listings/{listingId}/private/reservation`: active/reservation handover metadata restricted to the donor and reserving receiver.
- `users/{userId}/private/listings/items/{listingId}`: donor-only index of the user's listings.
- `users/{userId}`: owner-readable student-verification data. A verified account can write its own badge only when its exact email domain is in the approved-domain config.
- `reports/{listingId}_{userId}`: one signed-in report per user/listing pair. Only admins can read the report collection.
- `config/universities`: allowlist configuration used by Firestore rules; client reads and writes are denied.

The allowlist uses an `approvedDomains` string array of exact domains. It starts
empty and denies every domain until institution domains are configured.

Existing listing documents must be migrated before deploying public listing
read rules. From `functions/`, first review the dry-run count:

```sh
npm run migrate:listing-owners -- --project <project-id>
```

Then add `--apply` to move donor UIDs to private owner documents and remove
them from public listing documents. Use Firebase Admin Application Default
Credentials; never commit service-account keys.

## Admin moderation

The admin screen reads reports directly from Firestore. An admin can withdraw a
listing with a single authorized batch that also removes its reservation,
handover document, and receiver slot when present. Grant admin access locally
with `scripts/set-admin.js` as described in `DEVELOPMENT.md`.
