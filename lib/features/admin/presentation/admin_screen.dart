import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../firebase/firebase_providers.dart';

class AdminScreen extends ConsumerWidget {
  const AdminScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(firebaseAuthProvider);
    final firestore = ref.watch(firestoreProvider);
    final functions = ref.watch(firebaseFunctionsProvider);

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
              data: (database) => functions.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (error, _) => Center(child: Text('$error')),
                data: (firebaseFunctions) => _QueueView(
                  database: database,
                  functions: firebaseFunctions,
                ),
              ),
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

class _QueueView extends StatelessWidget {
  const _QueueView({required this.database, required this.functions});

  final FirebaseFirestore database;
  final FirebaseFunctions functions;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: database
          .collection('moderation_queue')
          .where('status', isEqualTo: 'open')
          .snapshots(),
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
                onPressed: () => functions
                    .httpsCallable('moderateListing')
                    .call<Map<String, dynamic>>({
                      'listingId': data['listingId'],
                      'reportId': entry.id,
                      'action': 'withdraw',
                    }),
                child: const Text('İlanı kaldır'),
              ),
            );
          },
        );
      },
    );
  }
}
