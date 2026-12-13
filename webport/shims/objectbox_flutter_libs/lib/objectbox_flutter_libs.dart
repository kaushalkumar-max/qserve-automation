import 'dart:io' show Directory;

import 'package:path_provider/path_provider.dart' as pp;

Future<void> loadObjectBoxLibraryAndroidCompat() async {}

Future<Directory> defaultStoreDirectory() async => pp.getApplicationDocumentsDirectory();
