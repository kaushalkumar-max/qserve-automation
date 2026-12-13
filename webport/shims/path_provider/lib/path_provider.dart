import 'dart:io' show Directory;

enum StorageDirectory { music, podcasts, ringtones, alarms, notifications, pictures, movies, downloads, dcim, documents }

class MissingPlatformDirectoryException implements Exception {
  final String message;
  final Object? details;
  MissingPlatformDirectoryException(this.message, {this.details});
  @override
  String toString() => 'MissingPlatformDirectoryException($message)';
}

/// A folder that only carries a path: the web build keeps nothing on disk.
class WebDirectory implements Directory {
  @override
  final String path;
  WebDirectory(this.path);
  @override
  Uri get uri => Uri.parse(path);
  @override
  String toString() => "Directory: '$path'";
  @override
  dynamic noSuchMethod(Invocation invocation) {
    final n = invocation.memberName.toString();
    if (n.contains('exists')) return n.contains('Sync') ? true : Future.value(true);
    if (n.contains('create') || n.contains('delete')) {
      return n.contains('Sync') ? null : Future.value(this);
    }
    return super.noSuchMethod(invocation);
  }
}

Future<Directory> getTemporaryDirectory() async => WebDirectory('/web/tmp');
Future<Directory> getApplicationSupportDirectory() async => WebDirectory('/web/support');
Future<Directory> getLibraryDirectory() async => WebDirectory('/web/library');
Future<Directory> getApplicationDocumentsDirectory() async => WebDirectory('/web/documents');
Future<Directory> getApplicationCacheDirectory() async => WebDirectory('/web/cache');
Future<Directory?> getExternalStorageDirectory() async => null;
Future<List<Directory>?> getExternalCacheDirectories() async => null;
Future<List<Directory>?> getExternalStorageDirectories({StorageDirectory? type}) async => null;
Future<Directory?> getDownloadsDirectory() async => WebDirectory('/web/downloads');
