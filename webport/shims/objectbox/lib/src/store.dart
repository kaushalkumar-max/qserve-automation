import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flat_buffers/flat_buffers.dart' as fb;

import 'disk.dart';
import 'model.dart';
import 'query.dart';
import 'relations.dart';

enum PutMode { put, insert, update }

enum TxMode { read, write }

class ObjectBoxException implements Exception {
  final String message;
  ObjectBoxException(this.message);
  @override
  String toString() => 'ObjectBoxException: $message';
}

class UniqueViolationException extends ObjectBoxException {
  UniqueViolationException(super.message);
}

class StorageException extends ObjectBoxException {
  final int errorCode;
  StorageException(super.message, [this.errorCode = 0]);
}

class DbFullException extends StorageException {
  DbFullException(super.message, [super.errorCode]);
}

class DbMaxReadersExceededException extends StorageException {
  DbMaxReadersExceededException(super.message, [super.errorCode]);
}

class SchemaException extends ObjectBoxException {
  SchemaException(super.message);
}

/// Records what the generated objectToFB writes, so queries can read property values by vtable slot
/// without FlatBuffers bytes (64-bit ints do not exist in browser JavaScript).
class RecordingBuilder extends fb.Builder {
  final Map<int, Object?> fields = {};
  final List<Object?> _written = [];
  RecordingBuilder() : super(initialSize: 16);

  int _keep(Object? v) {
    _written.add(v);
    return _written.length; // 1-based "offset"
  }

  Object? _get(int? offset) => (offset == null || offset == 0) ? null : _written[offset - 1];

  @override
  void startTable(int numFields) {}
  @override
  int endTable() => 0;
  @override
  void finish(int offset, [String? fileIdentifier]) {}
  @override
  void addBool(int field, bool? value, [Object? def]) => fields[field] = value;
  @override
  void addInt8(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addInt16(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addInt32(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addInt64(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addUint8(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addUint16(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addUint32(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addUint64(int field, int? value, [Object? def]) => fields[field] = value;
  @override
  void addFloat32(int field, double? value, [Object? def]) => fields[field] = value;
  @override
  void addFloat64(int field, double? value, [Object? def]) => fields[field] = value;
  @override
  void addOffset(int field, int? offset) => fields[field] = _get(offset);
  @override
  int writeString(String value, {bool asciiOptimization = false}) => _keep(value);
  @override
  int writeList(List<int> values) => _keep(values.map(_get).toList());
  @override
  int writeListInt8(List<int> values) => _keep(List<int>.from(values));
  @override
  int writeListUint8(List<int> values) => _keep(List<int>.from(values));
  @override
  int writeListInt16(List<int> values) => _keep(List<int>.from(values));
  @override
  int writeListInt32(List<int> values) => _keep(List<int>.from(values));
  @override
  int writeListInt64(List<int> values) => _keep(List<int>.from(values));
  @override
  int writeListFloat32(List<double> values) => _keep(List<double>.from(values));
  @override
  int writeListFloat64(List<double> values) => _keep(List<double>.from(values));
  @override
  int writeListBool(List<bool> values) => _keep(List<bool>.from(values));
}

/// Web stand-in: count-only trace of bulk saves and wipes (no data), to follow the app's local orders.
void obxTrace(String msg) {
  // ignore: avoid_print
  print('[objectbox-web] ' + msg);
}

/// Web stand-in: name the table and operation when something fails inside the stand-in.
R obxGuard<R>(String what, R Function() f) {
  try {
    return f();
  } catch (e) {
    // ignore: avoid_print
    print('[objectbox-web] $what failed: $e');
    rethrow;
  }
}

class _Row<T> {
  final T object;
  Map<int, Object?> fields;
  _Row(this.object, this.fields);
}

class Store {
  static final Map<String, Store> _open = {};
  static Store? lastOpened;

  final ModelDefinition _defs;
  final String directoryPath;
  final bool queriesCaseSensitiveDefault;
  final Map<Type, Box> _boxes = {};
  final Map<Type, Map<int, _Row>> _data = {};
  final Map<Type, int> _nextId = {};
  bool _closed = false;
  // the phone's storage (see disk.dart): what a save touched is written when that save is done
  final bool _disk = QDisk.on;
  final Map<Type, Set<int>> _touched = {};
  int _depth = 0;

  Store(ModelDefinition modelDefinition,
      {String? directory,
      int? maxDBSizeInKB,
      int? maxDataSizeInKB,
      int? fileMode,
      int? maxReaders,
      int? debugFlags,
      bool queriesCaseSensitiveDefault = true,
      String? macosApplicationGroup})
      : _defs = modelDefinition,
        directoryPath = directory ?? 'objectbox',
        queriesCaseSensitiveDefault = queriesCaseSensitiveDefault {
    _open[directoryPath] = this;
    lastOpened = this;
    obxTrace('open store $directoryPath');
    if (_disk) obxGuard('read the saved data of $directoryPath', _restore);
  }

  /// the app was closed and is opened again: every saved record comes back, then the lists that belong to it
  void _restore() {
    final String saved = QDisk.load(directoryPath);
    if (saved.isEmpty) return;
    final Map<String, EntityDefinition> byName = {for (final d in _defs.bindings.values) d.model.name: d};
    final List all = jsonDecode(saved) as List;
    for (final e in all) {
      byName[(e as List)[0]]?.restoreRows(this, e[1] as List);
    }
    for (final e in all) {
      byName[(e as List)[0]]?.relinkRows(this, e[1] as List);
    }
    obxTrace('saved data is back: ${all.map((e) => '${(e as List)[0]} x${(e[1] as List).length}').join(', ')}');
  }

  void touch(Type t, int id) {
    if (!_disk) return;
    (_touched[t] ??= <int>{}).add(id);
    if (_depth == 0) _flush();
  }

  /// one save of the app: everything it touches is written together at its end
  R saving<R>(R Function() f) {
    if (!_disk) return f();
    _depth++;
    try {
      return f();
    } finally {
      if (--_depth == 0) _flush();
    }
  }

  void _flush() {
    if (_touched.isEmpty) return;
    final Map<Type, Set<int>> now = Map.of(_touched);
    _touched.clear();
    now.forEach((t, ids) => _defs.bindings[t]?.saveRows(this, ids));
  }

  factory Store.attach(ModelDefinition modelDefinition, String? directoryPath,
      {bool queriesCaseSensitiveDefault = true}) {
    final s = _open[directoryPath ?? 'objectbox'];
    if (s != null && !s._closed) return s;
    return Store(modelDefinition, directory: directoryPath, queriesCaseSensitiveDefault: queriesCaseSensitiveDefault);
  }

  // the reference IS the store (see `reference` below) - hand back that same store, not whichever opened last
  factory Store.fromReference(ModelDefinition modelDefinition, Object reference,
          {bool queriesCaseSensitiveDefault = true}) =>
      reference is Store ? reference : (lastOpened ?? Store(modelDefinition));

  static bool isOpen(String? directoryPath) {
    final s = _open[directoryPath ?? 'objectbox'];
    return s != null && !s._closed;
  }

  static String get version => '4.3.1-web';
  static String get versionCore => 'web';
  static void removeDbFiles(String directoryPath) => _open.remove(directoryPath);
  static void debugLogs(bool enabled) {}

  Object get reference => this;
  bool isClosed() => _closed;
  void close() {
    obxTrace('close store $directoryPath');
    _closed = true;
    _open.remove(directoryPath);
  }

  EntityDefinition<T> entityDef<T>() => obxGuard('entityDef<$T>', () => _entityDef<T>());

  EntityDefinition<T> _entityDef<T>() {
    final d = _defs.bindings[T];
    if (d == null) throw ArgumentError('$T is not an ObjectBox entity');
    return d as EntityDefinition<T>;
  }

  Box<T> box<T>() => obxGuard('box<$T>', () => (_boxes[T] ??= Box<T>._(this)) as Box<T>);

  int? idOf<T>(T object) => obxGuard('idOf<$T>(${object.runtimeType})', () => _idOf<T>(object));

  int? _idOf<T>(T object) {
    final d = _defs.bindings[T];
    if (d == null) return null;
    return (d as EntityDefinition<T>).getId(object);
  }

  Map<int, _Row> _rows<T>() => _data[T] ??= <int, _Row>{};

  R runInTransaction<R>(TxMode mode, R Function() fn) => saving(fn);

  Future<R> runInTransactionAsync<R, P>(TxMode mode, FutureOr<R> Function(Store, P) callback, P param) async =>
      await callback(this, param);

  Future<R> runAsync<P, R>(FutureOr<R> Function(Store, P) callback, P param) async => await callback(this, param);

  Future<void> awaitQueueCompletion() async {}
  Future<void> awaitQueueSubmitted() async {}
  void awaitAsyncCompletion() {}
  void awaitAsyncSubmitted() {}
  int dbFileSize() => 0;
  Stream<List<Type>> entityChanges() => const Stream.empty();
  Stream<void> watch<EntityT>() => const Stream.empty();
}

class Box<T> {
  final Store _store;
  Box._(this._store);

  EntityDefinition<T> get _def => _store.entityDef<T>();
  Map<int, _Row> get _rows => _store._rows<T>();

  Map<int, Object?> _snapshot(T object) {
    final b = RecordingBuilder();
    obxGuard('record fields ${_def.model.name}', () => _def.objectToFB(object, b));
    return b.fields;
  }

  /// web test build: a few named scalar fields of an object (sizes, ratios, months, sets, flags) for the trace
  String debugDescribe(Object object) {
    final f = _snapshot(object as T);
    const show = ['option', 'size', 'ratio', 'offerMonth', 'sets', 'deleted', 'totalQuantity'];
    return [
      for (final p in _def.model.properties)
        if (show.contains(p.name)) '${p.name}=${f[p.slot]}'
    ].join(',');
  }

  int put(T object, {PutMode mode = PutMode.put}) {
    final id = obxGuard('put ${_def.model.name}', () => _store.saving(() => _put(object, mode)));
    if (_def.model.name == 'OrderItem' && !_bulk) {
      try {
        final rels = _def.toManyRelations(object).values.map((m) => m.debugItems(_store)).join(' | ');
        obxTrace('put OrderItem [${debugDescribe(object as Object)}] relations: $rels');
      } catch (e) {
        obxTrace('put OrderItem (describe failed: $e)');
      }
    }
    if (_def.model.name.contains('Order') && !_bulk) obxTrace('put ${_def.model.name} -> ${_rows.length} rows (store ${_store.directoryPath})');
    return id;
  }
  static bool _bulk = false;

  int _put(T object, PutMode mode) {
    final def = _def;
    for (final r in def.toOneRelations(object)) {
      r.putTargetIfNew(_store);
    }
    var id = def.getId(object) ?? 0;
    if (id == 0) {
      if (mode == PutMode.update) throw ObjectBoxException('object with id 0 cannot be updated');
      final next = (_store._nextId[T] ?? (_rows.isEmpty ? 0 : _rows.keys.reduce((a, b) => a > b ? a : b))) + 1;
      _store._nextId[T] = next;
      id = next;
      def.setId(object, id);
    } else {
      if (mode == PutMode.update && !_rows.containsKey(id)) throw ObjectBoxException('object $id not found');
      if ((_store._nextId[T] ?? 0) < id) _store._nextId[T] = id;
    }
    for (final r in def.toOneRelations(object)) {
      r.attach(_store);
    }
    for (final m in def.toManyRelations(object).values) {
      m.putItems(_store);
      InternalToManyAccess.setRelInfo<T>(m, _store, RelInfo<T>.toMany(0, id));
    }
    _rows[id] = _Row<T>(object, _snapshot(object));
    _store.touch(T, id);
    return id;
  }

  // ---- the phone's storage (disk.dart) ----
  static String _relKey(RelInfo r) => '${r.type.index}:${r.id}';

  void saveRows(Iterable<int> ids) {
    final def = _def;
    final List out = [];
    for (final id in ids) {
      final row = _rows[id];
      if (row == null) continue;
      final List flat = [];
      row.fields.forEach((slot, v) {
        if (v != null) flat..add(slot)..add(v);
      });
      final Map<String, List<int>> rels = {};
      def.toManyRelations(row.object as T).forEach((r, m) => rels[_relKey(r)] = m.itemIds(_store));
      out.add(rels.isEmpty ? [id, flat] : [id, flat, rels]);
    }
    if (out.isNotEmpty) QDisk.put(_store.directoryPath, def.model.name, jsonEncode(out));
  }

  void restoreRows(List rows) {
    final def = _def;
    for (final r in rows) {
      final int id = ((r as List)[0] as num).toInt();
      final List flat = r[1] as List;
      final Map<int, Object?> fields = {for (var i = 0; i + 1 < flat.length; i += 2) (flat[i] as num).toInt(): flat[i + 1]};
      fb.BufferContext.next = fields;
      final T object = def.objectFromFB(_store, ByteData(0));
      fb.BufferContext.next = null;
      def.setId(object, id);
      _rows[id] = _Row<T>(object, fields);
      if ((_store._nextId[T] ?? 0) < id) _store._nextId[T] = id;
    }
  }

  void relinkRows(List rows) {
    final def = _def;
    for (final r in rows) {
      if ((r as List).length < 3) continue;
      final row = _rows[(r[0] as num).toInt()];
      if (row == null) continue;
      final Map rels = r[2] as Map;
      def.toManyRelations(row.object as T).forEach((rel, m) {
        final Object? ids = rels[_relKey(rel)];
        if (ids is List) m.restoreItems(_store, [for (final i in ids) (i as num).toInt()]);
      });
    }
  }

  Future<int> putAsync(T object, {PutMode mode = PutMode.put}) async => put(object, mode: mode);
  Future<T> putAndGetAsync(T object, {PutMode mode = PutMode.put}) async {
    put(object, mode: mode);
    return object;
  }

  int putQueued(T object, {PutMode mode = PutMode.put}) => put(object, mode: mode);

  List<int> putMany(List<T> objects, {PutMode mode = PutMode.put}) {
    _bulk = true;
    final List<int> ids;
    try { ids = _store.saving(() => [for (final o in objects) put(o, mode: mode)]); } finally { _bulk = false; }
    obxTrace('putMany ${_def.model.name} x${objects.length} -> ${_rows.length} rows (store ${_store.directoryPath})');
    return ids;
  }

  Future<List<int>> putManyAsync(List<T> objects, {PutMode mode = PutMode.put}) async =>
      putMany(objects, mode: mode);
  Future<List<T>> putAndGetManyAsync(List<T> objects, {PutMode mode = PutMode.put}) async {
    putMany(objects, mode: mode);
    return objects;
  }

  T? get(int id) => obxGuard('get ${_def.model.name}', () => _rows[id]?.object as T?);
  Future<T?> getAsync(int id) async => get(id);
  List<T?> getMany(List<int> ids, {bool growableResult = false}) => [for (final id in ids) get(id)];
  Future<List<T?>> getManyAsync(List<int> ids, {bool growableResult = false}) async => getMany(ids);
  List<T> getAll() {
    final ids = _rows.keys.toList()..sort();
    return obxGuard('getAll ${_def.model.name}', () => [for (final id in ids) _rows[id]!.object as T]);
  }

  Future<List<T>> getAllAsync() async => getAll();

  bool contains(int id) => _rows.containsKey(id);
  bool containsMany(List<int> ids) => ids.every(_rows.containsKey);
  int count({int limit = 0}) => limit > 0 && _rows.length > limit ? limit : _rows.length;
  bool isEmpty() => _rows.isEmpty;

  bool remove(int id) {
    final bool had = _rows.remove(id) != null;
    if (had && _store._disk) QDisk.remove(_store.directoryPath, _def.model.name, id);
    return had;
  }
  Future<bool> removeAsync(int id) async => remove(id);
  int removeMany(List<int> ids) => ids.where(remove).length;
  Future<int> removeManyAsync(List<int> ids) async => removeMany(ids);
  int removeAll() {
    final n = _rows.length;
    _rows.clear();
    if (_store._disk) QDisk.clear(_store.directoryPath, _def.model.name);
    obxTrace('removeAll ${_def.model.name}: $n rows cleared (store ${_store.directoryPath})');
    return n;
  }

  Future<int> removeAllAsync() async => removeAll();

  QueryBuilder<T> query([Condition<T>? qc]) => QueryBuilder<T>(this, qc);

  // used by the query engine
  Iterable<MapEntry<int, Map<int, Object?>>> rowFields() =>
      _rows.entries.map((e) => MapEntry(e.key, e.value.fields));
  T objectAt(int id) => obxGuard('read ${_def.model.name}', () => _rows[id]!.object as T);
  String get entityName => _def.model.name;
  List<ModelProperty> get modelProps => _def.model.properties;
  bool get caseSensitiveDefault => _store.queriesCaseSensitiveDefault;
}
