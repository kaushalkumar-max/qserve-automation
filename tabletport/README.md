# tabletport: "QServe Test", the app for the test tablet

The QServe app of the Play Store with two additions: every element has an ID, and it is connected to the test dashboard over the
internet. Not one line of the app's own code is changed (the build prints the proof: which files differ from the checkout). It has
its own name and app ID, so it installs beside the Play Store app. Version and build number are those of the Play Store app, because
the portal lets only versions up to 810010 log in.

- `patch_tablet.py` prepares the read-only clone from Azure DevOps in the build job: the files below are added, the name and ID set.
- `main_test.dart` is the way in: it starts the test part and then the app's own `main()`.
- `qtest_tablet.dart` is the test part. The scan of the screen comes from `webport/qtest_bridge.dart`, so every element has the
  same ID as in the web build. The other side is `dashboard/tablet.js`.
- `GuardActivity.kt`: the page below the app, in a process and a task of its own (after a crash Android also closes the next page of the
  same task, so it must not be in the app's). It writes the tablet into the list of the dashboard, opens the
  app, and after a crash sends the reason and the crash lines and opens the app again.
- `TestPart.kt`: listens beside the app: memory, close and open, a freeze (the main thread does not answer), and the code that the
  open camera "sees" in a scan test.
- `test.keystore`: a key for this test app only (password `qserve-test`), public on purpose like Android's debug keys, so that a
  new version installs over the old one.
- `.github/workflows/tablet-build.yml` builds it. The app itself is never stored in this repository: it goes to a protected
  preview page on Vercel.
