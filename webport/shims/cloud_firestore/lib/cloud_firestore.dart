/// Web stand-in for cloud_firestore used by the QServe web test build.
/// Everything stays in this browser tab's memory: nothing is sent to Firebase.
library cloud_firestore;

import 'dart:async';

export 'package:firebase_core/firebase_core.dart' show FirebaseException;

typedef FromFirestore<T> = T Function(DocumentSnapshot<Map<String, dynamic>> snapshot, SnapshotOptions? options);
typedef ToFirestore<T> = Map<String, Object?> Function(T value, SetOptions? options);

class FirebaseFirestore {
  FirebaseFirestore._();
  static final FirebaseFirestore instance = FirebaseFirestore._();
  static FirebaseFirestore instanceFor({Object? app, String? databaseId, String? databaseURL}) => instance;

  final Map<String, Map<String, dynamic>> _docs = {};
  final Map<String, StreamController<DocumentSnapshot<Map<String, dynamic>>>> _watch = {};
  Settings settings = const Settings();

  CollectionReference<Map<String, dynamic>> collection(String path) => CollectionReference._(this, path);
  DocumentReference<Map<String, dynamic>> doc(String path) => DocumentReference._(this, path);
  Query<Map<String, dynamic>> collectionGroup(String id) => Query._(this, '*/$id', const []);
  WriteBatch batch() => WriteBatch._(this);

  Future<T> runTransaction<T>(Future<T> Function(Transaction transaction) handler,
          {Duration timeout = const Duration(seconds: 30), int maxAttempts = 5}) =>
      handler(Transaction._(this));

  Future<void> enableNetwork() async {}
  Future<void> disableNetwork() async {}
  Future<void> clearPersistence() async {}
  Future<void> terminate() async {}
  Future<void> waitForPendingWrites() async {}
  void useFirestoreEmulator(String host, int port, {bool sslEnabled = false, bool automaticHostMapping = true}) {}

  static Object? _resolve(Object? v) {
    if (v is FieldValue) return v._apply(null);
    if (v is Map) return v.map((k, x) => MapEntry(k.toString(), _resolve(x)));
    if (v is List) return v.map(_resolve).toList();
    return v;
  }

  void _write(String path, Map<String, Object?> data, {bool merge = false, bool update = false}) {
    final cur = _docs[path];
    if (update && cur == null) throw StateError('not-found: $path');
    final next = (merge || update) && cur != null ? Map<String, dynamic>.of(cur) : <String, dynamic>{};
    data.forEach((k, v) {
      if (v is FieldValue) {
        final r = v._apply(next[k]);
        if (identical(r, FieldValue._deleted)) {
          next.remove(k);
        } else {
          next[k] = r;
        }
      } else {
        next[k] = _resolve(v);
      }
    });
    _docs[path] = next;
    _notify(path);
  }

  void _delete(String path) {
    _docs.remove(path);
    _notify(path);
  }

  void _notify(String path) {
    final c = _watch[path];
    if (c != null && !c.isClosed) c.add(DocumentSnapshot._(this, path, _docs[path]));
  }
}

class Settings {
  final bool? persistenceEnabled;
  final String? host;
  final bool? sslEnabled;
  final int? cacheSizeBytes;
  final bool? ignoreUndefinedProperties;
  final Object? webExperimentalForceLongPolling;
  final Object? webExperimentalAutoDetectLongPolling;
  final Object? webExperimentalLongPollingOptions;
  static const int CACHE_SIZE_UNLIMITED = -1;
  const Settings({this.persistenceEnabled, this.host, this.sslEnabled, this.cacheSizeBytes,
      this.ignoreUndefinedProperties, this.webExperimentalForceLongPolling,
      this.webExperimentalAutoDetectLongPolling, this.webExperimentalLongPollingOptions});
}

enum Source { serverAndCache, server, cache }

enum ServerTimestampBehavior { none, estimate, previous }

enum ListenSource { defaultSource, cache }

enum DocumentChangeType { added, modified, removed }

class GetOptions {
  final Source source;
  final ServerTimestampBehavior serverTimestampBehavior;
  const GetOptions({this.source = Source.serverAndCache, this.serverTimestampBehavior = ServerTimestampBehavior.none});
}

class SnapshotOptions {
  final ServerTimestampBehavior serverTimestampBehavior;
  const SnapshotOptions({this.serverTimestampBehavior = ServerTimestampBehavior.none});
}

class SetOptions {
  final bool? merge;
  final List<Object>? mergeFields;
  SetOptions({this.merge, this.mergeFields});
}

class SnapshotMetadata {
  final bool hasPendingWrites;
  final bool isFromCache;
  const SnapshotMetadata(this.hasPendingWrites, this.isFromCache);
}

class Timestamp implements Comparable<Timestamp> {
  final int seconds;
  final int nanoseconds;
  const Timestamp(this.seconds, this.nanoseconds);
  factory Timestamp.now() => Timestamp.fromDate(DateTime.now());
  factory Timestamp.fromDate(DateTime d) => Timestamp.fromMicrosecondsSinceEpoch(d.microsecondsSinceEpoch);
  factory Timestamp.fromMillisecondsSinceEpoch(int ms) => Timestamp(ms ~/ 1000, (ms % 1000) * 1000000);
  factory Timestamp.fromMicrosecondsSinceEpoch(int us) => Timestamp(us ~/ 1000000, (us % 1000000) * 1000);
  int get millisecondsSinceEpoch => seconds * 1000 + nanoseconds ~/ 1000000;
  int get microsecondsSinceEpoch => seconds * 1000000 + nanoseconds ~/ 1000;
  DateTime toDate() => DateTime.fromMicrosecondsSinceEpoch(microsecondsSinceEpoch);
  @override
  int compareTo(Timestamp o) => seconds != o.seconds ? seconds.compareTo(o.seconds) : nanoseconds.compareTo(o.nanoseconds);
  @override
  bool operator ==(Object o) => o is Timestamp && o.seconds == seconds && o.nanoseconds == nanoseconds;
  @override
  int get hashCode => Object.hash(seconds, nanoseconds);
  @override
  String toString() => 'Timestamp(seconds=$seconds, nanoseconds=$nanoseconds)';
}

class GeoPoint {
  final double latitude;
  final double longitude;
  const GeoPoint(this.latitude, this.longitude);
}

class Blob {
  final List<int> bytes;
  const Blob(this.bytes);
}

class FieldValue {
  static final Object _deleted = Object();
  final Object? Function(Object? current) _fn;
  FieldValue._(this._fn);
  Object? _apply(Object? current) => _fn(current);

  static FieldValue serverTimestamp() => FieldValue._((_) => Timestamp.now());
  static FieldValue delete() => FieldValue._((_) => _deleted);
  static FieldValue increment(num n) => FieldValue._((c) => (c is num ? c : 0) + n);
  static FieldValue arrayUnion(List<dynamic> e) =>
      FieldValue._((c) => [...(c is List ? c : const []), ...e.where((x) => !(c is List && c.contains(x)))]);
  static FieldValue arrayRemove(List<dynamic> e) =>
      FieldValue._((c) => [...(c is List ? c : const []).where((x) => !e.contains(x))]);
}

class FieldPath {
  final List<String> components;
  FieldPath(this.components);
  static FieldPath get documentId => FieldPath(const ['__name__']);
}

class Filter {
  final bool Function(DocumentSnapshot<Map<String, dynamic>> d) _t;
  Filter._(this._t);
  factory Filter(Object field,
          {Object? isEqualTo,
          Object? isNotEqualTo,
          Object? isLessThan,
          Object? isLessThanOrEqualTo,
          Object? isGreaterThan,
          Object? isGreaterThanOrEqualTo,
          Object? arrayContains,
          Iterable<Object?>? arrayContainsAny,
          Iterable<Object?>? whereIn,
          Iterable<Object?>? whereNotIn,
          bool? isNull}) =>
      Filter._(_cond(field,
          isEqualTo: isEqualTo,
          isNotEqualTo: isNotEqualTo,
          isLessThan: isLessThan,
          isLessThanOrEqualTo: isLessThanOrEqualTo,
          isGreaterThan: isGreaterThan,
          isGreaterThanOrEqualTo: isGreaterThanOrEqualTo,
          arrayContains: arrayContains,
          arrayContainsAny: arrayContainsAny,
          whereIn: whereIn,
          whereNotIn: whereNotIn,
          isNull: isNull));
  static Filter and(Filter a, Filter b, [Filter? c, Filter? d, Filter? e, Filter? f, Filter? g, Filter? h]) {
    final l = [a, b, c, d, e, f, g, h].whereType<Filter>().toList();
    return Filter._((x) => l.every((y) => y._t(x)));
  }

  static Filter or(Filter a, Filter b, [Filter? c, Filter? d, Filter? e, Filter? f, Filter? g, Filter? h]) {
    final l = [a, b, c, d, e, f, g, h].whereType<Filter>().toList();
    return Filter._((x) => l.any((y) => y._t(x)));
  }
}

int _cmpAny(Object? a, Object? b) {
  if (a is Timestamp && b is Timestamp) return a.compareTo(b);
  if (a is num && b is num) return a.compareTo(b);
  if (a is String && b is String) return a.compareTo(b);
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  return a.toString().compareTo(b.toString());
}

Object? _field(DocumentSnapshot<Map<String, dynamic>> d, Object field) {
  if (field is FieldPath) {
    if (field.components.length == 1 && field.components.first == '__name__') return d.id;
    Object? v = d._raw;
    for (final c in field.components) {
      v = v is Map ? v[c] : null;
    }
    return v;
  }
  Object? v = d._raw;
  for (final c in field.toString().split('.')) {
    v = v is Map ? v[c] : null;
  }
  return v;
}

bool Function(DocumentSnapshot<Map<String, dynamic>>) _cond(Object field,
    {Object? isEqualTo,
    Object? isNotEqualTo,
    Object? isLessThan,
    Object? isLessThanOrEqualTo,
    Object? isGreaterThan,
    Object? isGreaterThanOrEqualTo,
    Object? arrayContains,
    Iterable<Object?>? arrayContainsAny,
    Iterable<Object?>? whereIn,
    Iterable<Object?>? whereNotIn,
    bool? isNull}) {
  return (d) {
    final v = _field(d, field);
    if (isEqualTo != null && v != isEqualTo) return false;
    if (isNotEqualTo != null && v == isNotEqualTo) return false;
    if (isLessThan != null && !(v != null && _cmpAny(v, isLessThan) < 0)) return false;
    if (isLessThanOrEqualTo != null && !(v != null && _cmpAny(v, isLessThanOrEqualTo) <= 0)) return false;
    if (isGreaterThan != null && !(v != null && _cmpAny(v, isGreaterThan) > 0)) return false;
    if (isGreaterThanOrEqualTo != null && !(v != null && _cmpAny(v, isGreaterThanOrEqualTo) >= 0)) return false;
    if (arrayContains != null && !(v is List && v.contains(arrayContains))) return false;
    if (arrayContainsAny != null && !(v is List && arrayContainsAny.any(v.contains))) return false;
    if (whereIn != null && !whereIn.contains(v)) return false;
    if (whereNotIn != null && whereNotIn.contains(v)) return false;
    if (isNull != null && (v == null) != isNull) return false;
    return true;
  };
}

class Query<T> {
  final FirebaseFirestore firestore;
  final String _path;
  final List<bool Function(DocumentSnapshot<Map<String, dynamic>>)> _conds;
  final List<MapEntry<Object, bool>> _order;
  final int _limit;
  final bool _last;
  final FromFirestore<T>? _from;
  final ToFirestore<T>? _to;
  Query._(this.firestore, this._path, this._conds,
      [this._order = const [], this._limit = 0, this._last = false, this._from, this._to]);

  Map<String, dynamic> get parameters => const {};

  Query<T> _with({List<bool Function(DocumentSnapshot<Map<String, dynamic>>)>? conds,
          List<MapEntry<Object, bool>>? order, int? limit, bool? last}) =>
      Query<T>._(firestore, _path, conds ?? _conds, order ?? _order, limit ?? _limit, last ?? _last, _from, _to);

  Query<T> where(Object field,
          {Object? isEqualTo,
          Object? isNotEqualTo,
          Object? isLessThan,
          Object? isLessThanOrEqualTo,
          Object? isGreaterThan,
          Object? isGreaterThanOrEqualTo,
          Object? arrayContains,
          Iterable<Object?>? arrayContainsAny,
          Iterable<Object?>? whereIn,
          Iterable<Object?>? whereNotIn,
          bool? isNull}) =>
      field is Filter
          ? _with(conds: [..._conds, field._t])
          : _with(conds: [
              ..._conds,
              _cond(field,
                  isEqualTo: isEqualTo,
                  isNotEqualTo: isNotEqualTo,
                  isLessThan: isLessThan,
                  isLessThanOrEqualTo: isLessThanOrEqualTo,
                  isGreaterThan: isGreaterThan,
                  isGreaterThanOrEqualTo: isGreaterThanOrEqualTo,
                  arrayContains: arrayContains,
                  arrayContainsAny: arrayContainsAny,
                  whereIn: whereIn,
                  whereNotIn: whereNotIn,
                  isNull: isNull)
            ]);

  Query<T> orderBy(Object field, {bool descending = false}) => _with(order: [..._order, MapEntry(field, descending)]);
  Query<T> limit(int n) => _with(limit: n, last: false);
  Query<T> limitToLast(int n) => _with(limit: n, last: true);
  Query<T> startAt(Iterable<Object?> v) => this;
  Query<T> startAfter(Iterable<Object?> v) => this;
  Query<T> endAt(Iterable<Object?> v) => this;
  Query<T> endBefore(Iterable<Object?> v) => this;
  Query<T> startAtDocument(DocumentSnapshot d) => this;
  Query<T> startAfterDocument(DocumentSnapshot d) => this;
  Query<T> endAtDocument(DocumentSnapshot d) => this;
  Query<T> endBeforeDocument(DocumentSnapshot d) => this;

  Query<R> withConverter<R>({required FromFirestore<R> fromFirestore, required ToFirestore<R> toFirestore}) =>
      Query<R>._(firestore, _path, _conds, _order, _limit, _last, fromFirestore, toFirestore);

  bool _inPath(String docPath) {
    final i = docPath.lastIndexOf('/');
    if (i < 0) return false;
    final parent = docPath.substring(0, i);
    if (_path.startsWith('*/')) return parent.split('/').last == _path.substring(2);
    return parent == _path;
  }

  QuerySnapshot<T> _run() {
    var docs = [
      for (final e in firestore._docs.entries)
        if (_inPath(e.key)) DocumentSnapshot<Map<String, dynamic>>._(firestore, e.key, e.value)
    ].where((d) => _conds.every((c) => c(d))).toList();
    if (_order.isNotEmpty) {
      docs.sort((a, b) {
        for (final o in _order) {
          final c = _cmpAny(_field(a, o.key), _field(b, o.key));
          if (c != 0) return o.value ? -c : c;
        }
        return 0;
      });
    }
    if (_limit > 0 && docs.length > _limit) {
      docs = _last ? docs.sublist(docs.length - _limit) : docs.sublist(0, _limit);
    }
    return QuerySnapshot<T>._([
      for (final d in docs) QueryDocumentSnapshot<T>._(firestore, d._path, d._raw, _from)
    ]);
  }

  Future<QuerySnapshot<T>> get([GetOptions? options]) async => _run();
  Stream<QuerySnapshot<T>> snapshots(
          {bool includeMetadataChanges = false, ListenSource source = ListenSource.defaultSource}) =>
      Stream.value(_run());
  AggregateQuery count() => AggregateQuery._(() => _run().size);
}

class AggregateQuery {
  final int Function() _n;
  AggregateQuery._(this._n);
  Future<AggregateQuerySnapshot> get({AggregateSource source = AggregateSource.server}) async =>
      AggregateQuerySnapshot._(_n());
}

enum AggregateSource { server }

class AggregateQuerySnapshot {
  final int? count;
  AggregateQuerySnapshot._(this.count);
}

class CollectionReference<T> extends Query<T> {
  CollectionReference._(FirebaseFirestore fs, String path, [FromFirestore<T>? from, ToFirestore<T>? to])
      : super._(fs, path, const [], const [], 0, false, from, to);

  String get id => _path.split('/').last;
  String get path => _path;
  DocumentReference<Map<String, dynamic>>? get parent {
    final i = _path.lastIndexOf('/');
    return i < 0 ? null : DocumentReference._(firestore, _path.substring(0, i));
  }

  static int _n = 0;
  DocumentReference<T> doc([String? path]) => DocumentReference<T>._(
      firestore, '$_path/${path ?? 'web${DateTime.now().microsecondsSinceEpoch}${_n++}'}', _from, _to);

  Future<DocumentReference<T>> add(T data) async {
    final d = doc();
    await d.set(data);
    return d;
  }

  @override
  CollectionReference<R> withConverter<R>(
          {required FromFirestore<R> fromFirestore, required ToFirestore<R> toFirestore}) =>
      CollectionReference<R>._(firestore, _path, fromFirestore, toFirestore);
}

class DocumentReference<T> {
  final FirebaseFirestore firestore;
  final String _path;
  final FromFirestore<T>? _from;
  final ToFirestore<T>? _to;
  DocumentReference._(this.firestore, this._path, [this._from, this._to]);

  String get id => _path.split('/').last;
  String get path => _path;
  CollectionReference<T> get parent => CollectionReference<T>._(firestore, _path.substring(0, _path.lastIndexOf('/')), _from, _to);
  CollectionReference<Map<String, dynamic>> collection(String p) => CollectionReference._(firestore, '$_path/$p');

  Map<String, Object?> _data(T data) =>
      _to != null ? _to!(data, null) : Map<String, Object?>.from(data as Map);

  Future<void> set(T data, [SetOptions? options]) async =>
      firestore._write(_path, _data(data), merge: options?.merge == true || options?.mergeFields != null);
  Future<void> update(Map<Object, Object?> data) async =>
      firestore._write(_path, data.map((k, v) => MapEntry(k.toString(), v)), update: true);
  Future<void> delete() async => firestore._delete(_path);
  Future<DocumentSnapshot<T>> get([GetOptions? options]) async =>
      DocumentSnapshot<T>._(firestore, _path, firestore._docs[_path], _from);

  Stream<DocumentSnapshot<T>> snapshots(
      {bool includeMetadataChanges = false, ListenSource source = ListenSource.defaultSource}) {
    final c = firestore._watch.putIfAbsent(_path, () => StreamController.broadcast());
    final first = DocumentSnapshot<T>._(firestore, _path, firestore._docs[_path], _from);
    return Stream<DocumentSnapshot<T>>.multi((m) {
      m.add(first);
      final sub = c.stream.listen((s) => m.add(DocumentSnapshot<T>._(firestore, _path, s._raw, _from)));
      m.onCancel = sub.cancel;
    });
  }

  DocumentReference<R> withConverter<R>({required FromFirestore<R> fromFirestore, required ToFirestore<R> toFirestore}) =>
      DocumentReference<R>._(firestore, _path, fromFirestore, toFirestore);

  @override
  bool operator ==(Object o) => o is DocumentReference && o._path == _path;
  @override
  int get hashCode => _path.hashCode;
}

class DocumentSnapshot<T> {
  final FirebaseFirestore _fs;
  final String _path;
  final Map<String, dynamic>? _raw;
  final FromFirestore<T>? _from;
  DocumentSnapshot._(this._fs, this._path, Map<String, dynamic>? raw, [this._from])
      : _raw = raw == null ? null : Map<String, dynamic>.of(raw);

  String get id => _path.split('/').last;
  bool get exists => _raw != null;
  SnapshotMetadata get metadata => const SnapshotMetadata(false, false);
  DocumentReference<T> get reference => DocumentReference<T>._(_fs, _path, _from);

  T? data() {
    if (_raw == null) return null;
    if (_from != null) return _from!(DocumentSnapshot<Map<String, dynamic>>._(_fs, _path, _raw), null);
    return Map<String, dynamic>.of(_raw!) as T;
  }

  dynamic get(Object field) {
    final v = _field(DocumentSnapshot<Map<String, dynamic>>._(_fs, _path, _raw), field);
    if (v == null && !(_raw?.containsKey(field.toString()) ?? false)) {
      throw StateError('field does not exist within the DocumentSnapshotPlatform');
    }
    return v;
  }

  dynamic operator [](Object field) => get(field);
}

class QueryDocumentSnapshot<T> extends DocumentSnapshot<T> {
  QueryDocumentSnapshot._(FirebaseFirestore fs, String path, Map<String, dynamic>? raw, [FromFirestore<T>? from])
      : super._(fs, path, raw, from);
  @override
  T data() => super.data() as T;
}

class DocumentChange<T> {
  final DocumentChangeType type;
  final QueryDocumentSnapshot<T> doc;
  final int oldIndex;
  final int newIndex;
  DocumentChange._(this.type, this.doc, this.oldIndex, this.newIndex);
}

class QuerySnapshot<T> {
  final List<QueryDocumentSnapshot<T>> docs;
  QuerySnapshot._(this.docs);
  int get size => docs.length;
  SnapshotMetadata get metadata => const SnapshotMetadata(false, false);
  List<DocumentChange<T>> get docChanges =>
      [for (var i = 0; i < docs.length; i++) DocumentChange._(DocumentChangeType.added, docs[i], -1, i)];
}

class WriteBatch {
  final FirebaseFirestore _fs;
  final List<void Function()> _ops = [];
  WriteBatch._(this._fs);

  void set<T>(DocumentReference<T> document, T data, [SetOptions? options]) =>
      _ops.add(() => _fs._write(document._path, document._data(data),
          merge: options?.merge == true || options?.mergeFields != null));
  void update(DocumentReference document, Map<Object, Object?> data) =>
      _ops.add(() => _fs._write(document._path, data.map((k, v) => MapEntry(k.toString(), v)), update: true));
  void delete(DocumentReference document) => _ops.add(() => _fs._delete(document._path));
  Future<void> commit() async {
    for (final o in _ops) {
      o();
    }
    _ops.clear();
  }
}

class Transaction {
  final FirebaseFirestore _fs;
  Transaction._(this._fs);
  Future<DocumentSnapshot<T>> get<T extends Object?>(DocumentReference<T> ref) => ref.get();
  Transaction set<T>(DocumentReference<T> ref, T data, [SetOptions? options]) {
    _fs._write(ref._path, ref._data(data), merge: options?.merge == true || options?.mergeFields != null);
    return this;
  }

  Transaction update(DocumentReference ref, Map<String, Object?> data) {
    _fs._write(ref._path, data, update: true);
    return this;
  }

  Transaction delete(DocumentReference ref) {
    _fs._delete(ref._path);
    return this;
  }
}
