# QServe web build (real app, compiled for the browser)

The real QServe Flutter app (Azure DevOps `QartClub/QFAR/NewQVenue`) does not run in a browser as-is, mainly
because its local database (`objectbox`) is native code. The build job (`.github/workflows/web-build.yml`):

1. clones the app read-only (token `AZURE_DEVOPS_PAT`, Code: Read) - the source is never committed here;
2. swaps four packages for the web stand-ins in `shims/` (via `dependency_overrides`):
   - `objectbox` - same API, records kept in browser memory (queries use the generated code's own field writer)
   - `objectbox_flutter_libs`, `path_provider` - no native files on the web
   - `firebase_crashlytics` - no-op (no crash reports from test builds)
3. runs `patch_app.py`: big 64-bit model ids that JavaScript cannot hold, Slack crash logger off on the web;
4. `flutter build web` with the developers' Flutter version (`.fvmrc`).

Nothing here changes the real app or Azure DevOps.
