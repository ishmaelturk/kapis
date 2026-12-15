const { deleteApp, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const projectId = 'demo-kapis';
const testPassword = 'kapis-emulator-only-password';
const users = [
  {
    uid: 'integration-student',
    email: 'student@kapis.test',
    claims: {},
  },
  {
    uid: 'integration-receiver',
    email: 'receiver@kapis.test',
    claims: {},
  },
  {
    uid: 'integration-admin',
    email: 'admin@kapis.test',
    claims: { admin: true },
  },
];

async function seed() {
  if (
    !process.env.FIRESTORE_EMULATOR_HOST ||
    !process.env.FIREBASE_AUTH_EMULATOR_HOST
  ) {
    throw new Error(
      'Integration fixtures can only be seeded when Auth and Firestore emulators are running.',
    );
  }

  const app = initializeApp({ projectId });
  try {
    const auth = getAuth(app);
    for (const user of users) {
      try {
        await auth.getUser(user.uid);
      } catch (error) {
        if (error.code !== 'auth/user-not-found') {
          throw error;
        }
        await auth.createUser({
          uid: user.uid,
          email: user.email,
          password: testPassword,
          emailVerified: true,
        });
      }
      await auth.setCustomUserClaims(user.uid, user.claims);
    }

    const firestore = getFirestore(app);
    await firestore.doc('config/universities').set({
      approvedDomains: ['kapis.test'],
    });
    await firestore.doc('listings/integration-public-listing').set({
      title: 'Emulator fixture table',
      description: 'Public listing fixture for repository integration tests.',
      pickupArea: 'Kadıköy',
      pickupAreaKey: 'kadikoy',
      category: 'tablesAndDesks',
      condition: 'good',
      tags: [],
      imagePaths: [],
      approximateLatitude: 41,
      approximateLongitude: 29,
      status: 'available',
      createdAt: Timestamp.fromDate(new Date('2025-01-01T00:00:00Z')),
    });
  } finally {
    await deleteApp(app);
  }
}

seed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
