# API data map

## Firestore collections

- `listings/{listingId}`: public listing data readable without signing in. It contains no donor UID or exact pickup coordinates.
- `listings/{listingId}/private/owner`: donor UID, readable only by that donor.
- `listings/{listingId}/private/reservation`: active/reservation handover metadata restricted to the donor and reserving receiver.
- `users/{userId}/private/listings/items/{listingId}`: donor-only index of the user's listings.
- `users/{userId}`: server-written account verification and report aggregate fields. Clients cannot create or update this document.
- `reports/{reportId}`: signed-in create-only report documents. Clients cannot read or modify reports.
- `moderation_queue/{reportId}`: server-created moderation entries readable only by admins.
- `config/universities`: allowlist configuration readable only by backend services; client access is denied.

The allowlist uses an `approvedDomains` string array. It starts empty and denies every domain until exact institution domains are configured.

Existing listing documents must be migrated before deploying public listing
read rules. From `functions/`, first review the dry-run count:

```sh
npm run migrate:listing-owners -- --project <project-id>
```

Then add `--apply` to move donor UIDs to private owner documents and remove
them from public listing documents. Use Firebase Admin Application Default
Credentials; never commit service-account keys.

## Callable functions

### `verifyStudent`

- Requires an authenticated Firebase user.
- Requires Firebase email verification and an exact/subdomain match against `config/universities.approvedDomains`.
- Sets `verifiedStudent: true` as a custom claim and writes the verification state to `users/{uid}`.
- Empty or missing allowlists deny verification.

### `moderateListing`

- Requires `admin: true` in the caller's custom claims.
- Input:

  ```json
  { "listingId": "listing-id", "reportId": "optional-report-id", "action": "withdraw" }
  ```

- Withdraws the listing and resolves the queue entry when `reportId` is supplied.

## Firestore trigger

`onReportCreate` runs on `reports/{reportId}` and creates `moderation_queue/{reportId}` while incrementing the reporter's `reportCount` transactionally.
