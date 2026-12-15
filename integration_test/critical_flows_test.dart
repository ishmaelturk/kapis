import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:kapis/data/firebase/firebase_auth_repository.dart';
import 'package:kapis/application/listing_providers.dart';
import 'package:kapis/data/firebase/firebase_listing_repository.dart';
import 'package:kapis/data/firebase/firebase_listing_report_repository.dart';
import 'package:kapis/domain/models/handover_qr_payload.dart';
import 'package:kapis/domain/models/listing.dart';
import 'package:kapis/domain/models/pickup_coordinates.dart';
import 'package:kapis/domain/models/user_account.dart';
import 'package:kapis/domain/repositories/handover_repository.dart';
import 'package:kapis/domain/repositories/listing_report_repository.dart';
import 'package:kapis/domain/services/student_email_domain_validator.dart';
import 'package:kapis/features/admin/presentation/admin_screen.dart';
import 'package:kapis/features/auth/presentation/auth_screen.dart';
import 'package:kapis/features/listings/presentation/listing_discovery_screen.dart';
import 'package:kapis/firebase/firebase_providers.dart';
import 'package:material_ui/material_ui.dart';

import 'emulator_firebase_client.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('FirebaseListingRepository reads from the Firestore emulator', (
    tester,
  ) async {
    late EmulatorFirebaseClient firebase;
    addTearDown(() => firebase.dispose());

    firebase = await EmulatorFirebaseClient.create();
    final repository = FirebaseListingRepository(
      firebase.firestore,
      firebase.auth,
    );
    final availableListings = await repository.watchAvailable().first.timeout(
      const Duration(seconds: 15),
    );

    expect(
      availableListings.map((listing) => listing.id),
      contains('integration-public-listing'),
    );
    expect(availableListings.single.title, 'Emulator fixture table');
  });

  testWidgets(
    'FirebaseAuthRepository writes and reads student verification from Firestore',
    (tester) async {
      final firebase = await EmulatorFirebaseClient.create();
      addTearDown(firebase.dispose);
      await firebase.auth.signInWithEmailAndPassword(
        email: 'student@kapis.test',
        password: 'kapis-emulator-only-password',
      );
      final repository = FirebaseAuthRepository(
        firebase.auth,
        firebase.firestore,
        StudentEmailDomainValidator(approvedDomains: const ['kapis.test']),
      );

      expect(await repository.refreshStudentVerification(), isTrue);
      final account = await repository.watchUser().first.timeout(
        const Duration(seconds: 15),
      );

      expect(account?.verifiedStudent, isTrue);
    },
  );

  testWidgets(
    'FirebaseListingReportRepository writes one deterministic report document',
    (tester) async {
      final firebase = await EmulatorFirebaseClient.create();
      addTearDown(firebase.dispose);
      await firebase.auth.signInWithEmailAndPassword(
        email: 'receiver@kapis.test',
        password: 'kapis-emulator-only-password',
      );
      final repository = FirebaseListingReportRepository(
        firebase.firestore,
        firebase.auth,
      );

      await repository.reportListing(
        listingId: 'integration-public-listing',
        reason: ListingReportReason.spam,
      );
      await firebase.auth.signOut();
      await firebase.auth.signInWithEmailAndPassword(
        email: 'admin@kapis.test',
        password: 'kapis-emulator-only-password',
      );
      final report = await firebase.firestore
          .collection('reports')
          .doc('integration-public-listing_integration-receiver')
          .get();

      expect(report.exists, isTrue);
      expect(report.data()?['reason'], 'spam');
    },
  );

  testWidgets(
    'signed-out discovery browses real listings, opens the map, and gates actions',
    (tester) async {
      final firebase = await EmulatorFirebaseClient.create();
      addTearDown(firebase.dispose);
      await firebase.auth.signOut();
      final repository = FirebaseListingRepository(
        firebase.firestore,
        firebase.auth,
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authStateProvider.overrideWith((ref) => Stream.value(null)),
            availableListingsProvider(null)
                .overrideWith((ref) => repository.watchAvailable()),
            myListingsProvider.overrideWith(
              (ref) => Stream.value(const <Listing>[]),
            ),
          ],
          child: const MaterialApp(home: ListingDiscoveryScreen()),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Emulator fixture table'), findsOneWidget);

      await tester.tap(find.text('Haritada gör'));
      await tester.pump(const Duration(seconds: 2));
      expect(find.text('Yaklaşık teslim bölgeleri'), findsOneWidget);
      await tester.tap(find.byIcon(Icons.arrow_back));
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Ayırt ve teslim al'));
      await tester.tap(find.text('Ayırt ve teslim al'));
      await tester.pumpAndSettle();
      expect(find.byType(AuthScreen), findsOneWidget);
      await tester.tap(find.byIcon(Icons.arrow_back));
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('İlanı bildir'));
      await tester.tap(find.text('İlanı bildir'));
      await tester.pumpAndSettle();
      expect(find.byType(AuthScreen), findsOneWidget);
    },
  );

  testWidgets(
    'verified student account can receive and see an available listing',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authStateProvider.overrideWith(
              (ref) => Stream.value(
                const UserAccount(
                  id: 'student-1',
                  email: 'student@uni.example.edu',
                  emailVerified: true,
                  verifiedStudent: true,
                ),
              ),
            ),
            availableListingsProvider(null)
                .overrideWith((ref) => Stream.value([_listing()])),
          ],
          child: const MaterialApp(home: ListingDiscoveryScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Masa'), findsOneWidget);
    },
  );

  testWidgets('listing reappears in discovery after reservation expires', (
    tester,
  ) async {
    final listings = StreamController<List<Listing>>();
    addTearDown(listings.close);
    listings.add(const []);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            (ref) => Stream.value(_account('receiver-1')),
          ),
          availableListingsProvider(null)
              .overrideWith((ref) => listings.stream),
          handoverRepositoryProvider.overrideWith(
            (ref) async => _FakeHandoverRepository(),
          ),
        ],
        child: const MaterialApp(home: ListingDiscoveryScreen()),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Masa'), findsNothing);

    listings.add([_listing()]);
    await tester.pumpAndSettle();
    expect(find.text('Masa'), findsOneWidget);
  });

  testWidgets('reported listing passes its reason to the repository', (
    tester,
  ) async {
    final reports = _FakeListingReportRepository();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            (ref) => Stream.value(_account('reporter-1')),
          ),
          availableListingsProvider(null)
              .overrideWith((ref) => Stream.value([_listing()])),
          listingReportRepositoryProvider.overrideWith((ref) async => reports),
        ],
        child: const MaterialApp(home: ListingDiscoveryScreen()),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('İlanı bildir'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Spam veya yanıltıcı ilan'));
    await tester.pumpAndSettle();

    expect(reports.reportEntry, isNotNull);
    expect(reports.reportEntry!['listingId'], 'listing-1');
    expect(reports.reportEntry!['reason'], 'spam');
  });

  testWidgets('admin screen withdraws a reported listing directly', (
    tester,
  ) async {
    final firebase = await EmulatorFirebaseClient.create();
    addTearDown(firebase.dispose);
    await firebase.auth.signInWithEmailAndPassword(
      email: 'student@kapis.test',
      password: 'kapis-emulator-only-password',
    );
    await FirebaseListingReportRepository(
      firebase.firestore,
      firebase.auth,
    ).reportListing(
      listingId: 'integration-public-listing',
      reason: ListingReportReason.unsafe,
    );
    await firebase.auth.signOut();
    await firebase.auth.signInWithEmailAndPassword(
      email: 'admin@kapis.test',
      password: 'kapis-emulator-only-password',
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          firebaseAuthProvider.overrideWith((ref) async => firebase.auth),
          firestoreProvider.overrideWith((ref) async => firebase.firestore),
        ],
        child: const MaterialApp(home: AdminScreen()),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      find.text('İlan: integration-public-listing'),
      findsAtLeastNWidgets(1),
    );

    await tester.tap(find.text('İlanı kaldır').first);
    await tester.pumpAndSettle();
    final listing = await firebase.firestore
        .collection('listings')
        .doc('integration-public-listing')
        .get();
    expect(listing.data()?['status'], 'withdrawn');
  });
}

UserAccount _account(String id) {
  return UserAccount(id: id, email: '$id@example.com', emailVerified: true);
}

Listing _listing() {
  return Listing(
    id: 'listing-1',
    title: 'Masa',
    description: 'Sağlam masa',
    pickupArea: 'Kadıköy',
    category: ListingCategory.tablesAndDesks,
    condition: ItemCondition.good,
    tags: const [],
    approximateMapCoordinates: PickupCoordinates(latitude: 41, longitude: 29),
    createdAt: DateTime.utc(2025),
  );
}

final class _FakeListingReportRepository implements ListingReportRepository {
  Map<String, dynamic>? reportEntry;

  @override
  Future<void> reportListing({
    required String listingId,
    required ListingReportReason reason,
  }) async {
    reportEntry = {
      'listingId': listingId,
      'reporterId': 'reporter-1',
      'reason': reason.name,
    };
  }
}

final class _FakeHandoverRepository implements HandoverRepository {
  @override
  Future<void> cancelReservation(String listingId) async {}

  @override
  Future<void> confirmHandover(HandoverQrPayload payload) async {}

  @override
  Future<PickupCoordinates> getPickupCoordinates(String listingId) async {
    return PickupCoordinates(latitude: 41.001, longitude: 29.001);
  }

  @override
  Future<HandoverQrPayload> issueHandoverCode(String listingId) async {
    throw UnimplementedError();
  }

  @override
  Future<void> releaseReservation(
    String listingId, {
    bool withdraw = false,
  }) async {}

  @override
  Future<void> reserveListing(String listingId) async {}

  @override
  Stream<List<Listing>> watchMyReservations() => Stream.value(const []);

  @override
  Stream<ListingStatus?> watchListingStatus(String listingId) =>
      Stream.value(ListingStatus.available);
}
