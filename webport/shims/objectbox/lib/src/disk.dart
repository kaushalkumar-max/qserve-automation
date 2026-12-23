import 'dart:js_interop';
import 'dart:js_interop_unsafe';

/// The phone's storage, when the page offers one (window.qDisk): what the app saves goes there at once and is back when
/// the app is opened again, as on a phone. Without it (every other use of the web test build) data lives in memory only.
class QDisk {
  static JSObject? get _js {
    try {
      final JSAny? d = globalContext['qDisk'];
      return d == null ? null : d as JSObject;
    } catch (_) {
      return null;
    }
  }

  static bool get on => _js != null;

  /// rows: a JSON list of [id, [slot, value, slot, value, ...], {relation: [target ids]}]
  static void put(String store, String entity, String rows) => _js?.callMethod<JSAny?>('put'.toJS, store.toJS, entity.toJS, rows.toJS);
  static void remove(String store, String entity, int id) => _js?.callMethod<JSAny?>('remove'.toJS, store.toJS, entity.toJS, id.toJS);
  static void clear(String store, String entity) => _js?.callMethod<JSAny?>('clear'.toJS, store.toJS, entity.toJS);

  /// everything kept for this store: a JSON list of [entity, rows], or '' when there is nothing
  static String load(String store) {
    try {
      final JSAny? r = _js?.callMethod<JSAny?>('load'.toJS, store.toJS);
      return r == null ? '' : (r as JSString).toDart;
    } catch (_) {
      return '';
    }
  }
}
