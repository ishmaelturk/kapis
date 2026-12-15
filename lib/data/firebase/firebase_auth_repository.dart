import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

import '../../domain/models/user_account.dart';
import '../../domain/repositories/auth_repository.dart';
import '../../domain/services/student_email_domain_validator.dart';

final class FirebaseAuthRepository implements AuthRepository {
  const FirebaseAuthRepository(
    this._auth,
    this._firestore,
    this._studentEmailDomainValidator,
  );

  final FirebaseAuth _auth;
  final FirebaseFirestore _firestore;
  final StudentEmailDomainValidator _studentEmailDomainValidator;

  @override
  Stream<UserAccount?> watchUser() {
    return _auth.userChanges().asyncMap((user) async {
      if (user == null) {
        return null;
      }
      final claims = await user.getIdTokenResult();
      final userDocument = await _firestore
          .collection('users')
          .doc(user.uid)
          .get();
      return UserAccount(
        id: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        verifiedStudent: userDocument.data()?['verifiedStudent'] == true,
        isAdmin: claims.claims?['admin'] == true,
      );
    });
  }

  @override
  Future<UserAccount> createAccount({
    required String email,
    required String password,
  }) async {
    final credential = await _auth.createUserWithEmailAndPassword(
      email: email,
      password: password,
    );
    return _requireAccount(credential.user);
  }

  @override
  Future<UserAccount> signIn({
    required String email,
    required String password,
  }) async {
    final credential = await _auth.signInWithEmailAndPassword(
      email: email,
      password: password,
    );
    return _requireAccount(credential.user);
  }

  @override
  Future<void> signOut() => _auth.signOut();

  @override
  Future<void> sendPasswordResetEmail(String email) {
    return _auth.sendPasswordResetEmail(email: email);
  }

  @override
  Future<void> deleteAccount() async {
    final user = _auth.currentUser;
    if (user == null) {
      throw const AuthenticationRequiredException();
    }
    await user.delete();
  }

  @override
  Future<void> requestStudentEmailVerification() async {
    final user = _auth.currentUser;
    if (user == null) {
      throw const AuthenticationRequiredException();
    }
    if (!_studentEmailDomainValidator.isEligible(user.email ?? '')) {
      throw const StudentEmailNotEligibleException();
    }
    await user.sendEmailVerification();
  }

  @override
  Future<bool> refreshStudentVerification() async {
    final user = _auth.currentUser;
    if (user == null) {
      return false;
    }

    await user.reload();
    final refreshedUser = _auth.currentUser;
    final email = refreshedUser?.email;
    if (refreshedUser == null ||
        !refreshedUser.emailVerified ||
        email == null ||
        !_studentEmailDomainValidator.isEligible(email)) {
      return false;
    }
    final emailDomain = email.substring(email.lastIndexOf('@') + 1);
    await _firestore.collection('users').doc(refreshedUser.uid).set({
      'verifiedStudent': true,
      'verifiedStudentDomain': emailDomain,
      'verifiedAt': FieldValue.serverTimestamp(),
    });
    return true;
  }

  UserAccount _requireAccount(User? user) {
    return _toAccount(user) ??
        (throw StateError('Firebase Auth returned no user.'));
  }

  UserAccount? _toAccount(User? user) {
    if (user == null) {
      return null;
    }
    return UserAccount(
      id: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
    );
  }
}
