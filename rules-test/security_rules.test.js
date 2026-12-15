import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  getDoc,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';

const here = dirname(fileURLToPath(import.meta.url));
const projectId = 'demo-kapis';
const listingId = 'listing-1';
const handoverToken = 'a'.repeat(43);
const reservationSlotIds = ['slot-1', 'slot-2', 'slot-3'];
let testEnv;

const listingData = (_donorId, overrides = {}) => ({
  title: 'Desk',
  description: 'A sturdy desk.',
  pickupArea: 'Kadıköy',
  pickupAreaKey: 'kadikoy',
  category: 'tablesAndDesks',
  condition: 'good',
  tags: ['desk'],
  approximateLatitude: 41,
  approximateLongitude: 29,
  status: 'available',
  createdAt: serverTimestamp(),
  ...overrides,
});

function listingRef(firestore, id = listingId) {
  return doc(firestore, `listings/${id}`);
}

function privateRef(firestore, id, collectionName) {
  return doc(firestore, `listings/${id}/private/${collectionName}`);
}

function reservationSlotRef(firestore, userId, slotId) {
  return doc(
    firestore,
    `users/${userId}/private/reservationSlots/slots/${slotId}`,
  );
}

function userListingRef(firestore, userId, id) {
  return doc(firestore, `users/${userId}/private/listings/items/${id}`);
}

async function createListing(
  firestore,
  id = listingId,
  donorId = 'donor-1',
  overrides = {},
) {
  const batch = writeBatch(firestore);
  batch.set(listingRef(firestore, id), listingData(donorId, overrides));
  batch.set(privateRef(firestore, id, 'owner'), { donorId });
  batch.set(userListingRef(firestore, donorId, id), {
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

async function createListingTransaction(firestore, id, donorId, overrides = {}) {
  const publicListing = listingRef(firestore, id);
  const owner = privateRef(firestore, id, 'owner');
  const pickup = privateRef(firestore, id, 'pickup');
  const userListing = userListingRef(firestore, donorId, id);
  await runTransaction(firestore, async (transaction) => {
    const existing = await transaction.get(publicListing);
    assert.equal(existing.exists(), false);
    transaction.set(
      publicListing,
      listingData(donorId, {
        title: `Listing ${id}`,
        ...overrides,
      }),
    );
    transaction.set(owner, { donorId });
    transaction.set(pickup, { latitude: 41, longitude: 29 });
    transaction.set(userListing, { createdAt: serverTimestamp() });
  });
}

async function seedListing(
  id = listingId,
  donorId = 'donor-1',
  status = 'available',
) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    await setDoc(doc(firestore, `listings/${id}`), {
      ...listingData(donorId, { status, createdAt: Timestamp.now() }),
    });
    await setDoc(privateRef(firestore, id, 'owner'), { donorId });
    await setDoc(userListingRef(firestore, donorId, id), {
      createdAt: Timestamp.now(),
    });
  });
}

async function seedPickupAndReservation(
  id,
  donorId,
  receiverId,
  {
    expiresAt = Timestamp.fromMillis(Date.now() + 47 * 60 * 60 * 1000),
    slotId = 'slot-1',
  } = {},
) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    await setDoc(doc(firestore, `listings/${id}/private/pickup`), {
      latitude: 41.001,
      longitude: 29.001,
    });
    await setDoc(doc(firestore, `listings/${id}/private/reservation`), {
      receiverId,
      createdAt: Timestamp.now(),
      expiresAt,
      slotId,
    });
    await setDoc(reservationSlotRef(firestore, receiverId, slotId), {
      listingId: id,
    });
    await updateDoc(doc(firestore, `listings/${id}`), { status: 'reserved' });
  });
}

async function seedHandover(id, token = handoverToken) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), `listings/${id}/private/handover`), {
      token,
      createdAt: Timestamp.now(),
    });
  });
}

async function reserve(id, receiverId, slotId = 'slot-1') {
  const firestore = testEnv.authenticatedContext(receiverId).firestore();
  const batch = writeBatch(firestore);
  batch.update(listingRef(firestore, id), { status: 'reserved' });
  batch.set(privateRef(firestore, id, 'reservation'), {
    receiverId,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + 47 * 60 * 60 * 1000),
    slotId,
  });
  batch.set(reservationSlotRef(firestore, receiverId, slotId), {
    listingId: id,
  });
  return batch.commit();
}

async function releaseReservation(id, userId, status = 'available') {
  const firestore = testEnv.authenticatedContext(userId).firestore();
  const snapshot = await getDoc(privateRef(firestore, id, 'reservation'));
  const reservation = snapshot.data();
  const batch = writeBatch(firestore);
  batch.update(listingRef(firestore, id), { status });
  batch.delete(privateRef(firestore, id, 'reservation'));
  if (reservation?.receiverId && reservation.slotId) {
    batch.delete(
      reservationSlotRef(firestore, reservation.receiverId, reservation.slotId),
    );
  }
  return batch.commit();
}

async function confirmHandover(id, userId, token) {
  const firestore = testEnv.authenticatedContext(userId).firestore();
  const batch = writeBatch(firestore);
  batch.update(listingRef(firestore, id), { status: 'handedOver' });
  batch.update(privateRef(firestore, id, 'reservation'), {
    handoverToken: token,
    confirmedAt: serverTimestamp(),
  });
  batch.delete(reservationSlotRef(firestore, userId, 'slot-1'));
  return batch.commit();
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: {
      rules: await readFile(resolve(here, '../firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
    storage: {
      rules: await readFile(resolve(here, '../storage.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 9199,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
});

after(async () => {
  await testEnv?.cleanup();
});

describe('Firestore listing rules', () => {
  it('accepts a valid listing created by its donor', async () => {
    const firestore = testEnv.authenticatedContext('donor-1').firestore();
    await assertSucceeds(createListing(firestore));
  });

  it('lets multiple donors and verified students publish and search their listings', async () => {
    const accounts = [
      { uid: 'donor-a', claims: {} },
      { uid: 'student-a', claims: { verifiedStudent: true } },
      { uid: 'student-b', claims: { verifiedStudent: true } },
    ];

    for (const account of accounts) {
      const firestore = testEnv
        .authenticatedContext(account.uid, account.claims)
        .firestore();
      await assertSucceeds(
        createListingTransaction(firestore, `${account.uid}-kadikoy`, account.uid, {
          pickupArea: 'Kadıköy',
          pickupAreaKey: 'kadikoy',
        }),
      );
      await assertSucceeds(
        createListingTransaction(firestore, `${account.uid}-uskudar`, account.uid, {
          pickupArea: 'Üsküdar',
          pickupAreaKey: 'uskudar',
        }),
      );
      const ownedListings = await assertSucceeds(
        getDocs(collection(firestore, `users/${account.uid}/private/listings/items`)),
      );
      assert.equal(ownedListings.size, 2);
    }

    const guest = testEnv.unauthenticatedContext().firestore();
    const allListings = await assertSucceeds(
      getDocs(
        query(
          collection(guest, 'listings'),
          where('status', '==', 'available'),
          orderBy('createdAt', 'desc'),
          limit(30),
        ),
      ),
    );
    const kadikoyListings = await assertSucceeds(
      getDocs(
        query(
          collection(guest, 'listings'),
          where('status', '==', 'available'),
          where('pickupAreaKey', '==', 'kadikoy'),
          orderBy('createdAt', 'desc'),
          limit(30),
        ),
      ),
    );

    assert.equal(allListings.size, 6);
    assert.equal(kadikoyListings.size, 3);
    assert.ok(allListings.docs.every((listing) => !('donorId' in listing.data())));
  });

  it('allows guests to read public listings without exposing donor IDs', async () => {
    await seedListing();
    const guest = testEnv.unauthenticatedContext().firestore();
    const signedIn = testEnv.authenticatedContext('receiver-1').firestore();

    const publicListing = await assertSucceeds(getDoc(listingRef(guest)));
    const publicData = publicListing.data();
    assert.equal(publicData?.status, 'available');
    assert.equal(publicData?.donorId, undefined);
    assert.equal(publicData?.pickupCoordinates, undefined);
    assert.equal(publicData?.latitude, undefined);
    assert.equal(publicData?.longitude, undefined);
    assert.ok(typeof publicData?.approximateLatitude === 'number');
    assert.ok(typeof publicData?.approximateLongitude === 'number');
    const availableListings = await assertSucceeds(
      getDocs(
        query(
          collection(guest, 'listings'),
          where('status', '==', 'available'),
        ),
      ),
    );
    assert.equal(availableListings.size, 1);
    await assertSucceeds(getDoc(listingRef(signedIn)));
    await assertFails(getDoc(privateRef(guest, listingId, 'owner')));
    const donor = testEnv.authenticatedContext('donor-1').firestore();
    const stranger = testEnv.authenticatedContext('stranger').firestore();
    await assertSucceeds(getDoc(privateRef(donor, listingId, 'owner')));
    await assertFails(getDoc(privateRef(stranger, listingId, 'owner')));
    await assertFails(getDoc(userListingRef(stranger, 'donor-1', listingId)));
    await assertSucceeds(getDoc(userListingRef(donor, 'donor-1', listingId)));
  });

  it('denies guests every private, user, report, and config read', async () => {
    await seedListing();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const firestore = context.firestore();
      await setDoc(privateRef(firestore, listingId, 'pickup'), {
        latitude: 41.001,
        longitude: 29.001,
      });
      await setDoc(privateRef(firestore, listingId, 'reservation'), {
        receiverId: 'receiver-1',
        createdAt: Timestamp.now(),
        expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
        slotId: 'slot-1',
      });
      await setDoc(privateRef(firestore, listingId, 'handover'), {
        token: handoverToken,
        createdAt: Timestamp.now(),
      });
      await setDoc(reservationSlotRef(firestore, 'receiver-1', 'slot-1'), {
        listingId,
      });
      await setDoc(doc(firestore, 'users/receiver-1'), {
        verifiedStudent: true,
      });
      await setDoc(userListingRef(firestore, 'receiver-1', listingId), {
        createdAt: Timestamp.now(),
      });
      await setDoc(doc(firestore, 'reports/report-1'), {
        listingId,
        reporterId: 'receiver-1',
        reason: 'spam',
        createdAt: Timestamp.now(),
      });
      await setDoc(doc(firestore, 'config/universities'), {
        approvedDomains: ['university.example'],
      });
    });

    const guest = testEnv.unauthenticatedContext().firestore();
    const listingPrivateDocuments = [
      privateRef(guest, listingId, 'owner'),
      privateRef(guest, listingId, 'pickup'),
      privateRef(guest, listingId, 'reservation'),
      privateRef(guest, listingId, 'handover'),
      reservationSlotRef(guest, 'receiver-1', 'slot-1'),
      userListingRef(guest, 'receiver-1', listingId),
    ];
    for (const reference of listingPrivateDocuments) {
      await assertFails(getDoc(reference));
    }

    await assertFails(getDoc(doc(guest, 'users/receiver-1')));
    await assertFails(getDoc(doc(guest, 'reports/report-1')));
    await assertFails(getDocs(collection(guest, 'reports')));
    await assertFails(getDoc(doc(guest, 'config/universities')));
    await assertFails(getDocs(collection(guest, 'config')));
  });

  it('accepts one valid image path and rejects malformed image paths', async () => {
    const firestore = testEnv.authenticatedContext('donor-1').firestore();
    await assertSucceeds(
      createListing(firestore, 'with-image', 'donor-1', {
        imagePaths: ['listing-images/with-image/primary'],
      }),
    );
    await assertSucceeds(
      updateDoc(
        listingRef(firestore, 'with-image'),
        { imagePaths: ['listing-images/with-image/primary'] },
      ),
    );
    await assertFails(
      createListing(firestore, 'bad-image', 'donor-1', {
        imagePaths: ['https://example.com/image.jpg'],
      }),
    );
    await assertFails(
      createListing(firestore, 'many-images', 'donor-1', {
        imagePaths: [
          'listing-images/many-images/first',
          'listing-images/many-images/second',
        ],
      }),
    );
  });

  it('requires normalized keys for new listings but lets legacy listings be withdrawn', async () => {
    const donorDb = testEnv.authenticatedContext('donor-1').firestore();
    await assertFails(
      createListing(donorDb, 'missing-area-key', 'donor-1', {
        pickupAreaKey: null,
      }),
    );

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const legacy = listingData('donor-1', {
        createdAt: Timestamp.now(),
      });
      delete legacy.pickupAreaKey;
      await setDoc(
        doc(context.firestore(), 'listings/legacy-listing'),
        legacy,
      );
      await setDoc(
        privateRef(context.firestore(), 'legacy-listing', 'owner'),
        { donorId: 'donor-1' },
      );
      await setDoc(
        userListingRef(context.firestore(), 'donor-1', 'legacy-listing'),
        { createdAt: Timestamp.now() },
      );
    });
    await assertSucceeds(
      updateDoc(listingRef(donorDb, 'legacy-listing'), {
        status: 'withdrawn',
      }),
    );
  });

  it('rejects attempts to attach another account as the private owner', async () => {
    const firestore = testEnv.authenticatedContext('donor-1').firestore();
    await assertFails(
      createListing(firestore, listingId, 'another-donor'),
    );
  });

  it('lets a user report once and lets only admins read reports', async () => {
    const donorDb = testEnv.authenticatedContext('donor-1').firestore();
    await assertSucceeds(createListing(donorDb));
    const reporterDb = testEnv.authenticatedContext('reporter-1').firestore();
    const report = doc(reporterDb, `reports/${listingId}_reporter-1`);
    await assertSucceeds(
      setDoc(report, {
        listingId,
        reporterId: 'reporter-1',
        reason: 'spam',
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(report, {
        listingId,
        reporterId: 'reporter-1',
        reason: 'spam',
        createdAt: serverTimestamp(),
      }),
    );
    const adminDb = testEnv
      .authenticatedContext('admin-1', { admin: true })
      .firestore();
    await assertSucceeds(getDoc(doc(adminDb, `reports/${listingId}_reporter-1`)));
    const adminReports = await assertSucceeds(
      getDocs(collection(adminDb, 'reports')),
    );
    assert.equal(adminReports.size, 1);
    await assertFails(getDoc(report));
    await assertFails(getDocs(collection(reporterDb, 'reports')));
    await assertFails(updateDoc(report, { reason: 'other' }));
    await assertFails(
      setDoc(doc(reporterDb, `reports/${listingId}_forged`), {
        listingId,
        reporterId: 'someone-else',
        reason: 'spam',
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(
        doc(
          testEnv.unauthenticatedContext().firestore(),
          `reports/${listingId}_guest`,
        ),
        {
          listingId,
          reporterId: 'guest',
          reason: 'spam',
          createdAt: serverTimestamp(),
        },
      ),
    );
  });

  it('lets admins atomically withdraw listings and clear reservation data', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');
    await seedHandover(listingId);

    const adminDb = testEnv
      .authenticatedContext('admin-1', { admin: true })
      .firestore();
    await assertSucceeds(getDoc(privateRef(adminDb, listingId, 'reservation')));
    await assertSucceeds(
      getDoc(reservationSlotRef(adminDb, 'receiver-1', 'slot-1')),
    );

    const batch = writeBatch(adminDb);
    batch.update(listingRef(adminDb), { status: 'withdrawn' });
    batch.delete(privateRef(adminDb, listingId, 'reservation'));
    batch.delete(privateRef(adminDb, listingId, 'handover'));
    batch.delete(reservationSlotRef(adminDb, 'receiver-1', 'slot-1'));
    await assertSucceeds(batch.commit());

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const firestore = context.firestore();
      assert.equal((await getDoc(listingRef(firestore))).data()?.status, 'withdrawn');
      assert.equal(
        (await getDoc(privateRef(firestore, listingId, 'reservation'))).exists(),
        false,
      );
      assert.equal(
        (await getDoc(privateRef(firestore, listingId, 'handover'))).exists(),
        false,
      );
      assert.equal(
        (
          await getDoc(
            reservationSlotRef(firestore, 'receiver-1', 'slot-1'),
          )
        ).exists(),
        false,
      );
    });
  });

  it('lets admins withdraw an available listing without reservation documents', async () => {
    await seedListing();
    const adminDb = testEnv
      .authenticatedContext('admin-1', { admin: true })
      .firestore();
    const batch = writeBatch(adminDb);
    batch.update(listingRef(adminDb), { status: 'withdrawn' });
    batch.delete(privateRef(adminDb, listingId, 'handover'));

    await assertSucceeds(batch.commit());
  });

  it('rejects admin withdrawal when an existing reservation is left behind', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');

    const adminDb = testEnv
      .authenticatedContext('admin-1', { admin: true })
      .firestore();
    const batch = writeBatch(adminDb);
    batch.update(listingRef(adminDb), { status: 'withdrawn' });
    await assertFails(batch.commit());

    const reservationDelete = writeBatch(adminDb);
    reservationDelete.delete(privateRef(adminDb, listingId, 'reservation'));
    await assertFails(reservationDelete.commit());
  });

  it('allows only verified students at approved domains to write their badge', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'config/universities'), {
        approvedDomains: ['uni.example.edu', 'mail.uni.example.edu'],
      });
    });

    const verifiedStudentDb = testEnv
      .authenticatedContext('student-1', {
        email: 'student@mail.uni.example.edu',
        email_verified: true,
      })
      .firestore();
    const studentDocument = doc(verifiedStudentDb, 'users/student-1');
    await assertSucceeds(
      setDoc(studentDocument, {
        verifiedStudent: true,
        verifiedStudentDomain: 'mail.uni.example.edu',
        verifiedAt: serverTimestamp(),
      }),
    );
    const studentRead = await assertSucceeds(getDoc(studentDocument));
    assert.equal(studentRead.data()?.verifiedStudent, true);

    const unverifiedDb = testEnv
      .authenticatedContext('unverified-student', {
        email: 'student@uni.example.edu',
        email_verified: false,
      })
      .firestore();
    await assertFails(
      setDoc(doc(unverifiedDb, 'users/unverified-student'), {
        verifiedStudent: true,
        verifiedStudentDomain: 'uni.example.edu',
        verifiedAt: serverTimestamp(),
      }),
    );

    const unapprovedDomainDb = testEnv
      .authenticatedContext('unapproved-student', {
        email: 'student@other.example',
        email_verified: true,
      })
      .firestore();
    await assertFails(
      setDoc(doc(unapprovedDomainDb, 'users/unapproved-student'), {
        verifiedStudent: true,
        verifiedStudentDomain: 'other.example',
        verifiedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(verifiedStudentDb, 'users/student-1'), {
        verifiedStudent: true,
        verifiedStudentDomain: 'uni.example.edu',
        verifiedAt: serverTimestamp(),
      }),
    );

    await assertFails(
      setDoc(doc(verifiedStudentDb, 'users/another-user'), {
        verifiedStudent: true,
        verifiedStudentDomain: 'mail.uni.example.edu',
        verifiedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(studentDocument, {
        verifiedStudent: true,
        verifiedStudentDomain: 'uni.example.edu',
        verifiedAt: serverTimestamp(),
        admin: true,
      }),
    );

    const nonAdminDb = testEnv.authenticatedContext('user-1').firestore();
    await assertFails(getDoc(doc(nonAdminDb, 'users/student-1')));
    await assertFails(getDoc(doc(nonAdminDb, 'reports/listing-1_reporter-1')));
    await assertFails(getDocs(collection(nonAdminDb, 'reports')));

    const adminDb = testEnv
      .authenticatedContext('admin-1', { admin: true })
      .firestore();
    await assertSucceeds(getDocs(collection(adminDb, 'reports')));
  });

  it('rejects extra fields, client timestamps, and invalid enum values', async () => {
    const firestore = testEnv.authenticatedContext('donor-1').firestore();
    await assertFails(
      createListing(firestore, 'extra-field', 'donor-1', {
        internalNote: 'private',
      }),
    );
    await assertFails(
      createListing(firestore, 'public-owner-id', 'donor-1', {
        donorId: 'private-user-id',
      }),
    );
    await assertFails(
      createListing(firestore, 'client-time', 'donor-1', {
        createdAt: Timestamp.now(),
      }),
    );
    await assertFails(
      createListing(firestore, 'bad-enum', 'donor-1', { category: 'unknown' }),
    );
  });

  it('rejects whitespace-only text and malformed tags', async () => {
    const firestore = testEnv.authenticatedContext('donor-1').firestore();
    const invalidListings = [
      { title: '   ' },
      { description: '\t\n' },
      { pickupArea: '  ' },
      { pickupAreaKey: '  ' },
      { tags: ['desk', 42] },
      { tags: ['   '] },
      { tags: ['x'.repeat(33)] },
    ];

    for (const [index, overrides] of invalidListings.entries()) {
      await assertFails(
        createListing(firestore, `invalid-${index}`, 'donor-1', overrides),
      );
    }
  });

  it('allows the donor to edit and withdraw an available listing', async () => {
    const firestore = testEnv.authenticatedContext('donor-1').firestore();
    await assertSucceeds(createListing(firestore));
    await assertSucceeds(
      updateDoc(listingRef(firestore), { title: 'Updated desk' }),
    );
    await assertSucceeds(
      updateDoc(listingRef(firestore), { status: 'withdrawn' }),
    );
  });

  it('rejects a donor edit by another account', async () => {
    await seedListing();
    const firestore = testEnv.authenticatedContext('stranger').firestore();
    await assertFails(updateDoc(listingRef(firestore), { title: 'Changed' }));
  });

  it('rejects reserving your own listing, an already reserved listing, and a second reservation', async () => {
    const donorDb = testEnv.authenticatedContext('donor-1').firestore();
    await assertSucceeds(createListing(donorDb));
    await assertFails(reserve(listingId, 'donor-1'));

    await seedListing('reserved-listing', 'donor-2', 'reserved');
    await seedPickupAndReservation('reserved-listing', 'donor-2', 'receiver-1');
    await assertFails(reserve('reserved-listing', 'receiver-2'));
  });

  it('caps each receiver at three active reservation slots', async () => {
    const receiverId = 'receiver-1';
    for (const [index, slotId] of reservationSlotIds.entries()) {
      const id = `slot-listing-${index}`;
      await seedListing(id, `donor-${index}`);
      await assertSucceeds(reserve(id, receiverId, slotId));
    }

    await seedListing('fourth-slot-listing', 'donor-4');
    await assertFails(reserve('fourth-slot-listing', receiverId, 'slot-1'));
    await assertFails(reserve('fourth-slot-listing', receiverId, 'slot-4'));
  });

  it('lets the receiver cancel an unconfirmed reservation atomically', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');
    await assertSucceeds(releaseReservation(listingId, 'receiver-1'));

    const donorDb = testEnv.authenticatedContext('donor-1').firestore();
    const listing = await getDoc(listingRef(donorDb));
    assert.equal(listing.data()?.status, 'available');
  });

  it('lets the donor release or withdraw an unconfirmed reservation', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');
    await assertSucceeds(
      releaseReservation(listingId, 'donor-1', 'withdrawn'),
    );

    const donorDb = testEnv.authenticatedContext('donor-1').firestore();
    const listing = await getDoc(listingRef(donorDb));
    assert.equal(listing.data()?.status, 'withdrawn');
  });

  it('rejects a stranger cancelling an active reservation', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');
    const firestore = testEnv.authenticatedContext('stranger').firestore();
    const batch = writeBatch(firestore);
    batch.update(listingRef(firestore), { status: 'available' });
    batch.delete(privateRef(firestore, listingId, 'reservation'));
    batch.delete(reservationSlotRef(firestore, 'receiver-1', 'slot-1'));
    await assertFails(batch.commit());
  });

  it('allows an account to release an expired reservation and claim the listing', async () => {
    await seedListing();
    await seedPickupAndReservation(
      listingId,
      'donor-1',
      'receiver-1',
      { expiresAt: Timestamp.fromMillis(Date.now() - 1000) },
    );

    const newReceiverDb = testEnv.authenticatedContext('receiver-2').firestore();
    await assertSucceeds(
      getDoc(privateRef(newReceiverDb, listingId, 'reservation')),
    );
    const release = writeBatch(newReceiverDb);
    release.update(listingRef(newReceiverDb), { status: 'available' });
    release.delete(privateRef(newReceiverDb, listingId, 'reservation'));
    release.delete(reservationSlotRef(newReceiverDb, 'receiver-1', 'slot-1'));
    await assertSucceeds(release.commit());
    await assertSucceeds(reserve(listingId, 'receiver-2'));
  });

  it('limits exact pickup reads to the donor and reserving receiver', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');

    const donorDb = testEnv.authenticatedContext('donor-1').firestore();
    const receiverDb = testEnv.authenticatedContext('receiver-1').firestore();
    const strangerDb = testEnv.authenticatedContext('stranger').firestore();
    const signedOutDb = testEnv.unauthenticatedContext().firestore();
    const path = (firestore) => privateRef(firestore, listingId, 'pickup');

    await assertSucceeds(getDoc(path(donorDb)));
    await assertSucceeds(getDoc(path(receiverDb)));
    await assertFails(getDoc(path(strangerDb)));
    await assertFails(getDoc(path(signedOutDb)));
  });

  it('stops sharing exact pickup coordinates after reservation expiry', async () => {
    await seedListing();
    await seedPickupAndReservation(
      listingId,
      'donor-1',
      'receiver-1',
      { expiresAt: Timestamp.fromMillis(Date.now() - 1000) },
    );
    const receiverDb = testEnv.authenticatedContext('receiver-1').firestore();
    await assertFails(
      getDoc(privateRef(receiverDb, listingId, 'pickup')),
    );
  });

  it('allows only the donor to issue a handover token while reserved', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');
    const donorDb = testEnv.authenticatedContext('donor-1').firestore();
    const strangerDb = testEnv.authenticatedContext('stranger').firestore();

    await assertSucceeds(
      setDoc(privateRef(donorDb, listingId, 'handover'), {
        token: handoverToken,
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(privateRef(strangerDb, listingId, 'handover'), {
        token: handoverToken,
        createdAt: serverTimestamp(),
      }),
    );

    await seedListing('available-listing', 'donor-2');
    const otherDonorDb = testEnv.authenticatedContext('donor-2').firestore();
    await assertFails(
      setDoc(privateRef(otherDonorDb, 'available-listing', 'handover'), {
        token: handoverToken,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('confirms handover only with the issued token and rejects replay', async () => {
    await seedListing();
    await seedPickupAndReservation(listingId, 'donor-1', 'receiver-1');
    await seedHandover(listingId);

    await assertFails(confirmHandover(listingId, 'receiver-1', 'b'.repeat(43)));
    await assertFails(confirmHandover(listingId, 'receiver-2', handoverToken));
    await assertSucceeds(confirmHandover(listingId, 'receiver-1', handoverToken));
    await assertFails(confirmHandover(listingId, 'receiver-1', handoverToken));

    await seedListing('after-handover', 'donor-2');
    await assertSucceeds(reserve('after-handover', 'receiver-1', 'slot-1'));
  });
});

describe('Storage listing image rules', () => {
  async function seedOwnedListing() {
    const firestore = testEnv.authenticatedContext('donor-1').firestore();
    await assertSucceeds(createListing(firestore));
  }

  it('allows an owner to upload a supported image', async () => {
    await seedOwnedListing();
    const storage = testEnv.authenticatedContext('donor-1').storage();
    await assertSucceeds(
      uploadBytes(
        ref(storage, `listing-images/${listingId}/photo.png`),
        Uint8Array.from([1, 2, 3]),
        { contentType: 'image/png' },
      ),
    );
  });

  it('rejects non-owners, oversized uploads, and unsupported MIME types', async () => {
    await seedOwnedListing();
    const strangerStorage = testEnv.authenticatedContext('stranger').storage();
    const ownerStorage = testEnv.authenticatedContext('donor-1').storage();

    await assertFails(
      uploadBytes(
        ref(strangerStorage, `listing-images/${listingId}/photo.png`),
        Uint8Array.from([1, 2, 3]),
        { contentType: 'image/png' },
      ),
    );
    await assertFails(
      uploadBytes(
        ref(ownerStorage, `listing-images/${listingId}/large.png`),
        new Uint8Array(10 * 1024 * 1024 + 1),
        { contentType: 'image/png' },
      ),
    );
    await assertFails(
      uploadBytes(
        ref(ownerStorage, `listing-images/${listingId}/text.txt`),
        Uint8Array.from([1, 2, 3]),
        { contentType: 'text/plain' },
      ),
    );
  });
});
