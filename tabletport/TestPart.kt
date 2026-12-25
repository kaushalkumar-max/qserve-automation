package com.qart.qserve

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.app.ApplicationExitInfo
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.WindowManager
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs

/**
 * "QServe Test" (tabletport/): what the test part needs to know from Android: memory, why the app ended the last time, close and
 * open again, and the code the camera is going to see. The app's own page (MainActivity) is not touched: Android starts this part
 * with the app, and it only listens to which pages of the app are open.
 */
class TestPart : ContentProvider() {
    override fun onCreate(): Boolean {
        val app = context!!.applicationContext
        val pages = Pages(app)
        (app as? Application)?.registerActivityLifecycleCallbacks(pages)
        pages.watch()
        return true
    }
    override fun query(u: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? = null
    override fun getType(u: Uri): String? = null
    override fun insert(u: Uri, v: ContentValues?): Uri? = null
    override fun delete(u: Uri, s: String?, a: Array<out String>?): Int = 0
    override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<out String>?): Int = 0
}

private class Pages(private val app: Context) : Application.ActivityLifecycleCallbacks {
    private val main = Handler(Looper.getMainLooper())
    private var line: MethodChannel? = null
    private var engine: FlutterEngine? = null
    private var page: Activity? = null      // the app's own page
    private var front: Activity? = null
    private var codes = ArrayDeque<String>()
    private var play = false                // a scan test is running: the scanner gets its codes from the test
    private var look = 1000L                // the camera is open this long before it "sees" the code
    @Volatile private var driven = 0L       // when a dashboard was last known to test on this tablet
    @Volatile private var beat = SystemClock.uptimeMillis()

    /**
     * A freeze is no crash: Android says nothing as long as nobody touches the screen. So it is watched here: does the app's main
     * thread still answer? After 20 seconds the place where it hangs is told, after 2 minutes in a test the app is ended (a person
     * would close it), and the page below opens it again. Every 5 minutes a sign of life for the list of the dashboard.
     */
    fun watch() {
        Thread {
            var told = false
            var life = SystemClock.uptimeMillis()
            while (true) {
                main.post { beat = SystemClock.uptimeMillis() }
                Thread.sleep(3000)
                val quiet = SystemClock.uptimeMillis() - beat
                if (quiet < 9000) told = false
                if (quiet > 20000 && !told) { told = true; Tablet.hangs(app, quiet / 1000) }
                if (quiet > 120000 && driven > 0 && beat - driven < 60000) { Tablet.hangs(app, quiet / 1000); android.os.Process.killProcess(android.os.Process.myPid()) }
                if (SystemClock.uptimeMillis() - life > 300000 && front != null) { life = SystemClock.uptimeMillis(); Thread { Tablet.tell(app, "open", 0) }.start() }
            }
        }.apply { isDaemon = true; name = "qtest-watch" }.start()
    }

    // the screen stays on during a test, also on the pages the app opens (the scanner is a page of its own)
    override fun onActivityCreated(a: Activity, s: Bundle?) { a.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    override fun onActivityStarted(a: Activity) { connect(a) }
    override fun onActivityResumed(a: Activity) {
        front = a
        connect(a)
        if (a === page) line?.invokeMethod("page", true)
        if (play && a.javaClass.name.endsWith(".BarcodeScannerActivity")) camera(a)
    }
    override fun onActivityPaused(a: Activity) {
        if (front === a) front = null
        if (a === page) line?.invokeMethod("page", false)
    }
    override fun onActivityStopped(a: Activity) {}
    override fun onActivitySaveInstanceState(a: Activity, o: Bundle) {}
    override fun onActivityDestroyed(a: Activity) { if (page === a) { page = null; line = null; engine = null } }

    /** The app's Flutter part, asked from its page. */
    private fun connect(a: Activity) {
        val e = try {
            var c: Class<*>? = a.javaClass
            var found: FlutterEngine? = null
            while (c != null && found == null) {
                val m = c.declaredMethods.firstOrNull { it.name == "getFlutterEngine" && it.parameterCount == 0 }
                if (m != null) { m.isAccessible = true; found = m.invoke(a) as? FlutterEngine; break }
                c = c.superclass
            }
            found
        } catch (x: Exception) { null }
        if (e == null || e === engine) return
        engine = e
        // it was gone while the camera was open: then Android itself opens the app's page again, and the reason is told from here
        if (page == null) Thread { try { Thread.sleep(6000); Tablet.report(app, false) } catch (x: Exception) { } }.start()
        page = a
        val c = MethodChannel(e.dartExecutor.binaryMessenger, "qtest")
        line = c
        c.setMethodCallHandler { call, result ->
            when (call.method) {
                "info" -> result.success(info())
                "memory" -> Thread {
                    driven = if (call.argument<Boolean>("driven") == true) SystemClock.uptimeMillis() else 0L
                    val m = memory()
                    main.post { result.success(m) }
                }.start()
                "tags" -> {
                    codes = ArrayDeque(call.argument<List<String>>("codes") ?: emptyList())
                    look = (call.argument<Number>("look") ?: 1000).toLong()
                    play = true
                    result.success(null)
                }
                "camera" -> { play = false; codes.clear(); result.success(null) }
                // only to check that a crash is noticed and told: the app ends the way it does when its native code crashes
                "crash" -> { result.success(null); main.postDelayed({ android.os.Process.sendSignal(android.os.Process.myPid(), 11) }, 150) }
                "restart" -> {
                    File(app.filesDir, "qtest-order.json").writeText(JSONObject(call.arguments as Map<*, *>).toString())
                    result.success(null)
                    // back to the page below (GuardActivity): it ends the app and carries the order out
                    a.startActivity(Intent(a, GuardActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
                }
                else -> result.notImplemented()
            }
        }
    }

    /**
     * The scanner page is open and its camera is running. After a moment it gets the code of the test, through the same function
     * its own reader calls when the camera has seen one. No code left: it is closed without a scan, as with the Back button.
     */
    private fun camera(a: Activity) {
        main.postDelayed({
            if (!play || front !== a || a.isFinishing) return@postDelayed
            val code = codes.removeFirstOrNull()
            line?.invokeMethod("tags", codes.size)
            if (code == null) {
                a.setResult(Activity.RESULT_CANCELED)
                a.finish()
                return@postDelayed
            }
            try {
                val res = Class.forName("com.google.zxing.Result")
                val kind = Class.forName("com.google.zxing.BarcodeFormat")
                val points = Class.forName("[Lcom.google.zxing.ResultPoint;")
                val seen = res.getConstructor(String::class.java, ByteArray::class.java, points, kind).newInstance(code, null, null, kind.getField("QR_CODE").get(null))
                a.javaClass.getMethod("handleResult", res).invoke(a, seen)
            } catch (e: Exception) {
                File(app.filesDir, "qtest-scan.txt").writeText("$e")
                a.setResult(Activity.RESULT_CANCELED)
                a.finish()
            }
        }, look)
    }

    private fun info(): Map<String, Any?> {
        val am = app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)
        val p = app.packageManager.getPackageInfo(app.packageName, 0)
        val d = app.resources.displayMetrics
        val bad = File(app.filesDir, "qtest-scan.txt")
        return mapOf(
            "files" to app.filesDir.absolutePath,
            "code" to Tablet.code(app),
            "model" to Tablet.model,
            "android" to Build.VERSION.RELEASE,
            "sdk" to Build.VERSION.SDK_INT,
            "ram" to mi.totalMem / 1048576,
            "screen" to "${d.widthPixels} x ${d.heightPixels} at ${d.densityDpi}",
            "app" to (p.versionName ?: ""),
            "engine" to Tablet.engine(app),
            "drawn" to Tablet.drawn(),
            "exits" to Tablet.exits(app).map { it.filterKeys { k -> k != "trace" } },
            "scan" to (if (bad.exists()) bad.readText().take(200) else ""),
        )
    }

    private fun memory(): Map<String, Any?> {
        val am = app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)
        val m = Debug.MemoryInfo()
        Debug.getMemoryInfo(m)
        val r = Runtime.getRuntime()
        return mapOf(
            "used" to m.totalPss / 1024,                       // MB: what Android counts for this app
            "native" to Debug.getNativeHeapAllocatedSize() / 1048576,
            "graphics" to (m.getMemoryStat("summary.graphics")?.toIntOrNull() ?: 0) / 1024,
            "java" to (r.totalMemory() - r.freeMemory()) / 1048576,
            "free" to mi.availMem / 1048576, "ram" to mi.totalMem / 1048576, "low" to mi.lowMemory,
            "files" to (File("/proc/self/fd").list()?.size ?: 0), "threads" to (File("/proc/self/task").list()?.size ?: 0),
        )
    }
}

/** What both pages of the test part know about the tablet. */
object Tablet {
    val model: String get() = "${Build.MANUFACTURER} ${Build.MODEL}"

    /** The tablet's own number: made once, the dashboard finds the tablet with it. */
    fun code(c: Context): String {
        val f = File(c.filesDir, "qtest-code.txt")
        val old = if (f.exists()) f.readText().trim() else ""
        if (Regex("^\\d{6}$").matches(old)) return old
        val new = (100000 + java.security.SecureRandom().nextInt(900000)).toString()
        f.writeText(new)
        return new
    }

    fun call(path: String, method: String, body: String?, merge: Boolean = false): String? = try {
        val c = URL("https://iswxmlqbhndhhetvicfy.supabase.co/rest/v1/$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        c.setRequestProperty("apikey", "sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ")
        c.connectTimeout = 8000
        c.readTimeout = 8000
        if (body != null) {
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Prefer", if (merge) "resolution=merge-duplicates,return=minimal" else "return=minimal")
            c.doOutput = true
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        val ok = c.responseCode in 200..299
        val t = if (ok) c.inputStream.bufferedReader().use { it.readText() } else null
        c.disconnect()
        t
    } catch (e: Exception) { null }

    private fun now(): String {
        val f = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US)
        f.timeZone = java.util.TimeZone.getTimeZone("UTC")
        return f.format(java.util.Date())
    }

    /** "Impeller off" when this build has the line in its manifest that lets Flutter draw with Skia, else nothing. */
    fun engine(c: Context): String = try {
        val m = c.packageManager.getApplicationInfo(c.packageName, android.content.pm.PackageManager.GET_META_DATA).metaData
        val key = "io.flutter.embedding.android.EnableImpeller"
        if (m != null && m.containsKey(key) && !m.getBoolean(key, true)) "Impeller off" else ""
    } catch (e: Exception) { "" }

    /** What Flutter itself wrote at its start about how it draws. It writes nothing when it draws with Skia. */
    fun drawn(): String = try {
        val p = Runtime.getRuntime().exec(arrayOf("logcat", "-d", "-s", "flutter:I"))
        val l = p.inputStream.bufferedReader().readLines().lastOrNull { it.contains("rendering backend") } ?: ""
        p.destroy()
        l.substringAfter("] ", "").take(90)
    } catch (e: Exception) { "" }

    /** The dashboard finds the tablet in this list. */
    fun tell(c: Context, state: String, seq: Long): Boolean {
        val j = JSONObject().put("code", code(c)).put("model", model).put("android", Build.VERSION.RELEASE)
            .put("app", listOf(c.packageManager.getPackageInfo(c.packageName, 0).versionName ?: "", engine(c)).filter { it != "" }.joinToString(" · ")).put("state", state).put("seq", seq).put("seen", now())
        for (k in 0 until 4) { if (call("tablets?on_conflict=code", "POST", j.toString(), true) != null) return true; Thread.sleep(1500) }
        return false
    }

    /** The app does not react any more: where its main thread is, and what happened before. */
    fun hangs(c: Context, seconds: Long) {
        File(c.filesDir, "qtest-hangs.txt").writeText("${System.currentTimeMillis()}")
        val at = Looper.getMainLooper().thread.stackTrace.take(60).joinToString("\n") { "  $it" }
        send(c, "the app has not reacted for $seconds seconds. Its main thread is at:\n$at\n" + lines())
    }

    /** The last lines of the app and of Android about it, without anything that could be a login. */
    private val never = Regex("pass|token|authorization|\"PS\"|bearer|qserve://", RegexOption.IGNORE_CASE)
    private fun lines(): String = try {
        val p = Runtime.getRuntime().exec(arrayOf("logcat", "-d", "-v", "time", "-b", "main,system,crash", "-t", "4000"))
        val keep = Regex("^[\\d-]+ [\\d:.]+ [EF]/|AndroidRuntime|DEBUG|libc\\s*\\(|FATAL|OutOfMemory|backtrace|ANR|lmkd|AudioTrack|Camera|art\\s*\\(|SQLite|ObjectBox|HWUI|OpenGL|Vulkan|flutter", RegexOption.IGNORE_CASE)
        val noise = Regex("SurfaceView@|BLASTBuffer|ViewRootImpl|InsetsController|DrmState|DrmObj|CFMS::|SMPTE")
        p.inputStream.bufferedReader().readLines().filter { keep.containsMatchIn(it) && !noise.containsMatchIn(it) && !never.containsMatchIn(it) }.takeLast(350).joinToString("\n") { it.take(240) }
    } catch (x: Exception) { "" }

    private fun send(c: Context, text: String) {
        val all = JSONArray()
        text.chunked(3500).take(40).forEachIndexed { i, s -> all.put(JSONObject().put("session", "tablet-crash-${code(c)}").put("level", "error").put("msg", "${System.currentTimeMillis() / 1000} part ${i + 1}: $s")) }
        for (k in 0 until 3) { if (call("webapp_logs", "POST", all.toString()) != null) break; Thread.sleep(1500) }
    }

    /**
     * Why the app ended, with the crash lines Android kept about it: for the developers. Each end is told once. Nothing of the
     * app's data. page = its page is gone too, also when Android knows no reason. Returns the reason, or "" when there is nothing new.
     */
    fun report(c: Context, page: Boolean): String {
        val told = File(c.filesDir, "qtest-told.txt")
        val last = if (told.exists()) told.readText().trim().toLongOrNull() ?: 0L else 0L
        val e = exits(c).firstOrNull()?.takeIf { it["ours"] != true && System.currentTimeMillis() - (it["at"] as Long) < 240000 && (it["at"] as Long) != last }
        if (e == null && !page) return ""
        if (e != null) told.writeText("${e["at"]}")
        val why = "${e?.get("why") ?: "the page was closed"}"
        val out = StringBuilder()
        out.append(JSONObject((e ?: mapOf<String, Any?>("why" to why)).filterKeys { it != "trace" }).toString()).append('\n')
        val x = e?.get("trace") as? ApplicationExitInfo
        if (x != null && Build.VERSION.SDK_INT >= 30) try {
            val bytes: ByteArray = x.traceInputStream?.use { it.readBytes() } ?: ByteArray(0)
            if (x.reason == ApplicationExitInfo.REASON_ANR) out.append(String(bytes, Charsets.UTF_8).take(30000)).append('\n')
            // a native crash: the names of the libraries and functions on the way to it
            if (x.reason == ApplicationExitInfo.REASON_CRASH_NATIVE) {
                val useful = Regex("\\.so\\b|\\.odex|\\.oat|SIG[A-Z]{3}|SEGV_|[Aa]bort|_Z[A-Z0-9]\\w+|::|\\)$")
                val names = Regex("[ -~]{6,300}").findAll(String(bytes, Charsets.ISO_8859_1)).map { it.value }
                    .filter { useful.containsMatchIn(it) && !never.containsMatchIn(it) && !it.contains("http") }.map { it.trim('"', '(', ' ') }.distinct().take(160).toList()
                for (n in names) out.append(n.take(200)).append('\n')
            }
        } catch (x1: Exception) { }
        out.append(lines())
        send(c, out.toString())
        return why
    }

    /** Why Android ended the app the last times (Android 11 and newer). */
    fun exits(c: Context): List<Map<String, Any?>> {
        if (Build.VERSION.SDK_INT < 30) return emptyList()
        val f = File(c.filesDir, "qtest-closed.txt")
        val ours = if (f.exists()) f.readText().trim().toLongOrNull() ?: 0L else 0L
        val h = File(c.filesDir, "qtest-hangs.txt")
        val hung = if (h.exists()) h.readText().trim().toLongOrNull() ?: 0L else 0L
        return try {
            val am = c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            am.getHistoricalProcessExitReasons(c.packageName, 0, 12).filter { it.processName == c.packageName }.take(5).map {
                mapOf(
                    "at" to it.timestamp,
                    "why" to if (it.reason == ApplicationExitInfo.REASON_SIGNALED && abs(it.timestamp - hung) < 15000) "not responding" else when (it.reason) {
                        ApplicationExitInfo.REASON_ANR -> "not responding"
                        ApplicationExitInfo.REASON_CRASH -> "crash"
                        ApplicationExitInfo.REASON_CRASH_NATIVE -> "native crash"
                        ApplicationExitInfo.REASON_LOW_MEMORY -> "low memory"
                        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "too many resources"
                        ApplicationExitInfo.REASON_SIGNALED -> "killed"
                        ApplicationExitInfo.REASON_EXIT_SELF -> "closed itself"
                        ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED -> "closed by hand"
                        else -> "other"
                    },
                    "status" to it.status, "pss" to it.pss, "rss" to it.rss, "text" to (it.description ?: "").take(300),
                    "ours" to (abs(it.timestamp - ours) < 6000),
                    "trace" to it,
                )
            }
        } catch (e: Exception) {
            emptyList()
        }
    }
}
