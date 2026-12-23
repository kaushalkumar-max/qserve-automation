import 'dart:collection';

import 'store.dart';

enum RelType { toOneBacklink, toMany, toManyBacklink }

class RelInfo<SourceEntityT> {
  final RelType type;
  final int id;
  final int objectId;
  const RelInfo.toMany(this.id, this.objectId) : type = RelType.toMany;
  const RelInfo.toManyBacklink(this.id, this.objectId) : type = RelType.toManyBacklink;
  const RelInfo.toOneBacklink(this.id, this.objectId, [Object? srcFieldCondition]) : type = RelType.toOneBacklink;
  Type get sourceType => SourceEntityT;
  @override
  bool operator ==(Object other) => other is RelInfo && other.type == type && other.id == id && other.objectId == objectId;
  @override
  int get hashCode => Object.hash(type, id, objectId);
}

/// A to-one relation. In this web stand-in the target object is kept in memory.
class ToOne<EntityT> {
  EntityT? _target;
  int _targetId = 0;
  Store? _store;

  ToOne({EntityT? target, int? targetId}) {
    if (target != null) {
      this.target = target;
    } else if (targetId != null) {
      _targetId = targetId;
    }
  }

  EntityT? get target => obxGuard('ToOne<$EntityT>.target', _getTarget);

  EntityT? _getTarget() {
    if (_target != null) return _target;
    if (_targetId != 0 && _store != null) {
      _target = _store!.box<EntityT>().get(_targetId);
    }
    return _target;
  }

  set target(EntityT? object) => obxGuard('ToOne<$EntityT>.target = ${object.runtimeType}', () => _setTarget(object));

  void _setTarget(EntityT? object) {
    _target = object;
    _targetId = object == null ? 0 : (_idOf(object) ?? 0);
  }

  int get targetId => obxGuard('ToOne<$EntityT>.targetId', _getTargetId);

  int _getTargetId() {
    if (_target != null) {
      final id = _idOf(_target as EntityT);
      if (id != null && id != 0) _targetId = id;
    }
    return _targetId;
  }

  set targetId(int? id) {
    final v = id ?? 0;
    if (v == _targetId) return;
    _targetId = v;
    _target = null;
  }

  bool get hasValue => _target != null || _targetId != 0;

  void attach(Store store) => obxGuard('ToOne<$EntityT>.attach', () => _attach(store));

  void _attach(Store store) {
    _store = store;
  }

  int? _idOf(EntityT object) {
    final s = _store ?? Store.lastOpened;
    if (s == null) return null;
    return s.idOf<EntityT>(object);
  }

  /// put a new (id 0) target before its owner is stored
  void putTargetIfNew(Store store) => obxGuard('ToOne<$EntityT> save target', () => _putTargetIfNew(store));

  void _putTargetIfNew(Store store) {
    _store ??= store;
    final t = _target;
    if (t == null) return;
    final id = store.idOf<EntityT>(t) ?? 0;
    if (id == 0) store.box<EntityT>().put(t);
    _targetId = store.idOf<EntityT>(t) ?? 0;
  }
}

/// A to-many relation: a plain list kept in memory.
class ToMany<EntityT> extends ListBase<EntityT> {
  final List<EntityT> _items = [];
  Store? _store;
  RelInfo? _rel;

  ToMany({List<EntityT>? items}) {
    if (items != null) _items.addAll(items);
  }

  @override
  int get length => _items.length;
  @override
  set length(int newLength) => _items.length = newLength;
  @override
  EntityT operator [](int index) => _items[index];
  @override
  void operator []=(int index, EntityT value) => _items[index] = value;
  @override
  void add(EntityT element) => obxGuard('ToMany<$EntityT>.add', () => _items.add(element));
  @override
  void addAll(Iterable<EntityT> iterable) => obxGuard('ToMany<$EntityT>.addAll', () => _items.addAll(iterable));

  bool get hasPendingDbChanges => false;

  /// web test build: what this list holds, for the trace (sizes/ratios/months/sets only)
  String debugItems(Store store) =>
      '$EntityT x${_items.length}: ' + _items.take(8).map((e) => '{${store.box<EntityT>().debugDescribe(e as Object)}}').join(' ');

  void applyToDb({PutMode mode = PutMode.put, Object? tx}) {
    final s = _store ?? Store.lastOpened;
    if (s == null) return;
    s.saving(() {
      putItems(s);
      final r = _rel;
      if (r != null && r.objectId != 0) s.touch(r.sourceType, r.objectId);
    });
  }

  /// the ids of what this list holds, as saved on the phone
  List<int> itemIds(Store store) => [for (final e in _items) store.idOf<EntityT>(e) ?? 0].where((i) => i != 0).toList();

  /// the app was opened again: the list gets its saved items back
  void restoreItems(Store store, List<int> ids) {
    _store = store;
    _items.clear();
    for (final id in ids) {
      final EntityT? e = store.box<EntityT>().get(id);
      if (e != null) _items.add(e);
    }
  }

  void putItems(Store store) => obxGuard('ToMany<$EntityT> save items', () => _putItems(store));

  void _putItems(Store store) {
    _store ??= store;
    for (final e in _items) {
      final id = store.idOf<EntityT>(e) ?? 0;
      if (id == 0) store.box<EntityT>().put(e);
    }
  }
}

class InternalToManyAccess {
  static void setRelInfo<EntityT>(ToMany toMany, Store store, RelInfo<EntityT> rel) {
    toMany._store = store;
    toMany._rel = rel;
  }

  static bool hasPendingDbChanges(ToMany toMany) => false;
}

class InternalToOneAccess {
  static void setTargetId(ToOne toOne, int targetId) => toOne.targetId = targetId;
}
