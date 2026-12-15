import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kapis/application/listing_providers.dart';
import 'package:kapis/domain/models/listing.dart';
import 'package:kapis/domain/models/pickup_coordinates.dart';
import 'package:kapis/domain/models/user_account.dart';
import 'package:kapis/features/listings/presentation/listing_discovery_screen.dart';
import 'package:kapis/firebase/firebase_providers.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  testWidgets('guest feed shows available listing cards', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            (ref) => Stream.value(
              const UserAccount(
                id: 'receiver-1',
                email: 'receiver@example.com',
                emailVerified: true,
              ),
            ),
          ),
          availableListingsProvider(null)
              .overrideWith((ref) => Stream.value([_listing()])),
          myListingsProvider.overrideWith(
            (ref) => Stream.value(const <Listing>[]),
          ),
        ],
        child: const MaterialApp(home: ListingDiscoveryScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Yakınındaki bağışlar'), findsOneWidget);
    expect(find.text('Masa'), findsOneWidget);
    expect(find.text('Sağlam masa'), findsOneWidget);
  });

  testWidgets('guest feed remains available without authentication', (
    tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith((ref) => Stream.value(null)),
          availableListingsProvider(null)
              .overrideWith((ref) => Stream.value([_listing()])),
        ],
        child: const MaterialApp(home: ListingDiscoveryScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Masa'), findsOneWidget);
  });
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
