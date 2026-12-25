// The way into "QServe Test" (tabletport/): the app's own start, untouched, and the test part beside it.
import 'main_qserve.dart' as app;
import 'qtest_bridge.dart' as qtest;

void main() {
  qtest.qtestWatch();
  app.main();
}
