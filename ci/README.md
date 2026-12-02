# Free emulator runs (BrowserStack replacement)

Runs the dashboard's test cases (`runner.py` from `automate-qserve-22c2c268`, pinned
to a commit) on a free Android emulator in GitHub Actions, and records the screen.

**Start a run:** edit `ci/run-request.json` on branch `claude/free-emulator`, set
`test_case`, commit. One run at a time.

| test_case | What it does |
|---|---|
| `boot_check` | Emulator boots and recording works (no APK needed) |
| `login_logout` | 21 steps: QR login, book an item, submit, logout |
| `product_deletion` | Cart is seeded through the API, then deleted in the app |
| `search_functionality`, `filter_functionality`, `catalogue_order`, `size_edit` | As on the dashboard |

**Results** land on branch `ci-results` in `runs/<run number>-<test case>/`:
`video.mp4`, `result.json` (pass/fail per step, cart before/after from the API),
`steps/*.png` (screen after every step), `failure.png`, `appium.log`, `crashes.txt`.

**Needed once (repo Settings, Secrets and variables, Actions):**
`APK_URL` (direct download link), `QSERVE_RETAILER_CODE`, `QSERVE_RETAILER_PASSWORD`.

Login works without the camera: a login QR for the test retailer is generated,
put in the emulator's gallery, and picked with the app's "Scan QR from gallery".
Before each test the retailer's cart is emptied through the QArt debug API; after
the test the API is read again to show what actually reached the server.
