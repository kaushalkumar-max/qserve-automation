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
import android.view.WindowManager
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import java.io.File
import kotlin.math.abs

/**
 * "QServe Test" (tabletport/): what the test part needs to know from Android: memory, why the app ended the last time, close and
 * open again, and the code the camera is going to see. The app's own page (MainActivity) is not touched: Android starts this part
 * with the app, and it only listens to which pages of the app are open.
 */
class TestPart : ContentProvider() {
    override fun onCreate(): Boolean {
        val app = context!!.applicationContext
        (app as? Application)?.registerActivityLifecycleCallbacks(Pages(app))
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

    // the screen stays on during a test, also on the pages the app opens (the scanner is a page of its own)
    override fun onActivityCreated(a: Activity, s: Bundle?) { a.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    override fun onActivityStarted(a: Activity) { connect(a) }
    override fun onActivityResumed(a: Activity) {
        front = a
        connect(a)
        if (play && a.javaClass.name.endsWith(".BarcodeScannerActivity")) camera(a)
    }
    override fun onActivityPaused(a: Activity) { if (front === a) front = null }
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
        page = a
        val c = MethodChannel(e.dartExecutor.binaryMessenger, "qtest")
        line = c
        c.setMethodCallHandler { call, result ->
            when (call.method) {
                "info" -> result.success(info())
                "memory" -> Thread {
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
                "restart" -> {
                    File(app.filesDir, "qtest-order.json").writeText(JSONObject(call.arguments as Map<*, *>).toString())
                    result.success(null)
                    // back to the page below (GuardActivity): every page of the app above it is closed
                    a.startActivity(Intent(a, GuardActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION))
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

    /** Why Android ended the app the last times (Android 11 and newer). */
    fun exits(c: Context): List<Map<String, Any?>> {
        if (Build.VERSION.SDK_INT < 30) return emptyList()
        val f = File(c.filesDir, "qtest-closed.txt")
        val ours = if (f.exists()) f.readText().trim().toLongOrNull() ?: 0L else 0L
        return try {
            val am = c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            am.getHistoricalProcessExitReasons(c.packageName, 0, 12).filter { it.processName == c.packageName }.take(5).map {
                mapOf(
                    "at" to it.timestamp,
                    "why" to when (it.reason) {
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
