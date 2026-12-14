import 'package:flutter/foundation.dart';

class FirebaseCrashlytics {
  FirebaseCrashlytics._();
  static final FirebaseCrashlytics instance = FirebaseCrashlytics._();
  static FirebaseCrashlytics instanceFor({Object? app}) => instance;

  bool get isCrashlyticsCollectionEnabled => false;

  Future<void> recordError(dynamic exception, StackTrace? stack,
      {dynamic reason, Iterable<Object> information = const [], bool? printDetails, bool fatal = false}) async {
    debugPrint('[web] error (not sent to Crashlytics): $exception');
  }

  Future<void> recordFlutterError(FlutterErrorDetails flutterErrorDetails, {bool fatal = false}) async {
    debugPrint('[web] Flutter error (not sent to Crashlytics): ${flutterErrorDetails.exceptionAsString()}');
    // minified frames only (main.dart.js:line:col) - mapped back with the private name map
    debugPrint('[web] stack: ${(flutterErrorDetails.stack?.toString() ?? '').split('\n').take(14).join(' | ')}');
  }

  Future<void> recordFlutterFatalError(FlutterErrorDetails flutterErrorDetails) =>
      recordFlutterError(flutterErrorDetails, fatal: true);

  Future<void> log(String message) async {}
  Future<void> setCustomKey(String key, Object value) async {}
  Future<void> setUserIdentifier(String identifier) async {}
  Future<void> setCrashlyticsCollectionEnabled(bool enabled) async {}
  Future<bool> checkForUnsentReports() async => false;
  Future<void> sendUnsentReports() async {}
  Future<void> deleteUnsentReports() async {}
  Future<bool> didCrashOnPreviousExecution() async => false;
  void crash() {}
}
