final class UserAccount {
  const UserAccount({
    required this.id,
    required this.email,
    required this.emailVerified,
    this.verifiedStudent = false,
    this.isAdmin = false,
  });

  final String id;
  final String? email;
  final bool emailVerified;
  final bool verifiedStudent;
  final bool isAdmin;
}
