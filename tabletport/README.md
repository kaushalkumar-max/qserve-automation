# tabletport: "QServe Test", the app for the test tablet

The developers' own code (read-only clone from Azure DevOps in the build job), with a test part inside. It installs beside the
store app, talks to the debug and QA portal only, and is driven by the test dashboard over the internet.

- `patch_tablet.py` prepares the clone: own app ID, login page instead of the QR code, the test part.
- `qtest_tablet.dart` is the test part. The scan of the screen comes from `webport/qtest_bridge.dart`, so every element has the
  same ID as in the web build. The other side is `dashboard/tablet.js`.
- `MainActivity.kt`, `RestartActivity.kt`: close and open the app, memory, why Android ended it.
- `test.keystore`: a key for this test app only (password `qserve-test`), public on purpose like Android's debug keys, so that a
  new version installs over the old one.
- `.github/workflows/tablet-build.yml` builds it. The app itself is never stored in this repository: it goes to a protected
  preview page on Vercel.
