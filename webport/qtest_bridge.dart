// QServe web TEST build only (added by webport/patch_app.py; never in the APK).
// A bridge for the test driver: the app's own widgets, read and pressed directly, like the simulator's page.
//   qtestDart.scan()            -> JSON: every tappable widget, text box and text on the current screen
//                                  (id, kind, label, rect, enabled, value), ids valid until the next scan
//   qtestDart.press(id)         -> runs that widget's own onTap / onPressed (the code a finger triggers)
//   qtestDart.setText(id, v)    -> puts v in that text box's controller and calls its onChanged
//   qtestDart.submit(id)        -> the box's onSubmitted / onEditingComplete (keyboard "done")
//   qtestDart.frameIdle()       -> true when no frame or animation is pending
//   qtestDart.speed(f)          -> animation speed (timeDilation); 1 = normal, 0.05 = 20x faster
//   qtestDart.scrollBy(dy)      -> scrolls the main list/grid of the screen by dy px (jumpTo, clamped); JSON {moved, pixels, max}
//   qtestDart.scan2()           -> JSON {v, route:{kind,name,first,settled}, lists:[{i,count,first,last,cols,pixels,max,view,on}], nodes:[...]}
//                                  every node also says where it lives: list + item (row / tile number of a list or
//                                  grid, also when it is off screen), table + row + col, checked (tick boxes),
//                                  max (how many digits a text box takes), over (a toast, not part of the page)
//   qtestDart.showItem(l, i)    -> brings item i of list l on screen (exact place, no guessing) so that it is built
//   qtestDart.toEnd(l)          -> scrolls list l to its very end (lists that load more pages do so there)
//   qtestDart.back()            -> the phone's Back button: closes the top pop-up / sheet / page ('root' = nothing to close)
//   every scanned node also has cy: its top in the scrolled content (screen top + the list's offset) - the same
//   tile keeps the same cy wherever the list is scrolled, so tiles with the same name can still be told apart
// Only the framework is used (no app classes), so it works whatever the app's screens are.
import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';

class _QNode {
  _QNode(this.kind, String text, this.rect, {this.tap, this.ctl, this.onChanged, this.onSubmitted, this.onDone, this.enabled = true, this.hint = '', this.checked, this.max})
      : label = _stripIcons(text),
        icon = _iconOf(text);
  final String kind; // button | input | text
  final String label; // the words only (icon characters taken out)
  final String icon; // what icon the button carries: delete, add, remove, back, menu... or its code; '' = none
  final Rect rect;
  final VoidCallback? tap;
  final TextEditingController? ctl;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final VoidCallback? onDone;
  final bool enabled;
  final String hint;
  final bool? checked; // tick boxes and switches
  final int? max; // digits / letters a text box takes (null = no limit)
}

/// Where the walk is: the tap area above, the text box's label, the scroll offset, and the list item / table cell.
class _QCtx {
  const _QCtx({this.tap, this.field = '', this.sy = 0, this.scroll, this.list = -1, this.item = -1, this.table = -1, this.row = -1, this.col = -1});
  final Rect? tap;
  final String field;
  final double sy;
  final ScrollableState? scroll;
  final int list, item, table, row, col;
  _QCtx copy({Rect? tap, String? field, double? sy, ScrollableState? scroll, int? list, int? item, int? table, int? row, int? col}) => _QCtx(
        tap: tap ?? this.tap,
        field: field ?? this.field,
        sy: sy ?? this.sy,
        scroll: scroll ?? this.scroll,
        list: list ?? this.list,
        item: item ?? this.item,
        table: table ?? this.table,
        row: row ?? this.row,
        col: col ?? this.col,
      );
}

/// A list or grid that builds its rows / tiles on demand.
class _QList {
  _QList(this.element, this.scroll);
  final SliverMultiBoxAdaptorElement element;
  final ScrollableState? scroll;
}

final List<_QNode> _qNodes = <_QNode>[];
final List<ScrollableState> _qScrolls = <ScrollableState>[];
final List<_QList> _qLists = <_QList>[];
int _qTables = 0;
ModalRoute<dynamic>? _qRoute; // the page, sheet or pop-up on top

Rect? _rectOf(Element e) {
  final RenderObject? ro = e.renderObject;
  if (ro is RenderBox && ro.attached && ro.hasSize) {
    try {
      return ro.localToGlobal(Offset.zero) & ro.size;
    } catch (_) {
      return null;
    }
  }
  return null;
}

bool _isIconRune(int r) => (r >= 0xe000 && r <= 0xf8ff) || (r >= 0xf0000 && r <= 0x10fffd);

String _stripIcons(String s) {
  if (!s.runes.any(_isIconRune)) return s;
  return String.fromCharCodes(s.runes.where((int r) => !_isIconRune(r))).replaceAll(RegExp(r'\s+'), ' ').trim();
}

final Map<int, String> _iconNames = <int, String>{
  for (final IconData i in const <IconData>[Icons.delete, Icons.delete_outline, Icons.delete_outlined, Icons.delete_outline_outlined, Icons.delete_outline_rounded, Icons.delete_rounded, Icons.delete_forever]) i.codePoint: 'delete',
  for (final IconData i in const <IconData>[Icons.arrow_back, Icons.arrow_back_ios, Icons.arrow_back_ios_new, Icons.chevron_left]) i.codePoint: 'back',
  for (final IconData i in const <IconData>[Icons.edit, Icons.edit_outlined, Icons.edit_note]) i.codePoint: 'edit',
  for (final IconData i in const <IconData>[Icons.info, Icons.info_outline, Icons.info_outlined]) i.codePoint: 'info',
  Icons.add.codePoint: 'add',
  Icons.remove.codePoint: 'remove',
  Icons.menu.codePoint: 'menu',
  Icons.close.codePoint: 'close',
  Icons.search.codePoint: 'search',
  Icons.home.codePoint: 'home',
  Icons.check.codePoint: 'check',
  Icons.chevron_right.codePoint: 'next',
  0xf068: 'remove', 0xf067: 'add', 0xf2ed: 'delete', 0xf1f8: 'delete', 0xf060: 'back', 0xf00d: 'close', // Font Awesome
};

String _iconOf(String s) {
  for (final int r in s.runes) {
    if (_isIconRune(r)) return _iconNames[r] ?? r.toRadixString(16);
  }
  return '';
}

String _textUnder(Element e, [int max = 160]) {
  final StringBuffer b = StringBuffer();
  void walk(Element x) {
    if (b.length > max) return;
    final Widget w = x.widget;
    if (w is RichText) {
      b.write(w.text.toPlainText());
      b.write(' ');
      return;
    }
    if (w is Icon && (w.semanticLabel ?? '').isNotEmpty) {
      b.write(w.semanticLabel);
      b.write(' ');
    }
    x.visitChildren(walk);
  }
  walk(e);
  return b.toString().replaceAll(RegExp(r'\s+'), ' ').trim();
}

bool _isCurrent(Element e) {
  try {
    final ModalRoute<dynamic>? r = ModalRoute.of(e);
    if (r != null && r.isCurrent) _qRoute = r;
    return r == null || r.isCurrent;
  } catch (_) {
    return true;
  }
}

List<Map<String, Object?>> _scanNodes() {
  _qNodes.clear();
  _qScrolls.clear();
  _qLists.clear();
  _qTables = 0;
  _qRoute = null;
  final Element? root = WidgetsBinding.instance.rootElement;
  final List<Map<String, Object?>> out = <Map<String, Object?>>[];
  if (root == null) return out;
  final Size screen = WidgetsBinding.instance.platformDispatcher.views.first.physicalSize /
      WidgetsBinding.instance.platformDispatcher.views.first.devicePixelRatio;

  void add(Element e, _QNode n, _QCtx c, {Object? value}) {
    _qNodes.add(n);
    bool over = false;
    try {
      over = ModalRoute.of(e) == null;
    } catch (_) {}
    out.add(<String, Object?>{
      'id': _qNodes.length - 1,
      'kind': n.kind,
      'label': n.label,
      if (n.icon.isNotEmpty) 'icon': n.icon,
      'hint': n.hint,
      'x': n.rect.left.round(),
      'y': n.rect.top.round(),
      'w': n.rect.width.round(),
      'h': n.rect.height.round(),
      'cy': (n.rect.top + c.sy).round(),
      'on': n.rect.overlaps(Offset.zero & screen),
      'enabled': n.enabled,
      if (value != null) 'value': value,
      if (n.checked != null) 'checked': n.checked,
      if (n.max != null) 'max': n.max,
      if (c.list >= 0) 'list': c.list,
      if (c.item >= 0) 'item': c.item,
      if (c.table >= 0) 'table': c.table,
      if (c.row >= 0) 'row': c.row,
      if (c.col >= 0) 'col': c.col,
      if (over) 'over': true,
    });
  }

  // walk top-down; a tappable inside another tappable of the same size is the same button (InkWell -> GestureDetector)
  void walk(Element e, _QCtx c) {
    final Widget w = e.widget;
    if (w is Offstage && w.offstage) return;
    if (w is Visibility && !w.visible) return;
    if (w is Overlay) {
      // pages fully covered by another page are kept alive but not shown: leave them out
      e.visitChildren((Element theater) => theater.debugVisitOnstageChildren((Element x) => walk(x, c)));
      return;
    }
    _QCtx n = c;
    if (w is Scrollable && e is StatefulElement) {
      final State<StatefulWidget> s = e.state;
      if (s is ScrollableState) {
        try {
          final bool vertical = axisDirectionToAxis(w.axisDirection) == Axis.vertical;
          n = n.copy(sy: vertical ? s.position.pixels : null, scroll: s);
          if (vertical && _isCurrent(e)) _qScrolls.add(s);
        } catch (_) {}
      }
    }
    if (e is SliverMultiBoxAdaptorElement) {
      if (!_isCurrent(e)) return;
      final int li = _qLists.length;
      _qLists.add(_QList(e, n.scroll));
      e.visitChildren((Element x) {
        final Object? at = x.slot;
        walk(x, n.copy(list: li, item: at is int ? at : -1));
      });
      return;
    }
    if (w is Table) {
      n = n.copy(table: _qTables++, row: -1, col: -1);
    } else if (n.table >= 0 && n.row < 0) {
      // the cell's own widget (often a tappable one) already sits on the cell's render object
      final Object? pd = e.renderObject?.parentData;
      if (pd is TableCellParentData && pd.y != null && pd.x != null) n = n.copy(row: pd.y, col: pd.x);
    }
    VoidCallback? tap;
    bool enabled = true;
    bool? checked;
    if (w is ButtonStyleButton) {
      tap = w.onPressed;
      enabled = w.onPressed != null;
    } else if (w is IconButton) {
      tap = w.onPressed;
      enabled = w.onPressed != null;
    } else if (w is FloatingActionButton) {
      tap = w.onPressed;
    } else if (w is ListTile) {
      tap = w.onTap;
      enabled = w.enabled && w.onTap != null;
    } else if (w is InkResponse) {
      tap = w.onTap;
    } else if (w is GestureDetector) {
      tap = w.onTap;
    } else if (w is Checkbox) {
      final ValueChanged<bool?>? f = w.onChanged;
      checked = w.value ?? false;
      if (f != null) tap = () => f(!(w.value ?? false));
    } else if (w is Switch) {
      final ValueChanged<bool>? f = w.onChanged;
      checked = w.value;
      if (f != null) tap = () => f(!w.value);
    }
    if (tap != null || (w is ButtonStyleButton || w is IconButton || w is Checkbox)) {
      final Rect? r = _rectOf(e);
      if (r != null && r.width > 0 && r.height > 0) {
        final Rect? tapRect = c.tap;
        final bool same = checked == null && tapRect != null && (r.topLeft - tapRect.topLeft).distance < 1.5 && (r.width - tapRect.width).abs() < 1.5 && (r.height - tapRect.height).abs() < 1.5;
        if (!same && _isCurrent(e)) add(e, _QNode('button', _textUnder(e), r, tap: tap, enabled: enabled && tap != null, checked: checked), n);
        n = n.copy(tap: r);
      }
    }
    if (w is TextField) {
      final InputDecoration? d = w.decoration;
      n = n.copy(field: (d?.labelText ?? d?.hintText ?? '').toString());
    }
    if (w is EditableText) {
      final Rect? r = _rectOf(e);
      if (r != null && _isCurrent(e)) {
        int? max;
        for (final TextInputFormatter f in w.inputFormatters ?? const <TextInputFormatter>[]) {
          if (f is LengthLimitingTextInputFormatter && f.maxLength != null && f.maxLength! > 0) max = f.maxLength;
        }
        add(e, _QNode('input', c.field, r, ctl: w.controller, onChanged: w.onChanged, onSubmitted: w.onSubmitted,
            onDone: w.onEditingComplete, enabled: !w.readOnly, hint: c.field, max: max), n, value: w.controller.text);
      }
      return;
    }
    if (w is RichText) {
      final Rect? r = _rectOf(e);
      final String t = w.text.toPlainText().replaceAll(RegExp(r'\s+'), ' ').trim();
      if (r != null && _stripIcons(t).isNotEmpty && _isCurrent(e)) add(e, _QNode('text', t, r), n);
      return;
    }
    final _QCtx down = n;
    e.visitChildren((Element x) => walk(x, down));
  }

  walk(root, const _QCtx());
  return out;
}

String _scan() => jsonEncode(_scanNodes());

Map<String, Object?> _listInfo(int i, Size screen) {
  final _QList l = _qLists[i];
  final SliverMultiBoxAdaptorWidget w = l.element.widget as SliverMultiBoxAdaptorWidget;
  int first = -1;
  int last = -1;
  l.element.visitChildren((Element c) {
    final Object? at = c.slot;
    if (at is int) {
      if (first < 0 || at < first) first = at;
      if (at > last) last = at;
    }
  });
  int cols = 1;
  if (w is SliverGrid) {
    final SliverGridDelegate g = w.gridDelegate;
    if (g is SliverGridDelegateWithFixedCrossAxisCount) cols = g.crossAxisCount;
  }
  final Map<String, Object?> m = <String, Object?>{'i': i, 'count': w.delegate.estimatedChildCount, 'first': first, 'last': last, 'cols': cols, 'grid': w is SliverGrid};
  try {
    final ScrollPosition? p = l.scroll?.position;
    if (p != null && p.hasContentDimensions) {
      m['pixels'] = p.pixels.round();
      m['max'] = p.maxScrollExtent.round();
      m['view'] = p.viewportDimension.round();
      m['vertical'] = p.axis == Axis.vertical;
    }
  } catch (_) {}
  return m;
}

String _scan2() {
  final List<Map<String, Object?>> nodes = _scanNodes();
  final Size screen = WidgetsBinding.instance.platformDispatcher.views.first.physicalSize /
      WidgetsBinding.instance.platformDispatcher.views.first.devicePixelRatio;
  final ModalRoute<dynamic>? r = _qRoute;
  final AnimationStatus? st = r?.animation?.status;
  return jsonEncode(<String, Object?>{
    'v': 2,
    'route': <String, Object?>{
      'kind': r == null ? '' : r is ModalBottomSheetRoute ? 'sheet' : r is RawDialogRoute ? 'dialog' : r is PopupRoute ? 'popup' : 'page',
      'name': r?.settings.name ?? '',
      'first': r?.isFirst ?? true,
      'settled': st == null || st == AnimationStatus.completed,
    },
    'lists': <Map<String, Object?>>[for (int i = 0; i < _qLists.length; i++) _listInfo(i, screen)],
    'nodes': nodes,
  });
}

/// Item [index] of list [li] (numbers of the last scan) on screen: the list jumps to the item's exact place.
String _showItem(int li, int index) {
  if (li < 0 || li >= _qLists.length) return jsonEncode(<String, Object?>{'ok': false, 'why': 'no such list'});
  final _QList l = _qLists[li];
  final ScrollPosition? p = l.scroll?.position;
  final RenderObject? ro = l.element.renderObject;
  if (p == null || !p.hasContentDimensions || ro is! RenderSliver) return jsonEncode(<String, Object?>{'ok': false, 'why': 'not scrollable'});
  double? top;
  double height = 0;
  try {
    if (ro is RenderSliverGrid) {
      final SliverGridGeometry g = ro.gridDelegate.getLayout(ro.constraints).getGeometryForChildIndex(index);
      top = ro.constraints.precedingScrollExtent + g.scrollOffset;
      height = g.mainAxisExtent;
    } else if (ro is RenderSliverFixedExtentBoxAdaptor && ro.itemExtent != null) {
      height = ro.itemExtent!;
      top = ro.constraints.precedingScrollExtent + height * index;
    } else {
      // rows of different heights: this row's own place when it is built, else by the average height of the built rows
      final Rect? view = _rectOf(l.scroll!.context as Element);
      double sum = 0;
      int n = 0;
      l.element.visitChildren((Element c) {
        final Object? at = c.slot;
        final Rect? r = _rectOf(c);
        if (at is! int || r == null || view == null) return;
        sum += r.height;
        n++;
        if (at == index) {
          top = p.pixels + r.top - view.top;
          height = r.height;
        }
      });
      if (top == null && n > 0) {
        height = sum / n;
        top = ro.constraints.precedingScrollExtent + height * index;
      }
    }
  } catch (_) {}
  if (top == null) return jsonEncode(<String, Object?>{'ok': false, 'why': 'no place for the item'});
  final double before = p.pixels;
  if (top! < before - 1 || top! + height > before + p.viewportDimension + 1) {
    p.jumpTo((top! - 8).clamp(p.minScrollExtent, p.maxScrollExtent).toDouble());
  }
  return jsonEncode(<String, Object?>{'ok': true, 'moved': (p.pixels - before).abs() > 0.5, 'pixels': p.pixels.round(), 'max': p.maxScrollExtent.round()});
}

/// The very end of list [li]: lists that load page after page ask for the next page exactly there.
String _toEnd(int li) {
  if (li < 0 || li >= _qLists.length) return jsonEncode(<String, Object?>{'ok': false});
  final ScrollPosition? p = _qLists[li].scroll?.position;
  if (p == null || !p.hasContentDimensions) return jsonEncode(<String, Object?>{'ok': false});
  if (p.maxScrollExtent - p.pixels < 1 && p.maxScrollExtent > 4) p.jumpTo(p.maxScrollExtent - 3);
  p.jumpTo(p.maxScrollExtent);
  return jsonEncode(<String, Object?>{'ok': true, 'pixels': p.pixels.round(), 'max': p.maxScrollExtent.round()});
}

NavigatorState? _navigator() {
  NavigatorState? found;
  void visit(Element e) {
    if (found != null) return;
    if (e is StatefulElement && e.state is NavigatorState) {
      found = e.state as NavigatorState;
      return;
    }
    e.visitChildren(visit);
  }

  WidgetsBinding.instance.rootElement?.visitChildren(visit);
  return found;
}

/// The phone's Back button.
String _back() {
  final NavigatorState? n = _navigator();
  if (n == null) return 'none';
  if (!n.canPop()) return 'root';
  n.maybePop();
  return 'popped';
}

String _scrollBy(double dy) {
  _scan();
  ScrollableState? best;
  double area = 0;
  for (final ScrollableState s in _qScrolls) {
    try {
      final ScrollPosition p = s.position;
      if (!p.hasContentDimensions || p.maxScrollExtent <= p.minScrollExtent) continue;
      final RenderObject? ro = s.context.findRenderObject();
      final double a = ro is RenderBox && ro.hasSize ? ro.size.width * ro.size.height : 0;
      if (a > area) {
        area = a;
        best = s;
      }
    } catch (_) {}
  }
  if (best == null) return jsonEncode(<String, Object?>{'moved': false, 'pixels': 0, 'max': 0});
  final ScrollPosition p = best.position;
  final double before = p.pixels;
  final double to = (before + dy).clamp(p.minScrollExtent, p.maxScrollExtent).toDouble();
  p.jumpTo(to);
  return jsonEncode(<String, Object?>{'moved': (p.pixels - before).abs() > 0.5, 'pixels': p.pixels.round(), 'max': p.maxScrollExtent.round()});
}

bool _press(int id) {
  if (id < 0 || id >= _qNodes.length) return false;
  final VoidCallback? f = _qNodes[id].tap;
  if (f == null) return false;
  f();
  return true;
}

bool _setText(int id, String v) {
  if (id < 0 || id >= _qNodes.length) return false;
  final _QNode n = _qNodes[id];
  final TextEditingController? c = n.ctl;
  if (c == null) return false;
  c.value = TextEditingValue(text: v, selection: TextSelection.collapsed(offset: v.length));
  n.onChanged?.call(v);
  return true;
}

bool _submit(int id) {
  if (id < 0 || id >= _qNodes.length) return false;
  final _QNode n = _qNodes[id];
  if (n.onSubmitted != null) {
    n.onSubmitted!(n.ctl?.text ?? '');
    return true;
  }
  if (n.onDone != null) {
    n.onDone!();
    return true;
  }
  return false;
}

void qtestInstall() {
  if (!kIsWeb) return;
  final JSObject q = JSObject();
  q['scan'] = (() => _scan().toJS).toJS;
  q['scan2'] = (() => _scan2().toJS).toJS;
  q['showItem'] = ((JSNumber l, JSNumber i) => _showItem(l.toDartInt, i.toDartInt).toJS).toJS;
  q['toEnd'] = ((JSNumber l) => _toEnd(l.toDartInt).toJS).toJS;
  q['back'] = (() => _back().toJS).toJS;
  q['press'] = ((JSNumber id) => _press(id.toDartInt).toJS).toJS;
  q['setText'] = ((JSNumber id, JSString v) => _setText(id.toDartInt, v.toDart).toJS).toJS;
  q['submit'] = ((JSNumber id) => _submit(id.toDartInt).toJS).toJS;
  q['scrollBy'] = ((JSNumber dy) => _scrollBy(dy.toDartDouble).toJS).toJS;
  q['frameIdle'] = (() => (SchedulerBinding.instance.transientCallbackCount == 0 && !SchedulerBinding.instance.hasScheduledFrame).toJS).toJS;
  q['speed'] = ((JSNumber f) {
    final double v = f.toDartDouble;
    timeDilation = v > 0 ? v : 1.0;
  }).toJS;
  globalContext['qtestDart'] = q;
}


/// The Excel the app makes for "export cart" (menu, the icon beside the version). A phone writes it into its Download
/// folder, inside a ZIP with a password; a browser has no such folder, so the page gets the same Excel instead.
void qtestExported(String name, List<int> bytes) {
  if (!kIsWeb) return;
  try {
    final JSObject o = JSObject();
    o['name'] = name.toJS;
    o['at'] = DateTime.now().millisecondsSinceEpoch.toJS;
    o['bytes'] = Uint8List.fromList(bytes).toJS;
    final JSAny? f = globalContext['qtestExport'];
    if (f != null) (f as JSFunction).callAsFunction(null, o);
  } catch (e) {
    // ignore: avoid_print
    print('[export] not handed to the page: ' + e.toString());
  }
}


// ---------- what the dashboard's phone tells the app (web test build only) ----------
JSAny? _fromParent(String name) {
  try {
    final JSAny? p = globalContext['parent'];
    if (p == null) return null;
    return (p as JSObject)[name];
  } catch (_) {
    return null;
  }
}

/// a switch the dashboard set on this phone's own page (not set = false)
bool _ownFlag(String name) {
  try {
    final JSAny? v = globalContext[name];
    return v != null && v.dartify() == true;
  } catch (_) {
    return false;
  }
}

/// true when the dashboard keeps this phone's data (a tradeshow test): the app is then opened by its own rules
bool qtestKept() {
  try {
    return globalContext['qDisk'] != null;
  } catch (_) {
    return false;
  }
}

/// true while the dashboard has switched this phone's internet off: the app's own online check then says "offline",
/// exactly as on a phone (it looks every 10 seconds, and at once when the wifi goes off or on)
bool qtestOffline() => _ownFlag('__qOffline');

/// true in the dashboard's phone: the app then saves only when SAVE / Submit is pressed, never by itself in the background.
/// (Opened on its own, outside the dashboard, it saves as on a phone.)
bool qtestHold() {
  if (_ownFlag('__qSyncOn')) return false; // a tradeshow test: the app saves by itself every 5 minutes, as on a phone
  final JSAny? v = _fromParent('__qPortal');
  try {
    return v != null && v.dartify() is String;
  } catch (_) {
    return false;
  }
}

double _inset(String name) {
  final JSAny? v = _fromParent(name);
  try {
    final Object? d = v?.dartify();
    return d is num ? d.toDouble() : 0;
  } catch (_) {
    return 0;
  }
}

/// Around everything the app shows, whichever part of it is running (QServe or its Open Portal library).
Widget qtestRoot(Widget app) => Builder(builder: (BuildContext c) => qtestFrame(c, app));

/// The phone frame's status bar, given to the app the way a real phone does it: as the screen's safe area. App bars
/// then draw their colour behind the status bar and start their content below it.
Widget qtestFrame(BuildContext context, Widget? child) {
  final Widget c = child ?? const SizedBox();
  final double top = _inset('__qTop');
  if (top <= 0) return c;
  final MediaQueryData mq = MediaQuery.of(context);
  return MediaQuery(
    data: mq.copyWith(padding: mq.padding.copyWith(top: top), viewPadding: mq.viewPadding.copyWith(top: top)),
    child: c,
  );
}
