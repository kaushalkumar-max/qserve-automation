import 'model.dart';
import 'relations.dart';
import 'store.dart';

class Order {
  static const int descending = 1;
  static const int caseSensitive = 2;
  static const int unsigned = 4;
  static const int nullsLast = 8;
  static const int nullsAsZero = 16;
}

/// A query condition, evaluated against the recorded field values of each stored object.
abstract class Condition<EntityT> {
  bool test(Map<int, Object?> f, bool csDefault);

  Condition<EntityT> operator &(Condition<EntityT> rh) => _All<EntityT>([this, rh]);
  Condition<EntityT> operator |(Condition<EntityT> rh) => _Any<EntityT>([this, rh]);
  Condition<EntityT> and(Condition<EntityT> rh) => this & rh;
  Condition<EntityT> or(Condition<EntityT> rh) => this | rh;
  Condition<EntityT> andAll(List<Condition<EntityT>> rh) => _All<EntityT>([this, ...rh]);
  Condition<EntityT> orAny(List<Condition<EntityT>> rh) => _Any<EntityT>([this, ...rh]);
  Condition<EntityT> alias(String alias) => this;
}

class _All<E> extends Condition<E> {
  final List<Condition<E>> cs;
  _All(this.cs);
  @override
  bool test(Map<int, Object?> f, bool d) => cs.every((c) => c.test(f, d));
}

class _Any<E> extends Condition<E> {
  final List<Condition<E>> cs;
  _Any(this.cs);
  @override
  bool test(Map<int, Object?> f, bool d) => cs.any((c) => c.test(f, d));
}

String? obxLastRetailerAsked;
int obxEmptyTraces = 0;

/// names of the fields whose condition failed (web diagnostics for empty queries)
final List<String> obxFailed = [];
final Map<String, String> obxAsked = {};
bool obxDiag = false;

class _Fn<E> extends Condition<E> {
  final bool Function(Map<int, Object?> f, bool csDefault) fn;
  final String? name;
  _Fn(this.fn, [this.name]);
  _Fn.n(this.name, this.fn);
  @override
  bool test(Map<int, Object?> f, bool d) {
    final r = fn(f, d);
    if (obxDiag && !r && name != null) obxFailed.add('$name=${f[_slotOf[name] ?? -1]}');
    return r;
  }
}
final Map<String, int> _slotOf = {};

/// Scalars: a missing (null) value reads as zero/false, like a FlatBuffers default.
num? _num(Object? v) => v is num ? v : (v is bool ? (v ? 1 : 0) : null);

int _cmp(Object a, Object b) => a is String && b is String ? a.compareTo(b) : (a as num).compareTo(b as num);

class QueryProperty<EntityT, DartType> {
  final ModelProperty _model;
  QueryProperty(this._model);
  int get _slot => _model.slot;
  String get _nm { _slotOf[_model.name] = _model.slot; return _model.name; }
  Object? _v(Map<int, Object?> f) => f[_slot];

  Condition<EntityT> isNull({String? alias}) => _Fn<EntityT>.n(_nm, (f, d) => _v(f) == null);
  Condition<EntityT> notNull({String? alias}) => _Fn<EntityT>.n(_nm, (f, d) => _v(f) != null);
}

class QueryStringProperty<EntityT> extends QueryProperty<EntityT, String> {
  QueryStringProperty(super.model);

  bool _cs(bool? caseSensitive, bool d) => caseSensitive ?? d;
  String _ask(String what) { obxAsked[_model.name] = what; return ''; }
  String _n(Object? v, bool cs) => cs ? v.toString() : v.toString().toLowerCase();

  Condition<EntityT> _str(bool Function(String v, bool cs) t, bool? caseSensitive) => _Fn<EntityT>.n(_nm, (f, d) {
        final v = _v(f);
        if (v is! String) return false;
        return t(v, _cs(caseSensitive, d));
      });

  Condition<EntityT> equals(String p, {bool? caseSensitive, String? alias}) {
    if (_model.name == 'retailerCode') obxLastRetailerAsked = p;
    obxAsked[_model.name] = 'equals "$p" cs=$caseSensitive';
    return _str((v, cs) => _n(v, cs) == _n(p, cs), caseSensitive);
  }
  Condition<EntityT> notEquals(String p, {bool? caseSensitive, String? alias}) => _Fn<EntityT>.n(_nm + _ask('notEquals "$p"'), (f, d) {
        final v = _v(f);
        final cs = _cs(caseSensitive, d);
        return v is! String || _n(v, cs) != _n(p, cs);
      });
  Condition<EntityT> startsWith(String p, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => _n(v, cs).startsWith(_n(p, cs)), caseSensitive);
  Condition<EntityT> endsWith(String p, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => _n(v, cs).endsWith(_n(p, cs)), caseSensitive);
  Condition<EntityT> contains(String p, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => _n(v, cs).contains(_n(p, cs)), caseSensitive);
  Condition<EntityT> oneOf(List<String> list, {bool? caseSensitive, String? alias}) =>
      _ask('oneOf $list').isNotEmpty ? _str((v, cs) => false, caseSensitive) : _str((v, cs) => list.any((p) => _n(p, cs) == _n(v, cs)), caseSensitive);
  Condition<EntityT> notOneOf(List<String> list, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => !list.any((p) => _n(p, cs) == _n(v, cs)), caseSensitive);
  Condition<EntityT> greaterThan(String p, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => _n(v, cs).compareTo(_n(p, cs)) > 0, caseSensitive);
  Condition<EntityT> greaterOrEqual(String p, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => _n(v, cs).compareTo(_n(p, cs)) >= 0, caseSensitive);
  Condition<EntityT> lessThan(String p, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => _n(v, cs).compareTo(_n(p, cs)) < 0, caseSensitive);
  Condition<EntityT> lessOrEqual(String p, {bool? caseSensitive, String? alias}) =>
      _str((v, cs) => _n(v, cs).compareTo(_n(p, cs)) <= 0, caseSensitive);
}

class _NumProperty<EntityT, T extends num> extends QueryProperty<EntityT, T> {
  _NumProperty(super.model);
  Condition<EntityT> _n(bool Function(num v) t) => _Fn<EntityT>.n(_nm, (f, d) => t(_num(_v(f)) ?? 0));

  Condition<EntityT> equals(T p, {String? alias}) => _n((v) => v == p);
  Condition<EntityT> notEquals(T p, {String? alias}) => _n((v) => v != p);
  Condition<EntityT> greaterThan(T p, {String? alias}) => _n((v) => v > p);
  Condition<EntityT> greaterOrEqual(T p, {String? alias}) => _n((v) => v >= p);
  Condition<EntityT> lessThan(T p, {String? alias}) => _n((v) => v < p);
  Condition<EntityT> lessOrEqual(T p, {String? alias}) => _n((v) => v <= p);
  Condition<EntityT> between(T a, T b, {String? alias}) => _n((v) => v >= a && v <= b);
  Condition<EntityT> oneOf(List<T> list, {String? alias}) => _n((v) => list.contains(v));
  Condition<EntityT> notOneOf(List<T> list, {String? alias}) => _n((v) => !list.contains(v));
}

class QueryIntegerProperty<EntityT> extends _NumProperty<EntityT, int> {
  QueryIntegerProperty(super.model);
}

class QueryDoubleProperty<EntityT> extends _NumProperty<EntityT, double> {
  QueryDoubleProperty(super.model);
}

class QueryBooleanProperty<EntityT> extends QueryProperty<EntityT, bool> {
  QueryBooleanProperty(super.model);
  Condition<EntityT> equals(bool p, {String? alias}) => _Fn<EntityT>.n(_nm, (f, d) => ((_v(f) as bool?) ?? false) == p);
  Condition<EntityT> notEquals(bool p, {String? alias}) => _Fn<EntityT>.n(_nm, (f, d) => ((_v(f) as bool?) ?? false) != p);
}

class QueryStringVectorProperty<EntityT> extends QueryProperty<EntityT, List<String>> {
  QueryStringVectorProperty(super.model);
  Condition<EntityT> containsElement(String p, {bool? caseSensitive, String? alias}) => _Fn<EntityT>.n(_nm, (f, d) {
        final v = _v(f);
        if (v is! List) return false;
        final cs = caseSensitive ?? d;
        return v.any((e) => e != null && (cs ? e == p : e.toString().toLowerCase() == p.toLowerCase()));
      });
}

class QueryByteVectorProperty<EntityT> extends QueryProperty<EntityT, List<int>> {
  QueryByteVectorProperty(super.model);
}

class QueryIntegerVectorProperty<EntityT> extends QueryProperty<EntityT, List<int>> {
  QueryIntegerVectorProperty(super.model);
}

class QueryDoubleVectorProperty<EntityT> extends QueryProperty<EntityT, List<double>> {
  QueryDoubleVectorProperty(super.model);
}

class QueryRelationToOne<Source, Target> extends QueryIntegerProperty<Source> {
  QueryRelationToOne(super.model);
}

class QueryRelationToMany<Source, Target> {
  final ModelRelation _model;
  QueryRelationToMany(this._model);
}

class QueryBuilder<T> {
  final Box<T> _box;
  final Condition<T>? _cond;
  final List<MapEntry<QueryProperty, int>> _order = [];
  QueryBuilder(this._box, this._cond);

  QueryBuilder<T> order<D>(QueryProperty<T, D> p, {int flags = 0}) {
    _order.add(MapEntry(p, flags));
    return this;
  }

  QueryBuilder<T> link<TargetEntityT>(Object rel, [Condition<TargetEntityT>? qc]) => this;
  QueryBuilder<T> linkMany<TargetEntityT>(Object rel, [Condition<TargetEntityT>? qc]) => this;
  QueryBuilder<T> backlink<SourceEntityT>(Object rel, [Condition<SourceEntityT>? qc]) => this;
  QueryBuilder<T> backlinkMany<SourceEntityT>(Object rel, [Condition<SourceEntityT>? qc]) => this;

  Query<T> build() => Query<T>._(_box, _cond, List.of(_order));
  Stream<Query<T>> watch({bool triggerImmediately = false}) =>
      triggerImmediately ? Stream.value(build()) : const Stream.empty();
}

class Query<T> {
  final Box<T> _box;
  final Condition<T>? _cond;
  final List<MapEntry<QueryProperty, int>> _order;
  int offset = 0;
  int limit = 0;
  bool _closed = false;
  Query._(this._box, this._cond, this._order);

  List<int> _ids() => obxGuard('query ${_box.entityName}', _ids0);

  List<int> _ids0() {
    final d = _box.caseSensitiveDefault;
    final cond = _cond;
    final rows = _box.rowFields().where((e) => cond == null || cond.test(e.value, d)).toList();
    if (rows.isEmpty && _box.entityName == 'OrderItem' && obxEmptyTraces < 6) {
      final all = _box.rowFields().toList();
      if (all.isNotEmpty) {
        obxEmptyTraces++;
        String val(Map<int, Object?> f, String n) {
          final p = _box.modelProps.where((x) => x.name == n).toList();
          return p.isEmpty ? '(no field)' : '${f[p.first.id.id - 1]}';
        }
        obxFailed.clear(); obxDiag = true;
        if (cond != null && all.isNotEmpty) cond.test(all.first.value, d);
        obxDiag = false;
        obxTrace('query OrderItem found 0 of ${all.length}; first stored fails on: ${obxFailed.toSet().join(", ")}; asked: $obxAsked; cs default $d; asked retailerCode=$obxLastRetailerAsked; stored: ' +
            all.take(3).map((e) => '{option ${val(e.value, 'option')}, retailerCode ${val(e.value, 'retailerCode')}, deleted ${val(e.value, 'deleted')}}').join(' '));
      }
    }
    if (_order.isEmpty) {
      rows.sort((a, b) => a.key.compareTo(b.key));
    } else {
      rows.sort((a, b) {
        for (final o in _order) {
          final s = o.key._slot;
          final desc = o.value & Order.descending != 0;
          final nullsLast = o.value & Order.nullsLast != 0;
          var va = a.value[s], vb = b.value[s];
          if (va is String && o.value & Order.caseSensitive == 0) va = va.toLowerCase();
          if (vb is String && o.value & Order.caseSensitive == 0) vb = vb.toLowerCase();
          int c;
          if (va == null && vb == null) {
            c = 0;
          } else if (va == null) {
            c = nullsLast ? 1 : -1;
          } else if (vb == null) {
            c = nullsLast ? -1 : 1;
          } else {
            c = _cmp(va, vb);
          }
          if (c != 0) return desc ? -c : c;
        }
        return a.key.compareTo(b.key);
      });
    }
    var ids = rows.map((e) => e.key);
    if (offset > 0) ids = ids.skip(offset);
    if (limit > 0) ids = ids.take(limit);
    return ids.toList();
  }

  List<T> find() => [for (final id in _ids()) _box.objectAt(id)];
  Future<List<T>> findAsync() async => find();
  List<int> findIds() => _ids();
  Future<List<int>> findIdsAsync() async => findIds();
  T? findFirst() {
    final ids = _ids();
    return ids.isEmpty ? null : _box.objectAt(ids.first);
  }

  Future<T?> findFirstAsync() async => findFirst();
  T? findUnique() {
    final ids = _ids();
    if (ids.length > 1) throw ObjectBoxException('Query findUnique() matched more than one object');
    return ids.isEmpty ? null : _box.objectAt(ids.first);
  }

  Future<T?> findUniqueAsync() async => findUnique();
  int count() => _ids().length;
  int remove() => _box.removeMany(_ids());
  Future<int> removeAsync() async => remove();
  Stream<T> stream() => Stream.fromIterable(find());
  Stream<T> findStream({int offset = 0, int limit = 0}) => Stream.fromIterable(find());
  void close() => _closed = true;
  bool get isClosed => _closed;
  String describe() => 'web query';
  String describeParameters() => '';
  PropertyQuery<P> property<P>(QueryProperty<T, P> p) => PropertyQuery<P>._(this, p);
  dynamic param(Object p, {String? alias}) => this;
}

class PropertyQuery<P> {
  final Query _q;
  final QueryProperty _p;
  bool distinct = false;
  bool caseSensitive = true;
  PropertyQuery._(this._q, this._p);

  List<P> find({P? replaceNullWith}) => obxGuard('property query ${_q._box.entityName} slot ${_p._slot}', () => _find(replaceNullWith));

  List<P> _find(P? replaceNullWith) {
    final d = _q._box.caseSensitiveDefault;
    final vals = <P>[];
    for (final id in _q._ids()) {
      final f = _q._box.rowFields().firstWhere((e) => e.key == id).value;
      final v = f[_p._slot] ?? replaceNullWith;
      if (v != null) vals.add(v as P);
    }
    if (!distinct) return vals;
    final seen = <Object>{};
    return [for (final v in vals) if (seen.add(caseSensitive || v is! String ? v as Object : v.toLowerCase())) v];
  }

  int count() => find().length;
  num? _agg(num Function(num a, num b) fn) {
    final v = find().whereType<num>();
    return v.isEmpty ? null : v.reduce(fn);
  }

  num? min() => _agg((a, b) => a < b ? a : b);
  num? max() => _agg((a, b) => a > b ? a : b);
  num sum() => _agg((a, b) => a + b) ?? 0;
  double average() {
    final v = find().whereType<num>().toList();
    return v.isEmpty ? 0 : v.reduce((a, b) => a + b) / v.length;
  }

  void close() {}
}
