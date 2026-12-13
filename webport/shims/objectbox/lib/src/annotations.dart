class Entity {
  final int? uid;
  final Type? realClass;
  const Entity({this.uid, this.realClass});
}

class Id {
  final bool assignable;
  const Id({this.assignable = false});
}

class Transient {
  const Transient();
}

class Sync {
  final bool sharedGlobalIds;
  const Sync({this.sharedGlobalIds = false});
}

class Backlink {
  final String to;
  const Backlink([this.to = '']);
}

class TargetIdProperty {
  final String name;
  const TargetIdProperty(this.name);
}

enum PropertyType {
  byte, short, char, int, float, date, dateNano, dateUtc, dateNanoUtc,
  byteVector, charVector, shortVector, intVector, floatVector, longVector, doubleVector,
}

class Property {
  final int? uid;
  final PropertyType? type;
  final String? signed;
  const Property({this.type, this.uid, this.signed});
}

enum IndexType { value, hash, hash64 }

class Index {
  final IndexType? type;
  const Index({this.type});
}

enum ConflictStrategy { fail, replace }

class Unique {
  final ConflictStrategy onConflict;
  const Unique({this.onConflict = ConflictStrategy.fail});
}

enum VectorDistanceType { euclidean, cosine, dotProduct, geo, dotProductNonNormalized }

class HnswIndex {
  final int dimensions;
  final int? neighborsPerNode, indexingSearchCount, vectorCacheHintSizeKB;
  final VectorDistanceType? distanceType;
  final double? reparationBacklinkProbability;
  const HnswIndex({required this.dimensions, this.neighborsPerNode, this.indexingSearchCount,
      this.distanceType, this.reparationBacklinkProbability, this.vectorCacheHintSizeKB});
}

enum ExternalPropertyType { int128, uuid, decimal128, flexMap, flexVector, json, bson, javaScript, jsonToNative,
  int128Vector, uuidVector, mongoId, mongoIdVector, mongoTimestamp, mongoBinary, mongoRegex }

class ExternalProperty {
  final ExternalPropertyType? type;
  final String? name;
  const ExternalProperty({this.type, this.name});
}

class ExternalName {
  final String name;
  const ExternalName({required this.name});
}
