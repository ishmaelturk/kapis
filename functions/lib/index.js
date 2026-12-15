const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const {
  normalizeDomain,
  emailDomain,
  isApprovedDomain,
  reservationExpiry,
} = require("./domain");

if (getApps().length === 0) {
  initializeApp();
}

const auth = getAuth();
const firestore = getFirestore();

exports.verifyStudent = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "Sign in is required.");
  }

  const user = await auth.getUser(uid);
  if (!user.emailVerified) {
    throw new HttpsError(
      "failed-precondition",
      "The email address has not been verified.",
    );
  }

  const allowlistSnap = await firestore.doc("config/universities").get();
  const approvedDomains = allowlistSnap.exists
    ? allowlistSnap.data()?.approvedDomains
    : [];
  if (!Array.isArray(approvedDomains)) {
    throw new HttpsError(
      "failed-precondition",
      "The student allowlist is not configured.",
    );
  }

  const normalizedAllowlist = approvedDomains
    .filter((domain) => typeof domain === "string")
    .map(normalizeDomain)
    .filter((domain) => domain.length > 0);
  const domain = emailDomain(user.email ?? "");
  if (!domain || !isApprovedDomain(domain, normalizedAllowlist)) {
    throw new HttpsError(
      "permission-denied",
      "This email domain is not approved.",
    );
  }

  await auth.setCustomUserClaims(uid, {
    ...(user.customClaims ?? {}),
    verifiedStudent: true,
  });

  await firestore.doc(`users/${uid}`).set(
    {
      verifiedStudent: true,
      verifiedStudentDomain: domain,
      verifiedStudentUpdatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  return { verifiedStudent: true };
});

exports.cleanupExpiredReservations = onSchedule(
  { schedule: "every 10 minutes", timeZone: "Europe/Istanbul" },
  async () => {
    const now = new Date();
    const reservations = await firestore
      .collectionGroup("reservation")
      .get();
    let expiredReservations = 0;
    let releasedListings = 0;

    for (const snapshot of reservations.docs) {
      const data = snapshot.data();
      const expiresAt = data.expiresAt?.toDate?.();
      const createdAt = data.createdAt?.toDate?.();
      const effectiveExpiry = reservationExpiry(createdAt, expiresAt);
      if (!effectiveExpiry || effectiveExpiry > now) {
        continue;
      }

      const listingRef = snapshot.ref.parent.parent;
      if (!listingRef) {
        continue;
      }

      await firestore.runTransaction(async (transaction) => {
        const listingSnap = await transaction.get(listingRef);
        if (listingSnap.exists && listingSnap.data()?.status === "reserved") {
          transaction.update(listingRef, {
            status: "available",
            reservationExpiredAt: FieldValue.serverTimestamp(),
          });
          releasedListings += 1;
        }
        transaction.delete(snapshot.ref);
        expiredReservations += 1;
      });
    }

    await firestore.doc("ops_metrics/cleanupExpiredReservations").set(
      {
        lastRunAt: FieldValue.serverTimestamp(),
        expiredReservations,
        releasedListings,
      },
      { merge: true },
    );

    return { expiredReservations, releasedListings };
  },
);
