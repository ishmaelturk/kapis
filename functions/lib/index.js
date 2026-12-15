const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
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

exports.onReportCreate = onDocumentCreated(
  "reports/{reportId}",
  async (event) => {
    const report = event.data?.data();
    if (!report) {
      return;
    }

    const reportId = event.params.reportId;
    await firestore.runTransaction(async (transaction) => {
      const queueRef = firestore.doc(`moderation_queue/${reportId}`);
      transaction.set(queueRef, {
        reportId,
        listingId: report.listingId,
        reporterId: report.reporterId,
        reason: report.reason,
        status: "open",
        createdAt: FieldValue.serverTimestamp(),
      });

      if (typeof report.reporterId === "string") {
        const reporterRef = firestore.doc(`users/${report.reporterId}`);
        transaction.set(
          reporterRef,
          {
            reportCount: FieldValue.increment(1),
            reportCountUpdatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
    });
  },
);

exports.moderateListing = onCall(async (request) => {
  if (request.auth?.token?.admin !== true) {
    throw new HttpsError("permission-denied", "Admin access is required.");
  }

  const listingId =
    typeof request.data?.listingId === "string"
      ? request.data.listingId
      : "";
  const action = request.data?.action;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(listingId)) {
    throw new HttpsError("invalid-argument", "A valid listing ID is required.");
  }
  if (action !== "withdraw") {
    throw new HttpsError("invalid-argument", "Unsupported moderation action.");
  }

  await firestore.runTransaction(async (transaction) => {
    const listingRef = firestore.doc(`listings/${listingId}`);
    const listingSnap = await transaction.get(listingRef);
    if (!listingSnap.exists) {
      throw new HttpsError("not-found", "Listing was not found.");
    }
    transaction.update(listingRef, {
      status: "withdrawn",
      moderatedAt: FieldValue.serverTimestamp(),
      moderatedBy: request.auth.uid,
    });
  });

  const reportId =
    typeof request.data?.reportId === "string"
      ? request.data.reportId
      : null;
  if (reportId) {
    await firestore.doc(`moderation_queue/${reportId}`).set(
      {
        status: "resolved",
        resolvedAt: FieldValue.serverTimestamp(),
        resolvedBy: request.auth.uid,
      },
      { merge: true },
    );
  }

  return { listingId, status: "withdrawn" };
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
