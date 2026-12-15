import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../application/user_error_message.dart';
import '../../../firebase/firebase_providers.dart';

class AdminScreen extends ConsumerWidget {
  const AdminScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(firebaseAuthProvider);
    final firestore = ref.watch(firestoreProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Moderasyon')),
      body: auth.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => Center(child: Text('$error')),
        data: (firebaseAuth) => FutureBuilder<bool>(
          future: _isAdmin(firebaseAuth),
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              return const Center(child: CircularProgressIndicator());
            }
            if (snapshot.data != true) {
              return const Center(child: Text('Bu sayfaya erişim yetkin yok.'));
            }
            return firestore.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (error, _) => Center(child: Text('$error')),
              data: (database) => _ReportsView(database: database),
            );
          },
        ),
      ),
    );
  }

  static Future<bool> _isAdmin(FirebaseAuth auth) async {
    final user = auth.currentUser;
    if (user == null) {
      return false;
    }
    final result = await user.getIdTokenResult(true);
    return result.claims?['admin'] == true;
  }
}

class _ReportsView extends StatelessWidget {
  const _ReportsView({required this.database});

  final FirebaseFirestore database;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: database.collection('reports').snapshots(),
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Center(child: Text('${snapshot.error}'));
        }
        if (!snapshot.hasData) {
          return const Center(child: CircularProgressIndicator());
        }
        final entries = snapshot.data!.docs;
        if (entries.isEmpty) {
          return const Center(child: Text('Açık şikayet yok.'));
        }
        return ListView.builder(
          itemCount: entries.length,
          itemBuilder: (context, index) {
            final entry = entries[index];
            final data = entry.data();
            return ListTile(
              title: Text('İlan: ${data['listingId'] ?? ''}'),
              subtitle: Text('Sebep: ${data['reason'] ?? 'belirtilmemiş'}'),
              trailing: TextButton(
                onPressed: () async {
                  final listingId = data['listingId'];
                  if (listingId is! String || listingId.isEmpty) {
                    return;
                  }
                  try {
                    await _withdrawListing(database, listingId);
                  } on FirebaseException catch (error) {
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text(userMessageFor(error))),
                      );
                    }
                  }
                },
                child: const Text('İlanı kaldır'),
              ),
            );
          },
        );
      },
    );
  }
}

Future<void> _withdrawListing(
  FirebaseFirestore database,
  String listingId,
) async {
  final listingRef = database.collection('listings').doc(listingId);
  final reservationRef = listingRef.collection('private').doc('reservation');
  final reservationSnapshot = await reservationRef.get();
  final batch = database.batch()..update(listingRef, {'status': 'withdrawn'});

  if (reservationSnapshot.exists) {
    final reservation = reservationSnapshot.data()!;
    batch.delete(reservationRef);
    final receiverId = reservation['receiverId'];
    final slotId = reservation['slotId'];
    if (receiverId is String && slotId is String) {
      final slotRef = database.doc(
        'users/$receiverId/private/reservationSlots/slots/$slotId',
      );
      final slotSnapshot = await slotRef.get();
      if (slotSnapshot.exists &&
          slotSnapshot.data()?['listingId'] == listingId) {
        batch.delete(slotRef);
      }
    }
  }

  batch.delete(listingRef.collection('private').doc('handover'));
  await batch.commit();
}
