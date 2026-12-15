import 'package:flutter/foundation.dart';

enum LogLevel { debug, info, warn, error }

final class AppLogger {
  const AppLogger();

  static final LogLevel _minimumLevel = _levelFromEnvironment();

  void debug(String message) => _log(LogLevel.debug, message);
  void info(String message) => _log(LogLevel.info, message);
  void warn(String message) => _log(LogLevel.warn, message);
  void error(String message, [Object? error, StackTrace? stackTrace]) {
    _log(LogLevel.error, message, error, stackTrace);
  }

  void _log(
    LogLevel level,
    String message, [
    Object? error,
    StackTrace? stackTrace,
  ]) {
    if (kReleaseMode && level.index < LogLevel.warn.index) {
      return;
    }
    if (level.index < _minimumLevel.index) {
      return;
    }
    debugPrint('[${level.name.toUpperCase()}] $message');
    if (error != null) {
      debugPrint(error.toString());
    }
    if (stackTrace != null) {
      debugPrint(stackTrace.toString());
    }
  }

  static LogLevel _levelFromEnvironment() {
    const levelName = String.fromEnvironment('KAPIS_LOG_LEVEL');
    return switch (levelName.toLowerCase()) {
      'debug' => LogLevel.debug,
      'info' => LogLevel.info,
      'warn' => LogLevel.warn,
      'error' => LogLevel.error,
      _ => kReleaseMode ? LogLevel.warn : LogLevel.debug,
    };
  }
}
