
// ================= the tablet part (tabletport/qtest_tablet.dart) =================
// "QServe Test": the real app on a real tablet, driven by the test dashboard over the internet, without a cable. The app opens a
// line to the dashboard's server (Supabase Realtime) under a six digit number. It tells what is on its screen (the same scan as
// in the web build, so every button, box and row has the same ID) and presses its own buttons when a test asks for it.
// It talks to the debug and the QA portal only. Put together by patch_tablet.py in the build job, never part of the store app.

const String _qLineUrl = 'wss://iswxmlqbhndhhetvicfy.supabase.co/realtime/v1/websocket?apikey=sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ&vsn=1.0.0';
const MethodChannel _qNative = MethodChannel('qtest');
const int _qPart = 150000; // the longest message; a longer one goes in parts

int _ms() => DateTime.now().millisecondsSinceEpoch;
String _pack(String s) => base64Encode(gzip.encode(utf8.encode(s)));
String _packBytes(List<int> b) => base64Encode(gzip.encode(b));
List<int> _unpack(String s) => gzip.decode(base64Decode(s));

// ---------- what this tablet knows about itself and what the dashboard has set ----------
Map<String, Object?> _qInfo = <String, Object?>{};
Map<String, dynamic> _qSaved = <String, dynamic>{};
Map<String, dynamic> _qEnv = <String, dynamic>{};
File? _qFile;
String _qCode = '';
String _qOwner = ''; // the dashboard that drives this tablet
int _qDone = 0; // its last command that was carried out
int _qBoots = 0;
Object? _qToldExit; // the crash the developers have been told about
int _qHeard = 0; // when a dashboard was heard last
int _qDrivenAt = 0; // when the last command came
String _qNote = ''; // the running test and step (for a crash report)

bool _flag(String k) => _qEnv[k] == true;
int _number(String k) => (_qEnv[k] is num) ? (_qEnv[k] as num).toInt() : 0;

/// a dashboard is driving this tablet at the moment
bool get qtestDriven => _ms() - _qDrivenAt < 90000;
/// false: this is the test app (the store app has none of this file)
bool get qtestStore => false;
bool get _watched => _ms() - _qHeard < 70000;

bool qtestOffline() => _flag('offline') || _flag('silent');

/// during a normal test the app saves only on screen, never by itself in the background; used by hand it saves as always
bool qtestHold() => _flag('hold') && _watched;

DateTime qtestNow() => DateTime.now().add(Duration(milliseconds: _number('clock')));

/// how many records of a kind the app keeps (set by the app's own database file, see patch_tablet.py)
int Function(String kind)? qtestCount;

void _keep() {
  try {
    _qSaved = <String, dynamic>{'code': _qCode, 'owner': _qOwner, 'done': _qDone, 'boots': _qBoots, 'env': _qEnv, 'toldExit': _qToldExit};
    _qFile?.writeAsStringSync(jsonEncode(_qSaved), flush: true);
  } catch (_) {}
}

/// the app's own log lines and what goes wrong here: kept for the dashboard
final List<String> _qLog = <String>[];
void qtestLog(String line) {
  final String s = line.length > 400 ? line.substring(0, 400) : line; // whole server answers are logged by the app
  if (RegExp(r'pass(word)?|"PS"|pwd|token|bearer', caseSensitive: false).hasMatch(s)) return;
  _qLog.add('${DateTime.now().toIso8601String().substring(11, 23)} $s');
  if (_qLog.length > 400) _qLog.removeRange(0, _qLog.length - 400);
}

/// first thing in the app's main(), inside its own guarded zone
Future<void> qtestStart() async {
  _QBinding.start();
  try {
    HttpOverrides.global = _qHttp;
    final Map<Object?, Object?> i = await _qNative.invokeMethod<Map<Object?, Object?>>('info') ?? <Object?, Object?>{};
    _qInfo = i.map((Object? k, Object? v) => MapEntry<String, Object?>('$k', v));
    _qFile = File('${_qInfo['files']}/qtest.json');
    try {
      _qSaved = jsonDecode(_qFile!.readAsStringSync()) as Map<String, dynamic>;
    } catch (_) {}
    final String given = '${_qInfo.remove('code') ?? ''}';
    _qCode = RegExp(r'^\d{6}$').hasMatch(given) ? given : '${_qSaved['code'] ?? ''}';
    if (!RegExp(r'^\d{6}$').hasMatch(_qCode)) _qCode = '${100000 + Random.secure().nextInt(900000)}';
    _qOwner = '${_qSaved['owner'] ?? ''}';
    _qDone = (_qSaved['done'] as num?)?.toInt() ?? 0;
    _qBoots = ((_qSaved['boots'] as num?)?.toInt() ?? 0) + 1;
    _qEnv = (_qSaved['env'] as Map<String, dynamic>?) ?? <String, dynamic>{};
    _qToldExit = _qSaved['toldExit'];
    final Object? own = _qEnv.remove('prefs');
    if (own is Map && own.isNotEmpty) {
      final SharedPreferences sp = await SharedPreferences.getInstance();
      for (final MapEntry<dynamic, dynamic> e in own.entries) {
        final Object? v = e.value;
        final String k = '${e.key}';
        if (v is bool) {
          await sp.setBool(k, v);
        } else if (v is int) {
          await sp.setInt(k, v);
        } else if (v is double) {
          await sp.setDouble(k, v);
        } else if (v is String) {
          await sp.setString(k, v);
        } else if (v == null) {
          await sp.remove(k);
        }
      }
    }
    _setRules(_qEnv['rules']);
    _setAnswers(_qEnv['answers']);
    _keep();
    if (_qOwner.isNotEmpty && _qSaved.isNotEmpty) _qHeard = _qDrivenAt = _ms();
    unawaited(SystemChrome.setPreferredOrientations(<DeviceOrientation>[DeviceOrientation.portraitUp]));
    SchedulerBinding.instance.addPersistentFrameCallback((_) => _qFrame++);
    Timer.periodic(const Duration(milliseconds: 60), (_) => _tick());
    Timer.periodic(const Duration(seconds: 5), (_) => _vitals());
    unawaited(_qLine.run());
    Timer(const Duration(seconds: 12), _tellLastExit);
  } catch (e, s) {
    qtestLog('test part: $e $s');
  }
}

// ---------- the app's connection to Android, with an ear for what a test needs ----------
class _QBinding extends WidgetsFlutterBinding {
  static void start() {
    bool there = true;
    try {
      WidgetsBinding.instance;
    } catch (_) {
      there = false;
    }
    if (!there) _QBinding();
  }

  @override
  BinaryMessenger createBinaryMessenger() => _qMessenger = _QMessenger(super.createBinaryMessenger());
}

_QMessenger? _qMessenger;
final List<Map<String, Object?>> _qToasts = <Map<String, Object?>>[]; // the app's short messages, not told yet
final List<Object?> _qEvents = <Object?>[]; // what the app hands to its statistics (not sent on from the test app)

class _QMessenger implements BinaryMessenger {
  _QMessenger(this.real);
  final BinaryMessenger real;
  MessageHandler? wifi;

  @override
  Future<ByteData?>? send(String channel, ByteData? message) {
    try {
      if (channel == 'flutter/textinput') {
        // the keyboard stays away while a test types: it would push the page up
        if (qtestDriven && const JSONMethodCodec().decodeMethodCall(message).method == 'TextInput.show') {
          return Future<ByteData?>.value(const JSONMethodCodec().encodeSuccessEnvelope(null));
        }
      } else if (channel.toLowerCase().contains('amplitude')) {
        final MethodCall c = const StandardMethodCodec().decodeMethodCall(message);
        _qEvents.add(<Object?>[c.method, c.arguments]);
        if (_qEvents.length > 200) _qEvents.removeAt(0);
        return Future<ByteData?>.value(const StandardMethodCodec().encodeSuccessEnvelope(null));
      } else if (channel == 'PonnamKarthik/fluttertoast') {
        final MethodCall c = const StandardMethodCodec().decodeMethodCall(message);
        if (c.method == 'showToast' && c.arguments is Map) _qToasts.add(<String, Object?>{'t': '${(c.arguments as Map<Object?, Object?>)['msg'] ?? ''}'});
      } else if (channel == 'dev.fluttercommunity.plus/connectivity' && _flag('offline')) {
        return Future<ByteData?>.value(const StandardMethodCodec().encodeSuccessEnvelope(<String>['none']));
      }
    } catch (_) {}
    return real.send(channel, message);
  }

  @override
  void setMessageHandler(String channel, MessageHandler? handler) {
    if (channel == 'dev.fluttercommunity.plus/connectivity_status') wifi = handler;
    real.setMessageHandler(channel, handler);
  }

  /// what a phone tells its apps when the wifi goes off or on
  void tellWifi(bool on) {
    try {
      wifi?.call(const StandardMethodCodec().encodeSuccessEnvelope(<String>[on ? 'wifi' : 'none']));
    } catch (_) {}
  }

  @override
  dynamic noSuchMethod(Invocation i) {
    if (i.memberName == #handlePlatformMessage) {
      return (real as dynamic).handlePlatformMessage(i.positionalArguments[0], i.positionalArguments[1], i.positionalArguments[2]);
    }
    return super.noSuchMethod(i);
  }
}

// ---------- the internet of the app ----------
class _QCall {
  _QCall(this.no, this.method, this.path) : at = _ms();
  final int no;
  final String method;
  final String path;
  final int at;
  Object? end; // the server's status, or why it ended
  int? server;
  int took = 0;
  _QRule? rule;
  void Function()? cut;
  final BytesBuilder sent = BytesBuilder(copy: false);
  bool get api => path.contains('/api/');
  void finish(Object? how) {
    if (end != null) return;
    end = how ?? 'done';
    took = _ms() - at;
    _qLive.remove(this);
    _qCallNews.add(this);
  }
}

class _QRule {
  _QRule(this.id, this.when, this.at, this.then, this.skip);
  final String id;
  final RegExp when;
  final String at; // before | after
  final String then; // off | ''
  int skip;
  bool used = false;
}

int _qCallNo = 0;
final Set<_QCall> _qLive = <_QCall>{};
final Set<_QCall> _qCallNews = <_QCall>{}; // calls the dashboard has not been told about
final List<_QRule> _qRules = <_QRule>[];
List<RegExp> _qAnswers = <RegExp>[];
final List<Completer<void>> _qHeld = <Completer<void>>[];
final _QHttp _qHttp = _QHttp();

RegExp _re(Object? x) {
  final List<dynamic> l = x is List ? x : <dynamic>['$x', ''];
  return RegExp('${l[0]}', caseSensitive: !'${l.length > 1 ? l[1] : ''}'.contains('i'));
}

void _setRules(Object? l) {
  _qRules.clear();
  if (l is List) {
    for (final Object? r in l) {
      if (r is List && r.length >= 5) _qRules.add(_QRule('${r[0]}', _re(r[1]), '${r[2]}', '${r[3]}', (r[4] as num?)?.toInt() ?? 0));
    }
  }
}

void _setAnswers(Object? l) => _qAnswers = <RegExp>[if (l is List) for (final Object? r in l) _re(r)];

SocketException _noNet(Uri u) => SocketException("Failed host lookup: '${u.host}'", osError: const OSError('No address associated with hostname', 7));

/// "on" · "off" (wifi off) · "silent" (wifi on, nothing comes back) · "slow" (every call starts some seconds later)
void _internet(String how, int ms) {
  final bool was = qtestOffline();
  _qEnv['offline'] = how == 'off';
  _qEnv['silent'] = how == 'silent';
  _qEnv['delay'] = how == 'slow' ? ms : 0;
  final bool off = qtestOffline();
  if (how == 'off') {
    for (final _QCall c in _qLive.toList()) {
      c.cut?.call();
    }
  }
  if (how != 'silent') {
    final List<Completer<void>> l = _qHeld.toList();
    _qHeld.clear();
    for (final Completer<void> c in l) {
      if (!c.isCompleted) c.complete();
    }
  }
  if (how != 'silent' && was != off) _qMessenger?.tellWifi(!off);
}

class _QHttp extends HttpOverrides {
  HttpClient plain() => super.createHttpClient(null);
  @override
  HttpClient createHttpClient(SecurityContext? context) => _QClient(super.createHttpClient(context));
}

class _QClient implements HttpClient {
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
  _QClient(this.real);
  final HttpClient real;

  static final RegExp _ours = RegExp(r'^(debug\.qartsolutions\.com|debug\.qart\.fashion|qa\.qartsolutions\.com)$', caseSensitive: false);

  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) async {
    Uri u = url;
    final bool api = u.path.contains('/api/');
    if (_ours.hasMatch(u.host)) {
      u = u.replace(host: _qEnv['portal'] == 'qa' ? 'qa.qartsolutions.com' : 'debug.qartsolutions.com');
    } else if (RegExp(r'(qartsolutions\.com|qart\.fashion)$', caseSensitive: false).hasMatch(u.host) || RegExp(r'/api/(Login|Order|Product|Retailer)', caseSensitive: false).hasMatch(u.path)) {
      qtestLog('blocked: ${u.host}');
      throw SocketException('QServe Test talks to the debug and QA portals only', osError: const OSError('blocked', 13));
    }
    final _QCall c = _QCall(++_qCallNo, method.toUpperCase(), u.path);
    if (api) {
      _qLive.add(c);
      _qCallNews.add(c);
      for (final _QRule r in _qRules) {
        if (r.used || !r.when.hasMatch(c.path)) continue;
        if (r.skip > 0) {
          r.skip--;
          break;
        }
        r.used = true;
        c.rule = r;
        break;
      }
    }
    if (c.rule?.at == 'before') return _QNoReq(c, u);
    if (_flag('silent')) {
      final Completer<void> w = Completer<void>();
      _qHeld.add(w);
      await w.future;
    }
    final int slow = _number('delay');
    if (slow > 0 && api) await Future<void>.delayed(Duration(milliseconds: slow));
    if (_flag('offline')) {
      await Future<void>.delayed(const Duration(milliseconds: 40));
      c.finish('no internet');
      throw _noNet(u);
    }
    try {
      final HttpClientRequest r = await real.openUrl(method, u);
      if (_flag('offline')) {
        r.abort();
        c.finish('no internet');
        throw _noNet(u);
      }
      return _QReq(r, c);
    } catch (e) {
      c.finish('no answer');
      rethrow;
    }
  }

  @override
  Future<HttpClientRequest> open(String method, String host, int port, String path) => openUrl(method, Uri(scheme: port == 443 ? 'https' : 'http', host: host, port: port, path: path));
  @override
  Future<HttpClientRequest> getUrl(Uri url) => openUrl('GET', url);
  @override
  Future<HttpClientRequest> postUrl(Uri url) => openUrl('POST', url);
  @override
  Future<HttpClientRequest> putUrl(Uri url) => openUrl('PUT', url);
  @override
  Future<HttpClientRequest> deleteUrl(Uri url) => openUrl('DELETE', url);
  @override
  Future<HttpClientRequest> patchUrl(Uri url) => openUrl('PATCH', url);
  @override
  Future<HttpClientRequest> headUrl(Uri url) => openUrl('HEAD', url);
  @override
  Future<HttpClientRequest> get(String host, int port, String path) => open('GET', host, port, path);
  @override
  Future<HttpClientRequest> post(String host, int port, String path) => open('POST', host, port, path);
  @override
  Future<HttpClientRequest> put(String host, int port, String path) => open('PUT', host, port, path);
  @override
  Future<HttpClientRequest> delete(String host, int port, String path) => open('DELETE', host, port, path);
  @override
  Future<HttpClientRequest> patch(String host, int port, String path) => open('PATCH', host, port, path);
  @override
  Future<HttpClientRequest> head(String host, int port, String path) => open('HEAD', host, port, path);

  @override
  Duration get idleTimeout => real.idleTimeout;
  @override
  set idleTimeout(Duration v) => real.idleTimeout = v;
  @override
  Duration? get connectionTimeout => real.connectionTimeout;
  @override
  set connectionTimeout(Duration? v) => real.connectionTimeout = v;
  @override
  int? get maxConnectionsPerHost => real.maxConnectionsPerHost;
  @override
  set maxConnectionsPerHost(int? v) => real.maxConnectionsPerHost = v;
  @override
  bool get autoUncompress => real.autoUncompress;
  @override
  set autoUncompress(bool v) => real.autoUncompress = v;
  @override
  String? get userAgent => real.userAgent;
  @override
  set userAgent(String? v) => real.userAgent = v;
  @override
  set authenticate(Future<bool> Function(Uri url, String scheme, String? realm)? f) => real.authenticate = f;
  @override
  set authenticateProxy(Future<bool> Function(String host, int port, String scheme, String? realm)? f) => real.authenticateProxy = f;
  @override
  set findProxy(String Function(Uri url)? f) => real.findProxy = f;
  @override
  set badCertificateCallback(bool Function(X509Certificate cert, String host, int port)? f) => real.badCertificateCallback = f;
  @override
  set connectionFactory(Future<ConnectionTask<Socket>> Function(Uri url, String? proxyHost, int? proxyPort)? f) => real.connectionFactory = f;
  @override
  set keyLog(Function(String line)? f) => real.keyLog = f;
  @override
  void addCredentials(Uri url, String realm, HttpClientCredentials credentials) => real.addCredentials(url, realm, credentials);
  @override
  void addProxyCredentials(String host, int port, String realm, HttpClientCredentials credentials) => real.addProxyCredentials(host, port, realm, credentials);
  @override
  void close({bool force = false}) => real.close(force: force);
}

/// a rule has stopped this call: the dashboard hears what the app wanted to send
void _hit(_QCall c) {
  final _QRule r = c.rule!;
  if (r.then == 'off') _internet('off', 0);
  String body = '';
  try {
    body = utf8.decode(c.sent.toBytes(), allowMalformed: true);
  } catch (_) {}
  _qLine.tell(<String, Object?>{
    'hit': <String, Object?>{'rule': r.id, 'no': c.no, 'server': c.server, 'z': _pack(body)},
  });
}

/// a call that a test cuts before it leaves the tablet: it takes the app's data and then fails like a broken line
class _QNoReq implements HttpClientRequest {
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
  _QNoReq(this.c, this.uri);
  final _QCall c;
  @override
  final Uri uri;
  final Completer<HttpClientResponse> _end = Completer<HttpClientResponse>();
  @override
  final HttpHeaders headers = _QHeaders();
  @override
  bool persistentConnection = true;
  @override
  bool followRedirects = true;
  @override
  int maxRedirects = 5;
  @override
  int contentLength = -1;
  @override
  bool bufferOutput = true;
  @override
  Encoding encoding = utf8;
  @override
  final List<Cookie> cookies = <Cookie>[];
  @override
  String get method => c.method;
  @override
  HttpConnectionInfo? get connectionInfo => null;
  @override
  void add(List<int> data) => c.sent.add(data);
  @override
  void write(Object? object) => add(encoding.encode('$object'));
  @override
  void writeAll(Iterable<dynamic> objects, [String separator = '']) => write(objects.join(separator));
  @override
  void writeln([Object? object = '']) => write('$object\n');
  @override
  void writeCharCode(int charCode) => write(String.fromCharCode(charCode));
  @override
  void addError(Object error, [StackTrace? stackTrace]) {}
  @override
  Future<dynamic> addStream(Stream<List<int>> stream) => stream.forEach(add);
  @override
  Future<dynamic> flush() async {}
  @override
  void abort([Object? exception, StackTrace? stackTrace]) => c.finish('stopped by the app');
  @override
  Future<HttpClientResponse> get done => _end.future;
  @override
  Future<HttpClientResponse> close() async {
    await Future<void>.delayed(const Duration(milliseconds: 30));
    c.finish('cut before it was sent');
    _hit(c);
    throw const SocketException('Software caused connection abort', osError: OSError('Software caused connection abort', 103));
  }
}

class _QReq implements HttpClientRequest {
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
  _QReq(this.real, this.c) {
    c.cut = () {
      _cut = true;
      real.abort(const SocketException('Software caused connection abort', osError: OSError('Software caused connection abort', 103)));
      c.finish('no internet');
    };
  }
  final HttpClientRequest real;
  final _QCall c;
  bool _cut = false;
  bool get _note => c.api && c.sent.length < 4000000;

  @override
  Uri get uri => real.uri;
  @override
  String get method => real.method;
  @override
  HttpHeaders get headers => real.headers;
  @override
  List<Cookie> get cookies => real.cookies;
  @override
  HttpConnectionInfo? get connectionInfo => real.connectionInfo;
  @override
  bool get persistentConnection => real.persistentConnection;
  @override
  set persistentConnection(bool v) => real.persistentConnection = v;
  @override
  bool get followRedirects => real.followRedirects;
  @override
  set followRedirects(bool v) => real.followRedirects = v;
  @override
  int get maxRedirects => real.maxRedirects;
  @override
  set maxRedirects(int v) => real.maxRedirects = v;
  @override
  int get contentLength => real.contentLength;
  @override
  set contentLength(int v) => real.contentLength = v;
  @override
  bool get bufferOutput => real.bufferOutput;
  @override
  set bufferOutput(bool v) => real.bufferOutput = v;
  @override
  Encoding get encoding => real.encoding;
  @override
  set encoding(Encoding v) => real.encoding = v;
  @override
  void add(List<int> data) {
    if (_note) c.sent.add(data);
    real.add(data);
  }

  @override
  void write(Object? object) {
    if (_note) c.sent.add(encoding.encode('$object'));
    real.write(object);
  }

  @override
  void writeAll(Iterable<dynamic> objects, [String separator = '']) => write(objects.join(separator));
  @override
  void writeln([Object? object = '']) => write('$object\n');
  @override
  void writeCharCode(int charCode) => write(String.fromCharCode(charCode));
  @override
  void addError(Object error, [StackTrace? stackTrace]) => real.addError(error, stackTrace);
  @override
  Future<dynamic> addStream(Stream<List<int>> stream) => real.addStream(stream.map((List<int> d) {
        if (_note) c.sent.add(d);
        return d;
      }));
  @override
  Future<dynamic> flush() => real.flush();
  @override
  void abort([Object? exception, StackTrace? stackTrace]) {
    c.finish('stopped by the app');
    real.abort(exception, stackTrace);
  }

  @override
  Future<HttpClientResponse> get done => real.done;

  @override
  Future<HttpClientResponse> close() async {
    HttpClientResponse a;
    try {
      a = await real.close();
    } catch (e) {
      c.finish(_cut ? 'no internet' : 'failed');
      if (_cut) throw const SocketException('Software caused connection abort', osError: OSError('Software caused connection abort', 103));
      rethrow;
    }
    if (c.rule?.at == 'after') {
      // the server has it and answers, the answer never reaches the app
      await a.drain<void>().catchError((_) {});
      c.server = a.statusCode;
      c.finish('the server said ${a.statusCode}, the answer was lost');
      _hit(c);
      throw const SocketException('Connection reset by peer', osError: OSError('Connection reset by peer', 104));
    }
    if (c.api && _watched && _qAnswers.any((RegExp r) => r.hasMatch(c.path))) {
      final BytesBuilder b = BytesBuilder(copy: false);
      await for (final List<int> d in a) {
        b.add(d);
      }
      final List<int> own = b.takeBytes();
      final List<int> out = await _qLine.ask(c.path, own) ?? own;
      c.finish(a.statusCode);
      return _QRes(a, Stream<List<int>>.value(out), out.length);
    }
    return _QRes(a, _through(a), null);
  }

  Stream<List<int>> _through(HttpClientResponse a) {
    StreamSubscription<List<int>>? sub;
    late final StreamController<List<int>> out;
    out = StreamController<List<int>>(
      onListen: () {
        sub = a.listen(out.add, onError: (Object e, StackTrace s) {
          c.finish(_cut ? 'no internet' : 'failed');
          if (!out.isClosed) {
            out.addError(e, s);
            out.close();
          }
        }, onDone: () {
          c.finish(a.statusCode);
          if (!out.isClosed) out.close();
        }, cancelOnError: true);
      },
      onPause: () => sub?.pause(),
      onResume: () => sub?.resume(),
      onCancel: () {
        c.finish(a.statusCode);
        return sub?.cancel();
      },
    );
    c.cut = () {
      _cut = true;
      c.finish('no internet');
      sub?.cancel();
      if (!out.isClosed) {
        out.addError(const SocketException('Software caused connection abort', osError: OSError('Software caused connection abort', 103)));
        out.close();
      }
    };
    return out.stream;
  }
}

class _QRes extends StreamView<List<int>> implements HttpClientResponse {
  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
  _QRes(this.real, super.stream, this._length);
  final HttpClientResponse real;
  final int? _length;
  @override
  int get statusCode => real.statusCode;
  @override
  String get reasonPhrase => real.reasonPhrase;
  @override
  int get contentLength => _length ?? real.contentLength;
  @override
  HttpClientResponseCompressionState get compressionState => real.compressionState;
  @override
  bool get persistentConnection => real.persistentConnection;
  @override
  bool get isRedirect => real.isRedirect;
  @override
  List<RedirectInfo> get redirects => real.redirects;
  @override
  Future<HttpClientResponse> redirect([String? method, Uri? url, bool? followLoops]) => real.redirect(method, url, followLoops);
  @override
  HttpHeaders get headers => real.headers;
  @override
  Future<Socket> detachSocket() => real.detachSocket();
  @override
  List<Cookie> get cookies => real.cookies;
  @override
  X509Certificate? get certificate => real.certificate;
  @override
  HttpConnectionInfo? get connectionInfo => real.connectionInfo;
}

/// headers of a call that never leaves the tablet
class _QHeaders implements HttpHeaders {
  final Map<String, List<String>> _m = <String, List<String>>{};
  @override
  void set(String name, Object value, {bool preserveHeaderCase = false}) => _m[name.toLowerCase()] = value is Iterable ? <String>[for (final Object? v in value) '$v'] : <String>['$value'];
  @override
  void add(String name, Object value, {bool preserveHeaderCase = false}) => _m.putIfAbsent(name.toLowerCase(), () => <String>[]).add('$value');
  @override
  List<String>? operator [](String name) => _m[name.toLowerCase()];
  @override
  String? value(String name) => _m[name.toLowerCase()]?.first;
  @override
  void remove(String name, Object value) => _m[name.toLowerCase()]?.remove('$value');
  @override
  void removeAll(String name) => _m.remove(name.toLowerCase());
  @override
  void forEach(void Function(String name, List<String> values) f) => _m.forEach(f);
  @override
  void noFolding(String name) {}
  @override
  void clear() => _m.clear();
  @override
  dynamic noSuchMethod(Invocation i) => i.isGetter ? null : null;
}

// ---------- a look at the screen ----------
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
  final List<Map<String, Object?>> maps = _scanNodes();
  final ui.FlutterView v = WidgetsBinding.instance.platformDispatcher.views.first;
  final Size screen = v.physicalSize / v.devicePixelRatio;
  final ModalRoute<dynamic>? r = _qRoute;
  final AnimationStatus? st = r?.animation?.status;
  final String json = jsonEncode(<String, Object?>{
    'v': 2,
    'size': <int>[screen.width.round(), screen.height.round()],
    'route': <String, Object?>{
      'kind': r == null ? '' : r is ModalBottomSheetRoute ? 'sheet' : r is RawDialogRoute ? 'dialog' : r is PopupRoute ? 'popup' : 'page',
      'name': r?.settings.name ?? '',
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

bool _idleNow() => SchedulerBinding.instance.transientCallbackCount == 0 && !SchedulerBinding.instance.hasScheduledFrame;
int _netNow() => _qLive.where((_QCall c) => c.api).length;

Future<void> _frames(int n) async {
  for (int i = 0; i < n; i++) {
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
  int _ask = 0;
  final Map<int, Completer<List<int>?>> _asks = <int, Completer<List<int>?>>{};
  final Map<String, List<String?>> _parts = <String, List<String?>>{};
  final List<List<dynamic>> queue = <List<dynamic>>[];
  bool _working = false;
  bool sentIdle = false;
  int sentNet = -1;

  String get _topic => 'realtime:qserve-tablet-$_qCode';

  Future<void> run() async {
    int wait = 1;
    while (true) {
      Timer? beat;
      try {
        final WebSocket ws = await WebSocket.connect(_qLineUrl, compression: CompressionOptions.compressionOff, customClient: _qHttp.plain()).timeout(const Duration(seconds: 15));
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
        qtestLog('line: $e');
      }
      beat?.cancel();
      _ws = null;
      if (joined) {
        joined = false;
        _qUi.value++;
      }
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
      _qUi.value++;
      if (joined) hello();
      if (!joined) qtestLog('line: not let in ${m['payload']}');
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
    sentNet = _netNow();
    final Map<String, Object?> m = <String, Object?>{'a': _qDone, 'up': _qBoots, 'fr': _qFrame, 'i': sentIdle ? 1 : 0, 'q': sentNet};
    if (_qCallNews.isNotEmpty) {
      m['c'] = <Object?>[
        for (final _QCall c in _qCallNews) <Object?>[c.no, c.method, c.path, c.end, c.took],
      ];
      _qCallNews.clear();
    }
    if (_qToasts.isNotEmpty) {
      m['t'] = _qToasts.toList();
      _qToasts.clear();
    }
    if (_flag('tags')) m['tg'] = _qTags.length;
    if (WidgetsBinding.instance.lifecycleState != null && WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) m['bg'] = 1;
    return m;
  }

  /// the state of the app, and its screen when that is new to the dashboard
  void tell(Map<String, Object?> more, {bool screen = false, bool always = false}) {
    final Map<String, Object?> m = _state()..addAll(more);
    if (screen) {
      final _QLook l = _look();
      if (always || l.json != _qTold) {
        final _QLook mine = _QLook(++_qLookNo, l.nodes, l.maps, l.json);
        _qLooks.add(mine);
        if (_qLooks.length > 12) _qLooks.removeAt(0);
        _qNow = mine;
        _qTold = l.json;
        m['z'] = _pack(l.json);
      }
      m['n'] = _qLookNo;
    }
    send(m);
  }

  /// who this tablet is: after the line is there, and when a dashboard asks
  void hello([String? to]) {
    final Map<String, Object?> i = Map<String, Object?>.of(_qInfo)..remove('files');
    tell(<String, Object?>{
      'hi': <String, Object?>{...i, 'portal': _qEnv['portal'] ?? 'debug', 'free': !qtestDriven || to == null || to == _qOwner, 'to': to, 'at': _ms()},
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
        qtestLog('parts: $e');
      }
      return;
    }
    final String k = '${p['k'] ?? ''}';
    final bool was = _watched;
    _qHeard = _ms();
    if (!was) _qUi.value++;
    if (p['hi'] != null) hello(k);
    final Object? ans = p['ans'];
    if (ans is List && ans.length == 2) {
      final Completer<List<int>?>? c = _asks.remove((ans[0] as num).toInt());
      if (c != null && !c.isCompleted) c.complete(ans[1] == null ? null : _unpack('${ans[1]}'));
    }
    final Object? cmds = p['c'];
    if (cmds is! List || cmds.isEmpty) return;
    if (k != _qOwner) {
      if (qtestDriven && _qOwner.isNotEmpty && _qOwner.split('.').first != k.split('.').first && p['take'] != 1) {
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
            qtestLog('${c[1]}: $e');
          }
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

  /// the server's answer goes to the dashboard, which may change it for this test. null = leave it as it is
  Future<List<int>?> ask(String path, List<int> body) async {
    final int id = ++_ask;
    final Completer<List<int>?> c = _asks[id] = Completer<List<int>?>();
    final String z = _packBytes(body);
    for (int k = 0; k < 4 && !c.isCompleted; k++) {
      tell(<String, Object?>{
        'ask': <Object?>[id, path, z],
      });
      await Future.any<void>(<Future<void>>[c.future.then((_) {}), Future<void>.delayed(const Duration(seconds: 20))]);
    }
    _asks.remove(id);
    if (!c.isCompleted) return null;
    return await c.future;
  }
}

void _tick() {
  final _QLine l = _qLine;
  if (!l.joined || !_watched || l._working) return;
  final bool idle = _idleNow();
  if (_qFrame != _qLookFrame && _ms() - _qLookAt >= _qEvery) {
    final _QLook s = _look();
    if (s.json != _qTold) {
      l.tell(<String, Object?>{}, screen: true);
      return;
    }
  }
  if (idle != l.sentIdle || _netNow() != l.sentNet || _qCallNews.isNotEmpty || _qToasts.isNotEmpty) {
    // "at rest" is only said together with the screen as it is now
    if (idle && !l.sentIdle && _qFrame != _qLookFrame) {
      l.tell(<String, Object?>{}, screen: true);
    } else {
      l.tell(<String, Object?>{});
    }
  }
}

bool _qLit = false; // the green dot
Future<void> _vitals() async {
  if (_qLit != _watched) {
    _qLit = _watched;
    _qUi.value++;
  }
  if (!_watched) return;
  try {
    final Map<Object?, Object?>? m = await _qNative.invokeMethod<Map<Object?, Object?>>('memory');
    if (m != null) _qLine.tell(<String, Object?>{'mem': m.map((Object? k, Object? v) => MapEntry<String, Object?>('$k', v))});
  } catch (_) {}
}

// ---------- the commands of the dashboard ----------
Future<Object?> _do(String op, List<dynamic> a, int no) async {
  switch (op) {
    case 'press':
      final _QNode? n = _same((a[0] as num).toInt(), (a[1] as num).toInt());
      if (n?.tap == null) return 'gone';
      n!.tap!();
      return null;
    case 'text':
      final _QNode? n = _same((a[0] as num).toInt(), (a[1] as num).toInt());
      final TextEditingController? t = n?.ctl;
      if (t == null) return 'gone';
      final String v = '${a[2]}';
      t.value = TextEditingValue(text: v, selection: TextSelection.collapsed(offset: v.length));
      n!.onChanged?.call(v);
      return null;
    case 'submit':
      final _QNode? n = _same((a[0] as num).toInt(), (a[1] as num).toInt());
      if (n == null) return 'gone';
      if (n.onSubmitted != null) {
        n.onSubmitted!(n.ctl?.text ?? '');
      } else {
        n.onDone?.call();
      }
      return null;
    case 'show':
      _look();
      _showItem((a[0] as num).toInt(), (a[1] as num).toInt());
      return null;
    case 'end':
      _look();
      _toEnd((a[0] as num).toInt());
      return null;
    case 'by':
      _qNow = null;
      return jsonDecode(_scrollBy((a[0] as num).toDouble()));
    case 'back':
      return _back();
    case 'speed':
      timeDilation = (a[0] as num) > 0 ? (a[0] as num).toDouble() : 1;
      return null;
    case 'touch':
      return _touch(a);
    case 'net':
      _internet('${a[0]}', (a.length > 1 ? a[1] as num? : null)?.toInt() ?? 6000);
      return null;
    case 'cut':
      _qRules.add(_QRule('${a[0]}', _re(a[1]), '${a[2]}', '${a[3]}', (a[4] as num?)?.toInt() ?? 0));
      return null;
    case 'uncut':
      _qRules.clear();
      return null;
    case 'answers':
      _setAnswers(a[0]);
      return null;
    case 'env':
      _qEnv.addAll((a[0] as Map<String, dynamic>));
      return null;
    case 'tags':
      _qEnv['tags'] = true;
      _qTags
        ..clear()
        ..addAll(<String>[for (final Object? t in a[0] as List<dynamic>) '$t']);
      return null;
    case 'tagsLeft':
      return _qTags.length;
    case 'kept':
      return qtestCount?.call('${a[0]}') ?? -1;
    case 'prefs':
      final SharedPreferences sp = await SharedPreferences.getInstance();
      return <String, Object?>{for (final String k in sp.getKeys()) k: sp.get(k)};
    case 'events':
      return _packed(jsonEncode(_qEvents, toEncodable: (Object? o) => '$o'));
    case 'log':
      return _packed(jsonEncode(_qLog));
    case 'note':
      _qNote = '${a[0]}';
      unawaited(FirebaseCrashlytics.instance.setCustomKey('test', _qNote));
      return null;
    case 'shot':
      return _shot((a.isEmpty ? 0.7 : a[0] as num).toDouble());
    case 'crash':
      Timer(const Duration(milliseconds: 300), () => _qNative.invokeMethod<void>('crash', '${a.isEmpty ? '' : a[0]}'));
      return null;
    case 'restart':
      return _restart(a[0] as Map<String, dynamic>, no);
  }
  return <String, Object?>{'error': 'unknown: $op'};
}

Map<String, Object?> _packed(String s) => <String, Object?>{'gz': _pack(s)};

/// The app is closed and opened again: a new process, as after a swipe. o = { wipe, close, env, stash, unstash }
Future<Object?> _restart(Map<String, dynamic> o, int no) async {
  if (o['env'] is Map<String, dynamic>) _qEnv = o['env'] as Map<String, dynamic>;
  _qDone = no;
  _keep();
  _qLine.tell(<String, Object?>{'bye': o['close'] == true ? 'closed' : 'again'});
  await Future<void>.delayed(const Duration(milliseconds: 250));
  await _qNative.invokeMethod<void>('restart', <String, Object?>{
    'wipe': o['wipe'] == true,
    'close': o['close'] == true,
    'seq': (o['seq'] as num?)?.toInt() ?? 0,
    'code': _qCode,
    'stash': o['stash'],
    'unstash': o['unstash'],
  });
  await Future<void>.delayed(const Duration(seconds: 8)); // this process ends here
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
        GestureBinding.instance.handlePointerEvent(PointerDownEvent(timeStamp: t, pointer: id, position: at));
      case 'move':
        GestureBinding.instance.handlePointerEvent(PointerMoveEvent(timeStamp: t, pointer: id, position: at, delta: at - last));
      case 'up':
        GestureBinding.instance.handlePointerEvent(PointerUpEvent(timeStamp: t, pointer: id, position: at));
    }
    last = at;
  }
  return null;
}

// ---------- the camera ----------
final List<String> _qTags = <String>[];

/// what the camera sees: during a scan test the tags the dashboard has put in front of it, otherwise the real camera
Future<ScanResult> qtestScan(Future<ScanResult> Function() camera) async {
  if (!_flag('tags')) return camera();
  await Future<void>.delayed(const Duration(milliseconds: 120));
  final String t = _qTags.isEmpty ? '' : _qTags.removeAt(0);
  return ScanResult(type: t.isEmpty ? ResultType.Cancelled : ResultType.Barcode, format: BarcodeFormat.qr, rawContent: t);
}

/// the Excel the app makes for "export cart": the dashboard gets the same file
void qtestExported(String name, List<int> bytes) {
  if (!_watched) return;
  _qLine.tell(<String, Object?>{
    'x': <String, Object?>{'name': name, 'z': _packBytes(bytes)},
  });
}

// ---------- a crash, or closed by Android ----------
/// Android remembers why an app ended. When that was not our own restart, the developers get it in Crashlytics too: an app that
/// Android closes because the memory is full never shows up there by itself.
Future<void> _tellLastExit() async {
  try {
    final FirebaseCrashlytics c = FirebaseCrashlytics.instance;
    await c.setCustomKey('qserve_test', true);
    await c.setCustomKey('tablet', '${_qInfo['model'] ?? ''} · Android ${_qInfo['android'] ?? ''}');
    final Object? l = _qInfo['exits'];
    if (l is! List || l.isEmpty) return;
    final Map<Object?, Object?> e = l.first as Map<Object?, Object?>;
    if (e['ours'] == true || !const <String>['low memory', 'native crash', 'crash', 'not responding', 'too many resources', 'killed', 'other'].contains(e['why'])) return;
    if (_qToldExit == e['at']) return;
    _qToldExit = e['at'];
    _keep();
    await c.recordError('Android closed the app: ${e['why']}', StackTrace.empty,
        reason: 'QServe Test', information: <Object>['memory used: ${e['pss']} KB, ${e['rss']} KB', '${e['text'] ?? ''}', 'time: ${e['at']}'], fatal: false);
  } catch (e) {
    qtestLog('crashlytics: $e');
  }
}

// ---------- what the tablet shows about the test ----------
final ValueNotifier<int> _qUi = ValueNotifier<int>(0);
final GlobalKey _qPaper = GlobalKey();
bool _qHide = false;

Widget qtestRoot(Widget app) => Directionality(
      textDirection: TextDirection.ltr,
      child: Stack(fit: StackFit.expand, children: <Widget>[RepaintBoundary(key: _qPaper, child: _QText(app)), const _QBadge()]),
    );

/// a larger text size for one test, as in the tablet's settings
class _QText extends StatelessWidget {
  const _QText(this.app);
  final Widget app;
  @override
  Widget build(BuildContext context) {
    final int p = _number('text');
    if (p <= 0 || p == 100) return app;
    return MediaQuery(data: MediaQueryData.fromView(View.of(context)).copyWith(textScaler: TextScaler.linear(p / 100)), child: app);
  }
}

/// the number of this tablet, on the status bar; a card with it as long as no dashboard was ever connected. Never part of a test.
class _QBadge extends StatelessWidget {
  const _QBadge();
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<int>(
        valueListenable: _qUi,
        builder: (BuildContext c, int _, Widget? __) {
          final double top = MediaQueryData.fromView(View.of(context)).padding.top;
          final String no = _qCode.length == 6 ? '${_qCode.substring(0, 3)} ${_qCode.substring(3)}' : _qCode;
          final Color dot = !_qLine.joined ? const Color(0xFFE08A14) : _watched ? const Color(0xFF16A06C) : const Color(0xFF9AA0A6);
          const TextStyle s = TextStyle(color: Color(0xFFFFFFFF), fontSize: 11, fontWeight: FontWeight.w600, decoration: TextDecoration.none, height: 1.1);
          return Stack(children: <Widget>[
            Positioned(
              top: max(2, (top - 18) / 2),
              left: 0,
              right: 0,
              child: IgnorePointer(
                child: Center(
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                    decoration: BoxDecoration(color: const Color(0xE6231F20), borderRadius: BorderRadius.circular(20)),
                    child: Row(mainAxisSize: MainAxisSize.min, children: <Widget>[
                      Container(width: 7, height: 7, decoration: BoxDecoration(color: dot, shape: BoxShape.circle)),
                      const SizedBox(width: 6),
                      Text('TEST $no', style: s),
                    ]),
                  ),
                ),
              ),
            ),
            if (_qOwner.isEmpty && !_qHide)
              Positioned(
                left: 24,
                right: 24,
                bottom: 36,
                child: Center(
                  child: Container(
                    constraints: const BoxConstraints(maxWidth: 420),
                    padding: const EdgeInsets.fromLTRB(20, 16, 20, 14),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFFFFF),
                      borderRadius: BorderRadius.circular(16),
                      boxShadow: const <BoxShadow>[BoxShadow(color: Color(0x33000000), blurRadius: 24, offset: Offset(0, 8))],
                    ),
                    child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
                      const Text('To run tests on this tablet, open the test dashboard, press Tablet and type this number:', textAlign: TextAlign.center, style: TextStyle(color: Color(0xFF231F20), fontSize: 14, height: 1.4, fontWeight: FontWeight.w500, decoration: TextDecoration.none)),
                      const SizedBox(height: 8),
                      Text(no, style: const TextStyle(color: Color(0xFFEF4136), fontSize: 34, height: 1.2, letterSpacing: 2, fontWeight: FontWeight.w700, decoration: TextDecoration.none)),
                      const SizedBox(height: 4),
                      GestureDetector(
                        onTap: () {
                          _qHide = true;
                          _qUi.value++;
                        },
                        child: const Padding(padding: EdgeInsets.all(8), child: Text('Hide', style: TextStyle(color: Color(0xFF6B6466), fontSize: 13, fontWeight: FontWeight.w600, decoration: TextDecoration.none))),
                      ),
                    ]),
                  ),
                ),
              ),
          ]);
        },
      );
}

Future<Object?> _shot(double scale) async {
  final RenderObject? o = _qPaper.currentContext?.findRenderObject();
  if (o is! RenderRepaintBoundary) return null;
  final ui.Image i = await o.toImage(pixelRatio: scale);
  final ByteData? b = await i.toByteData(format: ui.ImageByteFormat.png);
  i.dispose();
  return b == null ? null : <String, Object?>{'png': base64Encode(b.buffer.asUint8List())};
}
