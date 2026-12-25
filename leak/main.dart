// A blank Flutter app that opens and closes one page again and again and writes down how much memory it uses.
// Nothing of any real app is in here. MODE: zoom (Android's normal page animation) | nosnap (the same without page pictures) | fade
import 'dart:io';
import 'package:flutter/material.dart';

final String mode = Platform.environment['MODE'] ?? 'zoom';
final int rounds = int.parse(Platform.environment['ROUNDS'] ?? '100');
final nav = GlobalKey<NavigatorState>();

void main() => runApp(const Leak());

int rss() => ProcessInfo.currentRss ~/ 1048576;

class Leak extends StatefulWidget {
  const Leak({super.key});
  @override
  State<Leak> createState() => _LeakState();
}

class _LeakState extends State<Leak> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => go());
  }

  Future<void> go() async {
    await Future.delayed(const Duration(seconds: 4));
    final s = nav.currentContext!.size!;
    stdout.writeln('MODE $mode page ${s.width.round()}x${s.height.round()} = ${(s.width * s.height * 4 / 1048576).toStringAsFixed(1)} MB start ${rss()} MB');
    final first = rss();
    for (int i = 1; i <= rounds; i++) {
      nav.currentState!.push(MaterialPageRoute(builder: (_) => const Page(title: 'Option', color: Colors.teal)));
      await Future.delayed(const Duration(milliseconds: 550));
      nav.currentState!.pop();
      await Future.delayed(const Duration(milliseconds: 550));
      if (i % 20 == 0) stdout.writeln('  $i pages: ${rss()} MB');
    }
    await Future.delayed(const Duration(seconds: 3));
    stdout.writeln('RESULT $mode: ${((rss() - first) / rounds).toStringAsFixed(2)} MB more for every page opened and closed (from $first to ${rss()} MB)');
    await stdout.flush();
    exit(0);
  }

  @override
  Widget build(BuildContext context) {
    const page = {
      'nosnap': PageTransitionsTheme(builders: {TargetPlatform.android: ZoomPageTransitionsBuilder(allowSnapshotting: false)}),
      'fade': PageTransitionsTheme(builders: {TargetPlatform.android: FadeForwardsPageTransitionsBuilder()}),
      'up': PageTransitionsTheme(builders: {TargetPlatform.android: FadeUpwardsPageTransitionsBuilder()}),
    };
    return MaterialApp(
      navigatorKey: nav,
      theme: ThemeData(useMaterial3: false, platform: TargetPlatform.android, pageTransitionsTheme: page[mode]),
      home: const Page(title: 'Home', color: Colors.indigo),
    );
  }
}

class Page extends StatelessWidget {
  final String title;
  final MaterialColor color;
  const Page({super.key, required this.title, required this.color});
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title), backgroundColor: color),
        body: ListView(children: [for (int i = 0; i < 12; i++) ListTile(leading: Icon(Icons.shopping_cart, color: color), title: Text('$title $i'), subtitle: const Text('S 1  M 1  L 0'))]),
      );
}
