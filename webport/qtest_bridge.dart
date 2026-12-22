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

class _QNode {
  _QNode(this.kind, String text, this.rect, {this.tap, this.ctl, this.onChanged, this.onSubmitted, this.onDone, this.enabled = true, this.hint = ''})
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
}

final List<_QNode> _qNodes = <_QNode>[];
final List<ScrollableState> _qScrolls = <ScrollableState>[];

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
    return r == null || r.isCurrent;
  } catch (_) {
    return true;
  }
}

String _scan() {
  _qNodes.clear();
  _qScrolls.clear();
  final Element? root = WidgetsBinding.instance.rootElement;
  if (root == null) return '[]';
  final List<Map<String, Object?>> out = <Map<String, Object?>>[];
  final Size screen = WidgetsBinding.instance.platformDispatcher.views.first.physicalSize /
      WidgetsBinding.instance.platformDispatcher.views.first.devicePixelRatio;

  void add(_QNode n, double sy, {Object? value}) {
    _qNodes.add(n);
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
      'cy': (n.rect.top + sy).round(),
      'on': n.rect.overlaps(Offset.zero & screen),
      'enabled': n.enabled,
      if (value != null) 'value': value,
    });
  }

  // walk top-down; a tappable inside another tappable of the same size is the same button (InkWell -> GestureDetector)
  void walk(Element e, Rect? tapRect, String fieldLabel, double sy) {
    final Widget w = e.widget;
    if (w is Offstage && w.offstage) return;
    if (w is Visibility && !w.visible) return;
    double nextSy = sy;
    if (w is Scrollable && e is StatefulElement && axisDirectionToAxis(w.axisDirection) == Axis.vertical) {
      final State<StatefulWidget> s = e.state;
      if (s is ScrollableState) {
        try {
          nextSy = s.position.pixels;
          if (_isCurrent(e)) _qScrolls.add(s);
        } catch (_) {}
      }
    }
    Rect? nextTap = tapRect;
    String nextLabel = fieldLabel;
    VoidCallback? tap;
    bool enabled = true;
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
      if (f != null) tap = () => f(!(w.value ?? false));
    } else if (w is Switch) {
      final ValueChanged<bool>? f = w.onChanged;
      if (f != null) tap = () => f(!w.value);
    }
    if (tap != null || (w is ButtonStyleButton || w is IconButton)) {
      final Rect? r = _rectOf(e);
      if (r != null && r.width > 0 && r.height > 0) {
        final bool same = tapRect != null && (r.topLeft - tapRect.topLeft).distance < 1.5 && (r.width - tapRect.width).abs() < 1.5 && (r.height - tapRect.height).abs() < 1.5;
        if (!same && _isCurrent(e)) add(_QNode('button', _textUnder(e), r, tap: tap, enabled: enabled && tap != null), sy);
        nextTap = r;
      }
    }
    if (w is TextField) {
      final InputDecoration? d = w.decoration;
      nextLabel = (d?.labelText ?? d?.hintText ?? '').toString();
    }
    if (w is EditableText) {
      final Rect? r = _rectOf(e);
      if (r != null && _isCurrent(e)) {
        add(_QNode('input', fieldLabel, r, ctl: w.controller, onChanged: w.onChanged, onSubmitted: w.onSubmitted,
            onDone: w.onEditingComplete, enabled: !w.readOnly, hint: fieldLabel), sy, value: w.controller.text);
      }
      return;
    }
    if (w is RichText) {
      final Rect? r = _rectOf(e);
      final String t = w.text.toPlainText().replaceAll(RegExp(r'\s+'), ' ').trim();
      if (r != null && _stripIcons(t).isNotEmpty && _isCurrent(e)) add(_QNode('text', t, r), sy);
      return;
    }
    e.visitChildren((Element c) => walk(c, nextTap, nextLabel, nextSy));
  }

  walk(root, null, '', 0);
  return jsonEncode(out);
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

/// true while a dashboard test runs: the app then saves only when SAVE / Submit is pressed, never in the background.
bool qtestHold() {
  final JSAny? v = _fromParent('__qTesting');
  try {
    return v != null && v.dartify() == true;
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
