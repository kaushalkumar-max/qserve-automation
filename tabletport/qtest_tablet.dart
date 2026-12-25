
// ================= the tablet part (tabletport/qtest_tablet.dart) =================
// "QServe Test": the QServe app as it is, with this file beside it. It gives every button, box and row its ID (the scan of the web
// build), presses them when a test asks for it, and talks to the test dashboard over the internet. Nothing in the app is changed
// or switched off: it saves in the background, backs up the cart, asks the internet and opens the camera like the store app.

const String _qLineUrl = 'wss://iswxmlqbhndhhetvicfy.supabase.co/realtime/v1/websocket?apikey=sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ&vsn=1.0.0';
const MethodChannel _qNative = MethodChannel('qtest');
const int _qPart = 150000; // the longest message; a longer one goes in parts

int _ms() => DateTime.now().millisecondsSinceEpoch;
String _pack(String s) => base64Encode(gzip.encode(utf8.encode(s)));

Map<String, Object?> _qInfo = <String, Object?>{};
Map<String, dynamic> _qSaved = <String, dynamic>{};
File? _qFile;
String _qCode = '';
String _qOwner = ''; // the dashboard that drives this tablet
int _qDone = 0; // its last command that was carried out
int _qBoots = 0;
int _qHeard = 0; // when a dashboard was heard last
int _qDrivenAt = 0; // when the last command came
int _qTags = 0; // codes the camera is still going to see

/// a dashboard is driving this tablet at the moment
bool get _qDriven => _ms() - _qDrivenAt < 90000;
bool get _watched => _ms() - _qHeard < 70000;

void _keep() {
  try {
    _qSaved = <String, dynamic>{'owner': _qOwner, 'done': _qDone, 'boots': _qBoots};
    _qFile?.writeAsStringSync(jsonEncode(_qSaved), flush: true);
  } catch (_) {}
}

/// what goes wrong here, for the dashboard
final List<String> _qLog = <String>[];
void _note(String line) {
  _qLog.add('${DateTime.now().toIso8601String().substring(11, 23)} ${line.length > 300 ? line.substring(0, 300) : line}');
  if (_qLog.length > 100) _qLog.removeAt(0);
}

/// Called before the app starts: waits until the app has built its own connection to Flutter, then begins. It never creates or
/// replaces anything of the app.
void qtestWatch() {
  Timer.periodic(const Duration(milliseconds: 60), (Timer t) {
    try {
      WidgetsBinding.instance;
    } catch (_) {
      return;
    }
    t.cancel();
    unawaited(_begin());
  });
}

Future<void> _begin() async {
  try {
    Map<Object?, Object?> i = <Object?, Object?>{};
    for (int k = 0; i.isEmpty && k < 400; k++) {
      try {
        i = await _qNative.invokeMethod<Map<Object?, Object?>>('info') ?? i;
      } on MissingPluginException {
        await Future<void>.delayed(const Duration(milliseconds: 150)); // Android's side is not there yet
      }
    }
    _qInfo = i.map((Object? k, Object? v) => MapEntry<String, Object?>('$k', v));
    _qFile = File('${_qInfo.remove('files')}/qtest.json');
    try {
      _qSaved = jsonDecode(_qFile!.readAsStringSync()) as Map<String, dynamic>;
    } catch (_) {}
    _qCode = '${_qInfo['code'] ?? ''}';
    _qOwner = '${_qSaved['owner'] ?? ''}';
    _qDone = (_qSaved['done'] as num?)?.toInt() ?? 0;
    _qBoots = ((_qSaved['boots'] as num?)?.toInt() ?? 0) + 1;
    _keep();
    if (_qOwner.isNotEmpty) _qHeard = _qDrivenAt = _ms();
    _qNative.setMethodCallHandler((MethodCall c) async {
      if (c.method == 'tags') _qTags = (c.arguments as num).toInt();
      if (c.method == 'page') _qOther = c.arguments != true;
    });
    SchedulerBinding.instance.addPersistentFrameCallback((_) {
      _qFrame++;
      _qZone = Zone.current;
    });
    Timer.periodic(const Duration(milliseconds: 60), (_) => _tick());
    Timer.periodic(const Duration(seconds: 10), (_) => _vitals());
    unawaited(_qLine.run());
  } catch (e) {
    _note('start: $e');
  }
}

/// Where the app's own code runs (its guarded zone, seen while it draws): what a test presses runs there too, so that an error
/// goes to the app's own error handling, as after a finger.
Zone _qZone = Zone.root;
void _inAppRun(void Function() f) => _qZone.runGuarded(f);
T? _inApp<T>(T Function() f) {
  T? r;
  _qZone.runGuarded(() {
    r = f();
  });
  return r;
}

// ---------- a look at the screen ----------
int _qSpin = 0; // round "please wait" signs on the screen (not those of a picture that is loading)

void _spinner(Element e) {
  bool picture = false;
  e.visitAncestorElements((Element a) {
    picture = a.widget is CachedNetworkImage || a.widget is Image;
    return !picture;
  });
  if (!picture) _qSpin++;
}

class _QLook {
  _QLook(this.no, this.nodes, this.maps, this.json);
  final int no;
  final List<_QNode> nodes;
  final List<Map<String, Object?>> maps;
  final String json;
}

int _qFrame = 0; // pictures drawn so far
int _qLookFrame = -1;
int _qLookAt = 0;
int _qEvery = 120; // at most one look in this time (a slow tablet gets more time)
int _qLookNo = 0;
String _qTold = ''; // the screen the dashboard knows
_QLook? _qNow;
final List<_QLook> _qLooks = <_QLook>[]; // the last ones the dashboard has been told

_QLook _look() {
  if (_qNow != null && _qLookFrame == _qFrame && !SchedulerBinding.instance.hasScheduledFrame) return _qNow!;
  final Stopwatch w = Stopwatch()..start();
  _qSpin = 0;
  final List<Map<String, Object?>> maps = _scanNodes();
  final Iterable<ui.FlutterView> views = WidgetsBinding.instance.platformDispatcher.views;
  final Size screen = views.isEmpty ? const Size(600, 1000) : views.first.physicalSize / views.first.devicePixelRatio;
  final ModalRoute<dynamic>? r = _qRoute;
  final AnimationStatus? st = r?.animation?.status;
  final String json = jsonEncode(<String, Object?>{
    'v': 2,
    'size': <int>[screen.width.round(), screen.height.round()],
    'route': <String, Object?>{
      'kind': r == null ? '' : r is ModalBottomSheetRoute ? 'sheet' : r is RawDialogRoute ? 'dialog' : r is PopupRoute ? 'popup' : 'page',
      'name': _safe(r?.settings.name ?? ''),
      'first': r?.isFirst ?? true,
      'settled': st == null || st == AnimationStatus.completed,
    },
    'lists': <Map<String, Object?>>[for (int i = 0; i < _qLists.length; i++) _listInfo(i, screen)],
    'nodes': maps,
  });
  _qLookFrame = _qFrame;
  _qLookAt = _ms();
  _qEvery = max(120, min(800, w.elapsedMilliseconds * 6));
  return _qNow = _QLook(_qLookNo, List<_QNode>.of(_qNodes), maps, json);
}

String _safe(String route) => route.contains('?') ? route.substring(0, route.indexOf('?')) : route;

/// the same thing on the screen of this moment as node [id] of the look the dashboard had when it decided to press it
_QNode? _same(int look, int id) {
  Map<String, Object?>? m;
  for (final _QLook l in _qLooks) {
    if (l.no == look && id >= 0 && id < l.maps.length) m = l.maps[id];
  }
  if (m == null) return null;
  final _QLook now = _look();
  int best = -1;
  double far = 1e9;
  for (int pass = 0; pass < 2 && best < 0; pass++) {
    for (int i = 0; i < now.maps.length; i++) {
      final Map<String, Object?> x = now.maps[i];
      if (x['kind'] != m['kind'] || x['icon'] != m['icon'] || x['item'] != m['item'] || x['row'] != m['row'] || x['col'] != m['col']) continue;
      if (pass == 0 && x['label'] != m['label']) continue;
      final double d = ((x['x']! as int) - (m['x']! as int)).abs() + ((x['cy']! as int) - (m['cy']! as int)).abs().toDouble();
      if (d > (pass == 0 ? 600 : 6)) continue; // another name is the same thing only on the same spot (a counter on a button)
      if (d < far) {
        far = d;
        best = i;
      }
    }
  }
  return best < 0 ? null : now.nodes[best];
}

/// false while another page of Android is in front (the camera page of the scanner). A small window of Android on top of the app
/// (a message about the battery or an update) only takes the focus away: the app goes on, and so does the test
bool _qOther = false;
bool get _front {
  final AppLifecycleState? s = WidgetsBinding.instance.lifecycleState;
  return !_qOther && (s == null || s == AppLifecycleState.resumed || s == AppLifecycleState.inactive);
}

bool _idleNow() => _front && SchedulerBinding.instance.transientCallbackCount == 0 && !SchedulerBinding.instance.hasScheduledFrame;
int _busyNow() => !_front || _qSpin > 0 ? 1 : 0;

Future<void> _frames(int n) async {
  for (int i = 0; i < n; i++) {
    if (!_front) return;
    await SchedulerBinding.instance.endOfFrame.timeout(const Duration(milliseconds: 350), onTimeout: () {});
  }
}

// ---------- the line to the dashboard ----------
final _QLine _qLine = _QLine();

class _QLine {
  WebSocket? _ws;
  int _ref = 0;
  String _join = '';
  bool joined = false;
  int _part = 0;
  final Map<String, List<String?>> _parts = <String, List<String?>>{};
  final List<List<dynamic>> queue = <List<dynamic>>[];
  bool _working = false;
  bool sentIdle = false;
  int sentBusy = -1;
  int sentTags = 0;

  String get _topic => 'realtime:qserve-tablet-$_qCode';

  Future<void> run() async {
    int wait = 1;
    while (true) {
      Timer? beat;
      try {
        final WebSocket ws = await WebSocket.connect(_qLineUrl, compression: CompressionOptions.compressionOff).timeout(const Duration(seconds: 15));
        _ws = ws;
        ws.pingInterval = const Duration(seconds: 12);
        _join = '${++_ref}';
        ws.add(jsonEncode(<String, Object?>{
          'topic': _topic,
          'event': 'phx_join',
          'payload': <String, Object?>{
            'config': <String, Object?>{
              'broadcast': <String, Object?>{'ack': false, 'self': false},
              'presence': <String, Object?>{'key': ''},
              'postgres_changes': <Object?>[],
              'private': false,
            },
          },
          'ref': _join,
          'join_ref': _join,
        }));
        beat = Timer.periodic(const Duration(seconds: 20), (_) {
          try {
            ws.add(jsonEncode(<String, Object?>{'topic': 'phoenix', 'event': 'heartbeat', 'payload': <String, Object?>{}, 'ref': '${++_ref}'}));
          } catch (_) {}
        });
        await for (final dynamic m in ws) {
          wait = 1;
          if (m is String) _heard(m);
        }
      } catch (e) {
        _note('line: $e');
      }
      beat?.cancel();
      _ws = null;
      joined = false;
      await Future<void>.delayed(Duration(seconds: wait));
      wait = min(wait * 2, 15);
    }
  }

  void _heard(String s) {
    Map<String, dynamic> m;
    try {
      m = jsonDecode(s) as Map<String, dynamic>;
    } catch (_) {
      return;
    }
    if (m['topic'] != _topic) return;
    if (m['event'] == 'phx_reply' && m['ref'] == _join) {
      joined = (m['payload'] as Map<String, dynamic>)['status'] == 'ok';
      if (joined) hello();
      if (!joined) _note('line: not let in');
      return;
    }
    if (m['event'] == 'phx_error' || m['event'] == 'phx_close') {
      _ws?.close();
      return;
    }
    if (m['event'] != 'broadcast') return;
    final Object? p = (m['payload'] as Map<String, dynamic>)['payload'];
    if (p is Map<String, dynamic> && p['f'] == 'd') _message(p);
  }

  void _raw(Map<String, Object?> p) {
    final WebSocket? ws = _ws;
    if (ws == null || !joined) return;
    try {
      ws.add(jsonEncode(<String, Object?>{
        'topic': _topic,
        'event': 'broadcast',
        'payload': <String, Object?>{'type': 'broadcast', 'event': 'm', 'payload': p},
        'ref': '${++_ref}',
        'join_ref': _join,
      }));
    } catch (_) {}
  }

  /// one message to the dashboard; a long one goes in parts
  void send(Map<String, Object?> p) {
    p['f'] = 't';
    p['k'] = _qOwner;
    final String s = jsonEncode(p);
    if (s.length < _qPart) {
      _raw(p);
      return;
    }
    final String id = '$_qBoots.${++_part}';
    final int n = (s.length / _qPart).ceil();
    for (int i = 0; i < n; i++) {
      _raw(<String, Object?>{'f': 't', 'k': _qOwner, 'p': <Object?>[id, i, n], 'd': s.substring(i * _qPart, min(s.length, (i + 1) * _qPart))});
    }
  }

  Map<String, Object?> _state() {
    sentIdle = _idleNow();
    sentBusy = _busyNow();
    sentTags = _qTags;
    return <String, Object?>{'a': _qDone, 'up': _qBoots, 'fr': _qFrame, 'i': sentIdle ? 1 : 0, 'q': sentBusy, 'tg': _qTags, if (!_front) 'bg': 1};
  }

  /// the state of the app, and its screen when that is new to the dashboard
  void tell(Map<String, Object?> more, {bool screen = false, bool always = false}) {
    if (screen) {
      final _QLook l = _look();
      if (always || l.json != _qTold) {
        final _QLook mine = _QLook(++_qLookNo, l.nodes, l.maps, l.json);
        _qLooks.add(_QLook(mine.no, const <_QNode>[], mine.maps, '')); // only the names: old pages of the app are not held on to
        if (_qLooks.length > 12) _qLooks.removeAt(0);
        _qNow = mine;
        _qTold = l.json;
        more['z'] = _pack(l.json);
      }
      more['n'] = _qLookNo;
    }
    send(_state()..addAll(more));
  }

  /// who this tablet is: after the line is there, and when a dashboard asks
  void hello([String? to]) {
    tell(<String, Object?>{
      'hi': <String, Object?>{..._qInfo, 'plain': true, 'free': !_qDriven || to == null || to == _qOwner, 'to': to, 'at': _ms()},
    }, screen: true, always: true);
  }

  void _message(Map<String, dynamic> p) {
    // a long message comes in parts
    final Object? part = p['p'];
    if (part is List && part.length == 3) {
      final List<String?> l = _parts.putIfAbsent('${part[0]}', () => List<String?>.filled((part[2] as num).toInt(), null));
      l[(part[1] as num).toInt()] = '${p['d']}';
      if (l.contains(null)) return;
      _parts.remove('${part[0]}');
      try {
        _message(jsonDecode(l.join()) as Map<String, dynamic>);
      } catch (e) {
        _note('parts: $e');
      }
      return;
    }
    final String k = '${p['k'] ?? ''}';
    _qHeard = _ms();
    if (p['hi'] != null) hello(k);
    final Object? cmds = p['c'];
    if (cmds is! List || cmds.isEmpty) return;
    if (k != _qOwner) {
      if (_qDriven && _qOwner.isNotEmpty && _qOwner.split('.').first != k.split('.').first && p['take'] != 1) {
        _raw(<String, Object?>{'f': 't', 'k': k, 'busy': 1});
        return;
      }
      _qOwner = k;
      _qDone = 0;
      queue.clear();
      _keep();
    }
    _qDrivenAt = _ms();
    int next = _qDone + queue.length + 1;
    for (final Object? c in cmds) {
      if (c is! List || c.length < 2) continue;
      final int no = (c[0] as num).toInt();
      if (no < next) continue; // sent again, already here
      if (no > next) {
        _raw(<String, Object?>{'f': 't', 'k': k, 'need': next}); // one got lost on the way
        break;
      }
      queue.add(c);
      next++;
    }
    unawaited(_work());
  }

  Future<void> _work() async {
    if (_working) return;
    _working = true;
    try {
      while (queue.isNotEmpty) {
        final Map<String, Object?> results = <String, Object?>{};
        while (queue.isNotEmpty) {
          final List<dynamic> c = queue.first;
          Object? r;
          try {
            r = await _do('${c[1]}', c.sublist(2), (c[0] as num).toInt());
          } catch (e) {
            r = <String, Object?>{'error': '$e'};
            _note('${c[1]}: $e');
          }
          if (queue.isEmpty) break; // another dashboard took over meanwhile
          queue.removeAt(0);
          _qDone = (c[0] as num).toInt();
          if (r != null) results['${c[0]}'] = r;
        }
        await _frames(2);
        tell(<String, Object?>{if (results.isNotEmpty) 'r': results}, screen: true);
      }
    } finally {
      _working = false;
    }
  }
}

void _tick() {
  final _QLine l = _qLine;
  if (!_watched && _qNow != null) {
    // nobody looks: let go of everything
    _qNow = null;
    _qLooks.clear();
    _qNodes.clear();
    _qScrolls.clear();
    _qLists.clear();
    _qTold = '';
  }
  if (!l.joined || !_watched || l._working) return;
  if (_front && _qFrame != _qLookFrame && _ms() - _qLookAt >= _qEvery) {
    final _QLook s = _look();
    if (s.json != _qTold) {
      l.tell(<String, Object?>{}, screen: true);
      return;
    }
  }
  final bool idle = _idleNow();
  if (idle != l.sentIdle || _busyNow() != l.sentBusy || _qTags != l.sentTags) {
    // "at rest" is only said together with the screen as it is now
    l.tell(<String, Object?>{}, screen: idle && !l.sentIdle && _qFrame != _qLookFrame);
  }
}

/// how much memory the app uses, for the dashboard
Future<void> _vitals() async {
  try {
    final Map<Object?, Object?>? m = await _qNative.invokeMethod<Map<Object?, Object?>>('memory', <String, Object?>{'driven': _qDriven});
    if (m != null && _watched) _qLine.tell(<String, Object?>{'mem': m.map((Object? k, Object? v) => MapEntry<String, Object?>('$k', v))});
  } catch (_) {}
}

// ---------- the commands of the dashboard ----------
Future<Object?> _do(String op, List<dynamic> a, int no) async {
  switch (op) {
    case 'press':
      final _QNode? n = _same((a[0] as num).toInt(), (a[1] as num).toInt());
      if (n?.tap == null) return 'gone';
      _inAppRun(n!.tap!);
      return null;
    case 'text':
      final _QNode? n = _same((a[0] as num).toInt(), (a[1] as num).toInt());
      if (n?.ctl == null) return 'gone';
      return _type(n!, '${a[2]}');
    case 'submit':
      final _QNode? n = _same((a[0] as num).toInt(), (a[1] as num).toInt());
      if (n == null) return 'gone';
      _inAppRun(() {
        if (n.onSubmitted != null) {
          n.onSubmitted!(n.ctl?.text ?? '');
        } else {
          n.onDone?.call();
        }
      });
      return null;
    case 'show':
      _look();
      _inApp<String>(() => _showItem((a[0] as num).toInt(), (a[1] as num).toInt()));
      return null;
    case 'end':
      _look();
      _inApp<String>(() => _toEnd((a[0] as num).toInt()));
      return null;
    case 'by':
      _qNow = null;
      return jsonDecode(_inApp<String>(() => _scrollBy((a[0] as num).toDouble())) ?? 'null');
    case 'back':
      return _inApp<String>(_back) ?? 'none';
    case 'touch':
      return _touch(a);
    case 'tags': // codes the camera is going to see, one per opening; an empty list = the next opening is closed without a scan
      _qTags = (a[0] as List<dynamic>).length;
      await _qNative.invokeMethod<void>('tags', <String, Object?>{'codes': <String>[for (final Object? t in a[0] as List<dynamic>) '$t'], 'look': a.length > 1 ? (a[1] as num).toInt() : 1000});
      return null;
    case 'camera': // the scanner belongs to the person in front of the tablet again
      _qTags = 0;
      await _qNative.invokeMethod<void>('camera');
      return null;
    case 'crash': // only to check that a crash is noticed and told
      _qDone = no;
      _keep();
      await _qNative.invokeMethod<void>('crash');
      return null;
    case 'prefs':
      final SharedPreferences sp = await SharedPreferences.getInstance();
      return <String, Object?>{for (final String k in sp.getKeys()) if (!RegExp('pass|token|ps\$', caseSensitive: false).hasMatch(k)) k: sp.get(k)};
    case 'log':
      return <String, Object?>{'gz': _pack(jsonEncode(_qLog))};
    case 'env':
    case 'note':
      return null;
    case 'shot':
      return _shot((a.isEmpty ? 0.7 : a[0] as num).toDouble());
    case 'restart':
      return _restart(a[0] as Map<String, dynamic>, no);
  }
  return <String, Object?>{'error': 'not in this app: $op'};
}

/// Types into a box the way a person does: the box gets the cursor, the keyboard comes up, the text goes through the app's own
/// rules for this box (how many digits, what happens after a change).
Future<Object?> _type(_QNode n, String v) async {
  final TextEditingValue to = TextEditingValue(text: v, selection: TextSelection.collapsed(offset: v.length));
  final EditableTextState? s = n.ed;
  if (s != null && s.mounted) {
    if (!s.widget.focusNode.hasFocus) {
      _inAppRun(s.requestKeyboard);
      for (int k = 0; k < 10 && s.mounted && !s.widget.focusNode.hasFocus; k++) {
        await Future<void>.delayed(const Duration(milliseconds: 16));
      }
    }
    if (s.mounted) {
      _inAppRun(() => s.userUpdateTextEditingValue(to, SelectionChangedCause.keyboard));
      return null;
    }
  }
  _inAppRun(() {
    n.ctl!.value = to;
    n.onChanged?.call(v);
  });
  return null;
}

/// The app is closed and opened again: a new process, as after a swipe. o = { wipe, cache, close, seq, link }
Future<Object?> _restart(Map<String, dynamic> o, int no) async {
  _qDone = no;
  _keep();
  _qLine.send(<String, Object?>{'a': _qDone, 'up': _qBoots, 'i': 0, 'q': 1, 'bye': o['close'] == true ? 'closed' : 'again'});
  await Future<void>.delayed(const Duration(milliseconds: 250));
  await _qNative.invokeMethod<void>('restart', o);
  await Future<void>.delayed(const Duration(seconds: 10)); // this process ends here
  return 'the app did not close';
}

int _qFinger = 900;

/// fingers on the glass: [[ms after the last one, down | move | up, x, y], ...]
Future<Object?> _touch(List<dynamic> steps) async {
  final int id = _qFinger = _qFinger > 990 ? 901 : _qFinger + 1;
  Offset last = Offset.zero;
  final Stopwatch w = Stopwatch()..start();
  for (final dynamic s in steps) {
    final List<dynamic> e = s as List<dynamic>;
    final int wait = (e[0] as num).toInt();
    if (wait > 0) await Future<void>.delayed(Duration(milliseconds: wait));
    final Offset at = Offset((e[2] as num).toDouble(), (e[3] as num).toDouble());
    final Duration t = w.elapsed;
    switch ('${e[1]}') {
      case 'down':
        _inAppRun(() => GestureBinding.instance.handlePointerEvent(PointerDownEvent(timeStamp: t, pointer: id, position: at)));
      case 'move':
        _inAppRun(() => GestureBinding.instance.handlePointerEvent(PointerMoveEvent(timeStamp: t, pointer: id, position: at, delta: at - last)));
      case 'up':
        _inAppRun(() => GestureBinding.instance.handlePointerEvent(PointerUpEvent(timeStamp: t, pointer: id, position: at)));
    }
    last = at;
  }
  return null;
}

/// a picture of the app's screen
Future<Object?> _shot(double scale) async {
  // ignore: invalid_use_of_protected_member
  final Object? layer = RendererBinding.instance.renderViews.first.layer;
  if (layer is! OffsetLayer) return null;
  final ui.FlutterView v = WidgetsBinding.instance.platformDispatcher.views.first;
  final ui.Image i = await layer.toImage(Offset.zero & v.physicalSize, pixelRatio: scale / v.devicePixelRatio);
  final ByteData? b = await i.toByteData(format: ui.ImageByteFormat.png);
  i.dispose();
  return b == null ? null : <String, Object?>{'png': base64Encode(b.buffer.asUint8List())};
}
