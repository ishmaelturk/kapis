import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:flutter/foundation.dart';

import '../logging/logger.dart';

final class CrashReporter {
  CrashReporter({this._crashlytics});

  FirebaseCrashlytics? _crashlytics;
  final AppLogger _logger = const AppLogger();

  void enableIfSupported() {
    if (kIsWeb ||
        (defaultTargetPlatform != TargetPlatform.android &&
            defaultTargetPlatform != TargetPlatform.iOS)) {
      return;
    }
    try {
      _crashlytics ??= FirebaseCrashlytics.instance;
    } catch (_) {
      _crashlytics = null;
    }
  }

  Future<void> recordError(
    Object error,
    StackTrace? stackTrace, {
    bool fatal = false,
  }) async {
    _logger.error('Uncaught application error', error, stackTrace);
    final crashlytics = _crashlytics;
    if (crashlytics == null) {
      return;
    }
    await crashlytics.recordError(error, stackTrace, fatal: fatal);
  }
}
