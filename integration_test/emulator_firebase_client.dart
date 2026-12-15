import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';

final class EmulatorFirebaseClient {
  EmulatorFirebaseClient._(this.app, this.auth, this.firestore);

  static EmulatorFirebaseClient? _shared;

  final FirebaseApp app;
  final FirebaseAuth auth;
  final FirebaseFirestore firestore;

  static Future<EmulatorFirebaseClient> create({
    String host = '127.0.0.1',
  }) async {
    final existing = _shared;
    if (existing != null) {
      return existing;
    }

    final app = await Firebase.initializeApp(
      options: const FirebaseOptions(
        apiKey: 'demo-api-key',
        appId: '1:1234567890:ios:abcdef0123456789',
        messagingSenderId: '1234567890',
        projectId: 'demo-kapis',
      ),
    );
    final auth = FirebaseAuth.instanceFor(app: app);
    await auth.useAuthEmulator(host, 9099, automaticHostMapping: false);

    final firestore = FirebaseFirestore.instanceFor(app: app);
    firestore.settings = const Settings(persistenceEnabled: false);
    firestore.useFirestoreEmulator(host, 8080, automaticHostMapping: false);

    return _shared = EmulatorFirebaseClient._(app, auth, firestore);
  }

  Future<void> dispose() async {
    await auth.signOut();
  }
}
