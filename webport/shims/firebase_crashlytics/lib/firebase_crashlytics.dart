import 'dart:async';
import 'package:flutter/foundation.dart';

int _rethrown = 0;

class FirebaseCrashlytics {
  FirebaseCrashlytics._();
  static final FirebaseCrashlytics instance = FirebaseCrashlytics._();
  static FirebaseCrashlytics instanceFor({Object? app}) => instance;

  bool get isCrashlyticsCollectionEnabled => false;

  Future<void> recordError(dynamic exception, StackTrace? stack,
      {dynamic reason, Iterable<Object> information = const [], bool? printDetails, bool fatal = false}) async {
    debugPrint('[web] error (not sent to Crashlytics): $exception');
    debugPrint('[web] error stack: ${(stack?.toString() ?? '').split('\n').take(14).join(' | ')}');
  }

  Future<void> recordFlutterError(FlutterErrorDetails flutterErrorDetails, {bool fatal = false}) async {
    debugPrint('[web] Flutter error (not sent to Crashlytics): ${flutterErrorDetails.exceptionAsString()}');
    // minified frames only (main.dart.js:line:col) - mapped back with the private name map
    debugPrint('[web] stack: ${(flutterErrorDetails.stack?.toString() ?? '').split('\n').take(14).join(' | ')}');
    // the app hands errors on without their stack: rethrow the same error once, it keeps its original JS stack
    if ((flutterErrorDetails.stack?.toString() ?? '').isEmpty && _rethrown < 3) { _rethrown++; final e = flutterErrorDetails.exception; scheduleMicrotask(() => throw e); }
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
