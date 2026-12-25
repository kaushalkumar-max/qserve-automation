package com.qart.qserve

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * "QServe Test" (tabletport/): the page below the app. It opens the app, and it is what is left when the app is gone, because it
 * has a process and a task of its own (after a crash Android also closes the next page of the same task). Then it closes and opens
 * the app for a test, or, after a crash, tells the dashboard why the app ended and opens it again, so that nobody has to stand
 * beside the tablet.
 */
class GuardActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private var opened = false      // the app was opened from here
    private var asked = false       // for the camera, once
    private var working = false
    private var quick = 0           // times in a row that the app was gone again within seconds
    private var openedAt = 0L
    private lateinit var words: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        savedInstanceState?.let { opened = it.getBoolean("opened"); asked = it.getBoolean("asked"); quick = it.getInt("quick"); openedAt = it.getLong("openedAt") }
        val box = LinearLayout(this)
        box.orientation = LinearLayout.VERTICAL
        box.gravity = Gravity.CENTER
        box.setBackgroundColor(Color.rgb(16, 20, 38))
        box.setPadding(48, 48, 48, 48)
        fun line(t: String, size: Float, color: Int, bold: Boolean = false): TextView {
            val v = TextView(this)
            v.text = t; v.textSize = size; v.setTextColor(color); v.gravity = Gravity.CENTER
            if (bold) v.typeface = Typeface.DEFAULT_BOLD
            v.setPadding(0, 10, 0, 10)
            box.addView(v)
            return v
        }
        line("QServe Test", 26f, Color.WHITE, true)
        line("${Tablet.model} · number ${Tablet.code(this)}", 15f, Color.rgb(174, 182, 214))
        words = line("", 17f, Color.rgb(207, 212, 238))
        line("Leave the tablet on the charger with Wi-Fi on. The tests run by themselves.", 15f, Color.rgb(174, 182, 214))
        setContentView(box)
    }

    override fun onSaveInstanceState(o: Bundle) {
        super.onSaveInstanceState(o)
        o.putBoolean("opened", opened); o.putBoolean("asked", asked); o.putInt("quick", quick); o.putLong("openedAt", openedAt)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent) }

    override fun onResume() {
        super.onResume()
        if (working) return
        if (!asked) {
            asked = true
            if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                say("Please allow the camera: the scan tests need it.")
                requestPermissions(arrayOf(Manifest.permission.CAMERA), 1)
                return                                                    // goes on when the question is answered
            }
        }
        working = true
        Thread { work() }.start()
    }

    private fun say(t: String) = main.post { words.text = t }

    private fun work() {
        var link = ""
        try {
            val f = File(filesDir, "qtest-order.json")
            val order = if (f.exists()) try { JSONObject(f.readText()) } catch (e: Exception) { JSONObject() } else null
            f.delete()
            if (order != null) {
                quick = 0
                Thread.sleep(300)
                end()
                carryOut(order)
                if (order.optBoolean("close")) {
                    say("The app is closed. The test opens it again by itself.")
                    waitForWord(order.optLong("seq"), 15)?.let { if (it.has("wipe") || it.has("cache")) carryOut(it); if (it.has("link")) order.put("link", it.optString("link")) }
                }
                link = order.optString("link")
            } else if (opened) {
                // the app is gone, or somebody pressed the icon again: then the app is still there and only comes to the front
                for (k in 0 until 15) { if (app() == null) break; Thread.sleep(100) }
                val there = app()
                if (there != null) { main.post { working = false; try { there.moveToFront() } catch (e: Exception) { open("") } }; return }
                quick = if (System.currentTimeMillis() - openedAt < 40000) quick + 1 else 0
                say("The app has closed. It is opened again.")
                Thread.sleep(1200)
                val why = Tablet.report(this, true)
                if (why != "") Tablet.tell(this, "closed: $why", 0)
                if (quick >= 3) {                                         // it does not stay open: the dashboard decides
                    val seq = System.currentTimeMillis()
                    Tablet.tell(this, "does not open", seq)
                    say("The app closes again every time it is opened. Waiting for the dashboard.")
                    waitForWord(seq, 240)?.let { end(); carryOut(it); link = it.optString("link") }
                    quick = 0
                }
            } else {
                say("Connecting to the dashboard…")
                say(if (Tablet.tell(this, "open", 0)) "Connected to the dashboard." else "No internet. Please check the Wi-Fi of the tablet.")
                Thread.sleep(1800)
            }
        } catch (e: Exception) {
            File(filesDir, "qtest-guard.txt").writeText("$e")
        }
        main.post { open(link) }
    }

    /** The app is opened the way the tablet's home screen does it: in its own task, from the start. */
    private fun open(link: String) {
        opened = true
        working = false
        openedAt = System.currentTimeMillis()
        val i = Intent().setClassName(packageName, "@APP_PAGE@")
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        // the app's own login link (portal and retailer), instead of the QR code
        if (link.startsWith("qserve://")) {
            i.action = Intent.ACTION_VIEW
            i.data = Uri.parse(link)
        } else {
            i.action = Intent.ACTION_MAIN
            i.addCategory(Intent.CATEGORY_LAUNCHER)
        }
        startActivity(i)
    }

    /** The app's own task, while its process runs and it has a page. */
    private fun app(): ActivityManager.AppTask? {
        val am = getSystemService(ACTIVITY_SERVICE) as ActivityManager
        if (am.runningAppProcesses?.any { it.processName == packageName } != true) return null
        return try { am.appTasks.firstOrNull { it.taskInfo.baseActivity?.className == "@APP_PAGE@" } } catch (e: Exception) { null }
    }

    /** The app's own process ends here (also one that Android has opened again in the meantime). */
    private fun end() {
        File(filesDir, "qtest-closed.txt").writeText(System.currentTimeMillis().toString())
        val am = getSystemService(ACTIVITY_SERVICE) as ActivityManager
        for (k in 0 until 25) {
            val l = am.runningAppProcesses?.filter { it.processName == packageName } ?: emptyList()
            if (l.isEmpty()) return
            for (p in l) Process.killProcess(p.pid)
            Thread.sleep(120)
        }
    }

    /** "wipe": as if the app was just installed · "cache": what "Clear cache" in the tablet's settings takes away */
    private fun carryOut(o: JSONObject) {
        val data = File(applicationInfo.dataDir)
        if (o.optBoolean("wipe")) for (k in listOf("app_flutter", "shared_prefs", "databases", "no_backup")) File(data, k).listFiles()?.forEach { it.deleteRecursively() }
        if (o.optBoolean("cache")) { cacheDir.listFiles()?.forEach { it.deleteRecursively() }; codeCacheDir.listFiles()?.forEach { it.deleteRecursively() } }
    }

    /** Waits for the dashboard's word for this moment (seq) and returns what it wants done before the app is opened again. */
    private fun waitForWord(seq: Long, minutes: Int): JSONObject? {
        val end = System.currentTimeMillis() + minutes * 60000L
        while (System.currentTimeMillis() < end) {
            val t = Tablet.call("tablet_wake?code=eq.${Tablet.code(this)}&select=seq,env", "GET", null)
            if (t != null) try {
                val a = JSONArray(t)
                if (a.length() > 0 && a.getJSONObject(0).getLong("seq") == seq) return a.getJSONObject(0).optJSONObject("env")?.optJSONObject("order") ?: JSONObject()
            } catch (e: Exception) { /* asked again */ }
            Thread.sleep(if (minutes > 60) 3000 else 700)
        }
        return null
    }
}
