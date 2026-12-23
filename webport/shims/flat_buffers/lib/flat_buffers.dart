/// Web stand-in for package:flat_buffers - what the generated objectbox code needs, nothing more.
/// The real package cannot read 64-bit numbers in a browser. Here a record is a plain map (vtable slot -> value):
/// the objectbox stand-in's RecordingBuilder writes it, the readers below read it back.
library flat_buffers;

import 'dart:typed_data';

class Builder {
  Builder({int initialSize = 1024, bool internStrings = false, Object? allocator, bool deduplicateTables = true});
  void startTable(int numFields) {}
  int endTable() => 0;
  void finish(int offset, [String? fileIdentifier]) {}
  void reset() {}
  void addBool(int field, bool? value, [bool? def]) {}
  void addInt8(int field, int? value, [int? def]) {}
  void addInt16(int field, int? value, [int? def]) {}
  void addInt32(int field, int? value, [int? def]) {}
  void addInt64(int field, int? value, [int? def]) {}
  void addUint8(int field, int? value, [int? def]) {}
  void addUint16(int field, int? value, [int? def]) {}
  void addUint32(int field, int? value, [int? def]) {}
  void addUint64(int field, int? value, [int? def]) {}
  void addFloat32(int field, double? value, [double? def]) {}
  void addFloat64(int field, double? value, [double? def]) {}
  void addOffset(int field, int? offset) {}
  int writeString(String value, {bool asciiOptimization = false}) => 0;
  int writeList(List<int> values) => 0;
  int writeListInt8(List<int> values) => 0;
  int writeListUint8(List<int> values) => 0;
  int writeListInt16(List<int> values) => 0;
  int writeListUint16(List<int> values) => 0;
  int writeListInt32(List<int> values) => 0;
  int writeListUint32(List<int> values) => 0;
  int writeListInt64(List<int> values) => 0;
  int writeListUint64(List<int> values) => 0;
  int writeListFloat32(List<double> values) => 0;
  int writeListFloat64(List<double> values) => 0;
  int writeListBool(List<bool> values) => 0;
}

class BufferContext {
  /// the record the next objectFromFB call reads (set by the objectbox stand-in)
  static Map<int, Object?>? next;
  final Map<int, Object?> fields;
  BufferContext(ByteData buffer) : fields = next ?? const {};
  factory BufferContext.fromBytes(List<int> byteList) => BufferContext(ByteData(0));
  int derefObject(int offset) => 0;
}

abstract class Reader<T> {
  const Reader();
  T convert(Object value);
  T vTableGet(BufferContext buffer, int offset, int field, T defaultValue) {
    final Object? v = buffer.fields[(field - 4) >> 1];
    return v == null ? defaultValue : convert(v);
  }

  T? vTableGetNullable(BufferContext buffer, int offset, int field) {
    final Object? v = buffer.fields[(field - 4) >> 1];
    return v == null ? null : convert(v);
  }
}

class StringReader extends Reader<String> {
  final bool asciiOptimization;
  const StringReader({this.asciiOptimization = false}) : super();
  @override
  String convert(Object value) => value as String;
}

class BoolReader extends Reader<bool> {
  const BoolReader() : super();
  @override
  bool convert(Object value) => value as bool;
}

abstract class _IntReader extends Reader<int> {
  const _IntReader() : super();
  @override
  int convert(Object value) => (value as num).toInt();
}

class Int8Reader extends _IntReader { const Int8Reader() : super(); }
class Int16Reader extends _IntReader { const Int16Reader() : super(); }
class Int32Reader extends _IntReader { const Int32Reader() : super(); }
class Int64Reader extends _IntReader { const Int64Reader() : super(); }
class Uint8Reader extends _IntReader { const Uint8Reader() : super(); }
class Uint16Reader extends _IntReader { const Uint16Reader() : super(); }
class Uint32Reader extends _IntReader { const Uint32Reader() : super(); }
class Uint64Reader extends _IntReader { const Uint64Reader() : super(); }

class Float32Reader extends Reader<double> {
  const Float32Reader() : super();
  @override
  double convert(Object value) => (value as num).toDouble();
}

class Float64Reader extends Reader<double> {
  const Float64Reader() : super();
  @override
  double convert(Object value) => (value as num).toDouble();
}

class ListReader<E> extends Reader<List<E>> {
  final Reader<E> elementReader;
  final bool lazy;
  const ListReader(this.elementReader, {this.lazy = true}) : super();
  @override
  List<E> convert(Object value) => <E>[for (final Object? e in value as List) elementReader.convert(e as Object)];
}

abstract class _IntListReader extends Reader<List<int>> {
  final bool lazy;
  const _IntListReader({this.lazy = true}) : super();
  @override
  List<int> convert(Object value) => <int>[for (final Object? e in value as List) (e as num).toInt()];
}

class Uint8ListReader extends _IntListReader { const Uint8ListReader({super.lazy}) : super(); @override List<int> convert(Object value) => Uint8List.fromList(super.convert(value)); }
class Int8ListReader extends _IntListReader { const Int8ListReader({super.lazy}) : super(); }
class Uint16ListReader extends _IntListReader { const Uint16ListReader({super.lazy}) : super(); }
class Uint32ListReader extends _IntListReader { const Uint32ListReader({super.lazy}) : super(); }

class Float64ListReader extends Reader<List<double>> {
  const Float64ListReader() : super();
  @override
  List<double> convert(Object value) => <double>[for (final Object? e in value as List) (e as num).toDouble()];
}

class Float32ListReader extends Reader<List<double>> {
  const Float32ListReader() : super();
  @override
  List<double> convert(Object value) => <double>[for (final Object? e in value as List) (e as num).toDouble()];
}
