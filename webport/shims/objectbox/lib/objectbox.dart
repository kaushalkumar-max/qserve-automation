/// Web stand-in for package:objectbox - same public API the QServe app uses, data kept in memory.
library objectbox;

export 'src/annotations.dart';
export 'src/store.dart' show Store, Box, PutMode, TxMode, ObjectBoxException, UniqueViolationException, StorageException, DbFullException, DbMaxReadersExceededException, SchemaException;
export 'src/query.dart';
export 'src/relations.dart' show ToOne, ToMany;
