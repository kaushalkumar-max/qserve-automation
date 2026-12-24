package com.qart.qserve

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Intent
import android.os.Build
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.embedding.engine.FlutterShellArgs
import io.flutter.plugin.common.MethodChannel
import java.io.File
import kotlin.math.abs

/** "QServe Test" (tabletport/): what the test part of the app needs from Android. Never in the store app. */
class MainActivity : FlutterActivity() {
    // The emulator's graphics cannot run the app's normal drawing (it ends in its OpenGL part): the older one is used there.
    // A real tablet draws exactly like the store app.
    override fun getFlutterShellArgs(): FlutterShellArgs {
        val a = super.getFlutterShellArgs()
        if (Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish") a.add("--enable-impeller=false")
        return a
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // a test runs for a while without anybody touching the tablet
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "qtest").setMethodCallHandler { call, result ->
            when (call.method) {
                "info" -> result.success(info())
                "memory" -> Thread {
                    val m = memory()
                    Handler(Looper.getMainLooper()).post { result.success(m) }
                }.start()
                "restart" -> {
                    val i = Intent(this, RestartActivity::class.java)
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                    i.putExtra("pid", Process.myPid())
                    i.putExtra("wipe", call.argument<Boolean>("wipe") == true)
                    i.putExtra("close", call.argument<Boolean>("close") == true)
                    i.putExtra("seq", (call.argument<Number>("seq") ?: 0).toLong())
                    i.putExtra("code", call.argument<String>("code") ?: "")
                    i.putExtra("stash", call.argument<String>("stash"))
                    i.putExtra("unstash", call.argument<String>("unstash"))
                    startActivity(i)
                    result.success(null)
                    // like a swipe in the list of open apps: the page is gone, so Android does not open it again by itself
                    Handler(Looper.getMainLooper()).postDelayed({ finishAndRemoveTask() }, 200)
                }
                "crash" -> {
                    result.success(null)
                    Handler(Looper.getMainLooper()).post { throw RuntimeException("QServe Test: a crash on purpose, to check Crashlytics") }
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun info(): Map<String, Any?> {
        val am = getSystemService(ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)
        val p = packageManager.getPackageInfo(packageName, 0)
        val d = resources.displayMetrics
        return mapOf(
            "files" to filesDir.absolutePath,
            "code" to (intent?.getStringExtra("qtest_code") ?: ""),
            "model" to "${Build.MANUFACTURER} ${Build.MODEL}",
            "android" to Build.VERSION.RELEASE,
            "sdk" to Build.VERSION.SDK_INT,
            "ram" to mi.totalMem / 1048576,
            "screen" to "${d.widthPixels} x ${d.heightPixels} at ${d.densityDpi}",
            "app" to (p.versionName ?: ""),
            "exits" to exits(am),
        )
    }

    /** Why Android ended this app the last times (Android 11 and newer). */
    private fun exits(am: ActivityManager): List<Map<String, Any?>> {
        if (Build.VERSION.SDK_INT < 30) return emptyList()
        val f = File(filesDir, "qtest-closed.txt")
        val ours = if (f.exists()) f.readText().trim().toLongOrNull() ?: 0L else 0L
        return try {
            am.getHistoricalProcessExitReasons(packageName, 0, 10).filter { it.processName == packageName }.take(5).map {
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
                )
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun memory(): Map<String, Any?> {
        val am = getSystemService(ACTIVITY_SERVICE) as ActivityManager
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
        )
    }
}
