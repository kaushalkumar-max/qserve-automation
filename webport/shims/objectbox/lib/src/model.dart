import 'dart:typed_data';

import 'package:flat_buffers/flat_buffers.dart' as fb;

import 'relations.dart';
import 'store.dart';

class IdUid {
  final int id;
  final int uid;
  const IdUid(this.id, this.uid);
  const IdUid.empty() : id = 0, uid = 0;
  @override
  String toString() => '$id:$uid';
}

class ModelProperty {
  final IdUid id;
  final String name;
  final int type;
  final int flags;
  final IdUid? indexId;
  final String? relationTarget;
  final Object? hnswParams;
  final int? externalType;
  final String? externalName;
  ModelProperty({required this.id, required this.name, required this.type, required this.flags,
      this.indexId, this.relationTarget, this.hnswParams, this.externalType, this.externalName});

  /// FlatBuffers vtable slot the generated objectToFB writes this property to.
  int get slot => id.id - 1;
}

class ModelRelation {
  final IdUid id;
  final String name;
  final IdUid targetId;
  final int? externalType;
  final String? externalName;
  ModelRelation({required this.id, required this.name, required this.targetId, this.externalType, this.externalName});
}

class ModelBacklink {
  final String name;
  final String srcEntity;
  final String srcField;
  ModelBacklink({required this.name, required this.srcEntity, required this.srcField});
}

class ModelEntity {
  final IdUid id;
  final String name;
  final IdUid lastPropertyId;
  final int flags;
  final List<ModelProperty> properties;
  final List<ModelRelation> relations;
  final List<ModelBacklink> backlinks;
  final String? externalName;
  ModelEntity({required this.id, required this.name, required this.lastPropertyId, required this.flags,
      required this.properties, required this.relations, required this.backlinks, this.externalName});
}

class ModelInfo {
  final List<ModelEntity> entities;
  final IdUid lastEntityId, lastIndexId, lastRelationId, lastSequenceId;
  final List<int> retiredEntityUids, retiredIndexUids, retiredPropertyUids, retiredRelationUids;
  final int modelVersion, modelVersionParserMinimum, version;
  ModelInfo({
    required this.entities,
    this.lastEntityId = const IdUid.empty(),
    this.lastIndexId = const IdUid.empty(),
    this.lastRelationId = const IdUid.empty(),
    this.lastSequenceId = const IdUid.empty(),
    this.retiredEntityUids = const [],
    this.retiredIndexUids = const [],
    this.retiredPropertyUids = const [],
    this.retiredRelationUids = const [],
    this.modelVersion = 5,
    this.modelVersionParserMinimum = 5,
    this.version = 1,
  });
}

class EntityDefinition<T> {
  final ModelEntity model;
  final List<ToOne> Function(T) toOneRelations;
  final Map<RelInfo, ToMany> Function(T) toManyRelations;
  final int? Function(T) getId;
  final void Function(T, int) setId;
  final int Function(T, fb.Builder) objectToFB;
  final T Function(Store, ByteData) objectFromFB;
  EntityDefinition({required this.model, required this.toOneRelations, required this.toManyRelations,
      required this.getId, required this.setId, required this.objectToFB, required this.objectFromFB});

  Type type() => T;

  // the phone's storage (disk.dart), with this entity's own type
  void saveRows(Store store, Iterable<int> ids) => store.box<T>().saveRows(ids);
  void restoreRows(Store store, List rows) => store.box<T>().restoreRows(rows);
  void relinkRows(Store store, List rows) => store.box<T>().relinkRows(rows);
}

class ModelDefinition {
  final ModelInfo model;
  final Map<Type, EntityDefinition> bindings;
  const ModelDefinition(this.model, this.bindings);
}
